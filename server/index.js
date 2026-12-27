// Buildit API server: sends manual pages to the AI model and stores the guides it returns.
import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import { mkdir, readFile, writeFile, readdir, appendFile, rm, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ANALYZE_PROMPT, ASK_PROMPT, REPAIR_PROMPT, COMPARE_INTRO, COMPARE_PROMPT } from './prompt.js';
import { renderGuide } from './render.js';
import { scanModel, askModel, lookupModel } from './ai.js';
import { authRoutes, currentUser, requireUser, sameSiteOnly, canScan, isAdmin, limiter, checkConfig, DEV } from './auth.js';
import { db, deleteUser } from './db.js';
import { normalizeGuide, isBoard, inBox } from '../web/src/guide.js';
import { checkGuide, countIssues, issueLine } from '../web/src/check.js';
import { autoFix } from '../web/src/autofix.js';
import { applyEdits, isEditList } from '../web/src/edits.js';
import { finishKind } from '../web/src/finishes.js';
import { supabaseConfigured } from './supabase.js';
import { checkGuideStorage, getGuideRecord, saveProcessedGuide, listGuideRows, deleteProcessedGuide } from './guide-store.js';
import { canViewGuide, ownsGuide as owns, teamLook as team, guideForResponse, asyncRoute, withAccountLock } from './guide-access.js';
import { createLibraryCards } from './library-cards.js';
import { ratingOf, saveRating, ratingSummaries, allRatingSummaries, ratingComments, deleteRatings } from './rating-store.js';
import { takeAsk, giveBackAsk, offTopicCount, noteOffTopic, deleteAsksOfGuide } from './db.js';
import { noteAdminView } from './db.js';
import { MAX_PAGES, countedPages } from './limits.js';
import { lookupOn, lookupFinishes, mergeFinishes } from './finish-lookup.js';
import { pageGetter } from './safe-fetch.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(here, 'data', 'guides');
const RECOVERY = path.join(here, 'data', 'recovery');
const RAW = path.join(here, 'data', 'raw');
const VOICE = path.join(here, 'data', 'voice'); // recordings of the spoken steps, per guide
const PAGES = path.join(here, 'data', 'pages'); // the manual each guide was made from, to show next to its steps
// the library ("Manuals") is in the repo, so every copy has it: library/manuals.json, guides/, covers/
const LIB = path.join(here, '..', 'library'), COVERS = path.join(LIB, 'covers');
const PORT = Number(process.env.PORT || 8787);
const REPAIR = process.env.CHECK_REPAIR !== '0'; // second pass that fixes problems the automatic check finds
// safe corrections in code before the repair pass; CHECK_AUTOFIX=0 (with CHECK_REPAIR=0) keeps the model's reply as it came
const AUTOFIX = process.env.CHECK_AUTOFIX !== '0';
// third pass: the model compares pictures of the 3D model with the manual. Off unless RENDER_COMPARE=1: on 14 scans it
// never corrected a real instruction error, and its pictures show the assembly too small to check (frames the loose parts too)
const COMPARE = process.env.RENDER_COMPARE === '1';
// last pass: the colours the product comes in, from its web page (server/finish-lookup.js). Off unless FINISH_LOOKUP=1
const FINISHES = lookupOn();
checkConfig();
// Legacy guide files/rows are imported explicitly once, never replayed at server startup.
await mkdir(path.join(here, 'data'), { recursive: true });

// keep a copy of the server's messages in server/data/server.log (scan progress, costs, errors)
const logFile = path.join(here, 'data', 'server.log');
for (const level of ['log', 'warn', 'error']) {
  const print = console[level].bind(console);
  console[level] = (...args) => { print(...args); appendFile(logFile, `${new Date().toISOString()} ${args.join(' ')}\n`).catch(() => {}); };
}
if (!supabaseConfigured()) throw new Error('Set SUPABASE_URL and SUPABASE_SECRET_KEY: guides require Supabase.');
await checkGuideStorage();
console.log('Supabase is the authoritative guide store');

const app = express();
app.disable('x-powered-by');
// behind a proxy (Caddy, nginx, a host's load balancer) the visitor's address is in X-Forwarded-For. TRUST_PROXY is the
// number of proxies in front of this server (usually 1). Only a number: "true" would let anyone fake their address.
const hops = process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) : 0;
if (!Number.isInteger(hops) || hops < 0) { console.error('Not starting: TRUST_PROXY must be a number of proxies, like 1.'); process.exit(1); }
if (hops) app.set('trust proxy', hops);
let warnedProxy = false;
app.use((req, _res, next) => {
  if (!hops && !warnedProxy && req.headers['x-forwarded-for']) { warnedProxy = true; console.warn('Requests come through a proxy but TRUST_PROXY is not set: all visitors share one rate limit.'); }
  next();
});
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()', 'Cross-Origin-Opener-Policy': 'same-origin' });
  if (!DEV) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 24 * 1024 * 1024, files: 60 } });
app.use('/api', express.json({ limit: '1mb' }), sameSiteOnly, currentUser, (_req, res, next) => { res.set('cache-control', 'no-store'); next(); });
authRoutes(app);

const ai = scanModel(), asker = askModel(), finder = lookupModel();
const MODEL = ai?.model;
const needKey = res => res.status(503).json({ error: 'No AI API key yet. Add ANTHROPIC_API_KEY (or the SCAN_* settings) to the .env file and restart the server.' });

app.get('/api/health', (_req, res) => res.json({ ok: true, ai: !!ai, ...(DEV ? { model: MODEL } : {}) }));

// who may open a guide: everyone for library guides, the owner, and the team (admins). Anything else answers "not found",
// so nobody learns which guide ids exist.
// The team may open anyone's guide and manual to find and fix mistakes in the app: read only (never delete, never rate),
// said on the scan card and in the privacy policy, and every look at someone else's private guide is recorded
// (admin_views: who, which guide, guide or manual, the day; node scripts/admin-views.mjs). People can object by email.
const teamLook = (user, row) => team(user, row, isAdmin(user));
const canView = (user, row) => canViewGuide(user, row, isAdmin(user));
const viewable = asyncRoute(async (req, res, next) => {
  if (!/^[\w-]{1,64}$/.test(req.params.id)) return res.status(400).end();
  const row = await getGuideRecord(req.params.id);
  if (!canView(req.user, row)) return res.status(404).json({ error: 'Guide not found' });
  if (teamLook(req.user, row)) noteAdminView(req.user.email, row.id, 'guide');
  req.guideRow = row;
  next();
});
// the original manual (and what someone photographed at home): the owner and the team. A library guide is open to
// everyone; the manual it was made from is not.
const ownsGuide = (user, row) => owns(user, row, isAdmin(user));
const manualViewable = asyncRoute(async (req, res, next) => {
  if (!/^[\w-]{1,64}$/.test(req.params.id)) return res.status(400).end();
  const row = await getGuideRecord(req.params.id);
  if (!ownsGuide(req.user, row)) return res.status(404).end();
  if (teamLook(req.user, row)) noteAdminView(req.user.email, row.id, 'manual');
  next();
});
const scanning = new Set(); // one scan at a time per account
// the ask box costs money per question: per account, per address, and for the whole site per day (ASK_DAILY_LIMIT)
// and per person and guide, for good (ASK_PER_GUIDE, default 30: no manual needs more; the team is not limited)
const ASK_PER_GUIDE = Number(process.env.ASK_PER_GUIDE) || 30;
// questions that are not about the build (the model tags them [OFF_TOPIC]): after ASK_OFF_TOPIC (default 3) the help box
// closes for that person and guide
const ASK_OFF_TOPIC = Number(process.env.ASK_OFF_TOPIC) || 3;
const asks = limiter(40, 60 * 60e3), askIps = limiter(60, 60 * 60e3), askDay = limiter(Number(process.env.ASK_DAILY_LIMIT) || 500, 864e5);
const MAX_UPLOAD = 80 * 1024 * 1024; // all pages of one scan together

/* Scan → guide. Streams NDJSON lines: {type:"progress"}, then {type:"done", guide} or {type:"error"}. */
const takePages = (req, res, next) => upload.array('pages', 60)(req, res, err => (err ? res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: friendly(err) }) : next()));
// pages of a PDF, counted on the server with pdf.js (no scripts, no fonts); null when it cannot be read
let pdfjs = null;
async function pdfPages(buffer) {
  try {
    pdfjs ||= await import('pdfjs-dist/legacy/build/pdf.mjs');
    const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
    const n = doc.numPages;
    await doc.destroy();
    return n;
  } catch { return null; }
}
app.post('/api/analyze', requireUser, (req, res, next) => {
  if (!canScan(req.user)) return res.status(403).json({ error: 'Scanning your own manual is not open yet.', code: 'no_scan' });
  if (!ai) return needKey(res);
  const size = Number(req.headers['content-length']);
  if (!size) return res.status(411).json({ error: 'The upload had no size. Try again.' });
  if (size > MAX_UPLOAD) return res.status(413).json({ error: 'Too much at once: up to 80 MB per scan. Try fewer pages.' });
  // taken before the upload is read, so two uploads at the same moment cannot both start
  if (scanning.has(req.user.id)) return res.status(409).json({ error: 'A scan is already running for your account. Wait for it to finish.' });
  scanning.add(req.user.id); res.on('close', () => scanning.delete(req.user.id));
  next();
}, takePages, asyncRoute(async (req, res) => {
  const user = req.user;
  const files = req.files || [];
  console.log(`analyze: ${files.length} file(s), ${(files.reduce((n, f) => n + f.size, 0) / 1e6).toFixed(1)} MB → ${MODEL}`);
  if (!files.length) return res.status(400).json({ error: 'No pages were sent.' });
  res.setHeader('content-type', 'application/x-ndjson'); res.setHeader('cache-control', 'no-cache');
  const send = obj => res.write(JSON.stringify(obj) + '\n');
  send({ type: 'progress', steps: 0 });

  // PDFs go to the model as documents (sharp drawings, real page numbers); everything else as photos
  const isPdf = f => f.mimetype === 'application/pdf' || /\.pdf$/i.test(f.originalname || '');
  const pdfBytes = files.filter(isPdf).reduce((s, f) => s + f.size, 0);
  if (pdfBytes > 24 * 1024 * 1024) { res.end(JSON.stringify({ type: 'error', error: 'The PDF is too big. Up to 24 MB per scan.' }) + '\n'); return; }
  const content = [];
  let photo = 0;
  files.forEach(f => {
    if (isPdf(f)) {
      if (!f.buffer.subarray(0, 1024).toString('latin1').includes('%PDF')) return;
      content.push({ type: 'text', text: `Manual PDF "${String(f.originalname).slice(0, 80)}":` });
      content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.buffer.toString('base64') } });
    } else {
      content.push({ type: 'text', text: `Photo ${++photo}:` });
      content.push({ type: 'image', source: { type: 'base64', media_type: f.mimetype === 'image/png' ? 'image/png' : 'image/jpeg', data: f.buffer.toString('base64') } });
    }
  });
  if (!content.length) { res.end(JSON.stringify({ type: 'error', error: 'That PDF could not be read.' }) + '\n'); return; }
  // cache the pages + prompt so the repair pass does not pay for the images twice
  content.push({ type: 'text', text: ANALYZE_PROMPT, cache_control: { type: 'ephemeral' } });
  const first = [{ role: 'user', content }];
  const fail = error => { console.log(`analyze: refused before reading: ${error}`); res.end(JSON.stringify({ type: 'error', error }) + '\n'); };

  // how big the scan is (server/limits.js): its pages, a PDF's real pages included, or more when the pages hold
  // more than a manual's pages do. Counted before any AI call, so a scan that is too big costs nothing.
  let pages = files.filter(f => !isPdf(f)).length;
  for (const f of files.filter(isPdf)) pages += (await pdfPages(f.buffer)) ?? 1;
  if (pages > MAX_PAGES) return fail(`This manual has ${pages} pages, and up to ${MAX_PAGES} fit in one scan. Scan only the pages with the assembly steps, or split it into parts.`);
  let tokens = null;
  try { tokens = await ai.count(first); } catch (e) { console.warn('analyze: token count failed, going by pages:', e.message); }
  const weighted = countedPages(pages, tokens);
  if (weighted > MAX_PAGES) return fail(`These pages hold more than a ${MAX_PAGES}-page manual usually does (a lot of small text?). Scan only the pages with the assembly steps.`);
  console.log(`analyze: ${pages} pages, ${tokens ?? '?'} tokens → counts as ${weighted} pages`);

  let aborted = false;
  const stop = new AbortController();
  res.on('close', () => { if (!res.writableFinished) console.log('analyze: the browser closed the connection, scan stopped'); aborted = true; stop.abort(); });
  // what each call cost: tokens from the API's own usage report, priced in server/ai.js
  const calls = [];
  let thinking = 0;
  // every reply is kept in server/data/raw/<scan id>-<pass>.txt, so a scan that fails can be looked at without paying again
  const scanId = randomUUID().replace(/-/g, '').slice(0, 12);
  const keepRaw = (pass, text) => mkdir(RAW, { recursive: true }).then(() => writeFile(path.join(RAW, `${scanId}-${pass}.txt`), text)).catch(() => {});
  // a reply that was cut off is paid for: kept for 14 days, also when the scan's other files are cleaned up
  const keepCutOff = async (pass, text) => {
    await mkdir(RAW, { recursive: true }).catch(() => {});
    for (const f of await readdir(RAW).catch(() => [])) {
      if (!f.startsWith('cut-off-')) continue;
      const file = path.join(RAW, f), info = await stat(file).catch(() => null);
      if (info && Date.now() - info.mtimeMs > 14 * 864e5) await rm(file, { force: true }).catch(() => {});
    }
    await writeFile(path.join(RAW, `cut-off-${scanId}-${pass}.txt`), text).catch(e => console.warn('cut-off reply not kept:', e.message));
  };
  const ask = (pass, messages, onText, { by = ai, signal = stop.signal, ...more } = {}) => by.ask(messages, { ...more, onText, signal, onThink: () => {
      // the model reasons before it writes: show that it is alive (at most every 5 s)
      if (Date.now() - thinking > 5000) { if (!thinking) console.log(`${pass}: model is thinking`); thinking = Date.now(); if (pass === 'read') send({ type: 'progress', steps: 0, phase: 'thinking' }); }
    }, onUsage: u => {
      calls.push({ pass, ...u });
      console.log(`${pass}: ${u.input} in, ${u.cached} cached, ${u.cacheWrite} cache write, ${u.output} out${u.thinking ? ` (${u.thinking} thinking)` : ''} → ${u.usd == null ? 'no price' : '$' + u.usd.toFixed(4)} (${u.source})`);
      if (u.limit && u.output > 0.8 * u.limit) console.warn(`${pass}: used ${Math.round(100 * u.output / u.limit)}% of the reply limit (${u.limit} tokens)`);
    } }).then(async text => { await keepRaw(pass, text); return text; }, async e => { if (e?.partial) await keepCutOff(pass, e.partial); throw e; });
  let saved = false;
  let saveAttempted = false;
  try {
    let text = '', lastSent = 0;
    const raw = await ask('read', first, delta => {
      text += delta;
      const steps = (text.match(/"title"\s*:/g) || []).length;
      if (steps !== lastSent) { lastSent = steps; send({ type: 'progress', steps }); }
    });
    if (aborted) return;
    const json = parseJson(raw);
    if (!json) throw new Error('The AI reply was not valid JSON. Try again, or scan fewer pages at once.');
    // safe corrections in code first (web/src/autofix.js): free, and the AI only sees what is left
    const autofixed = [];
    const tidy = g => { if (!AUTOFIX) return [g, checkGuide(g)]; const r = autoFix(g); autofixed.push(...r.fixes); r.fixes.forEach(f => console.log('autofix:', f)); return [r.guide, r.issues]; };
    // colours a reply names come from the manual; "page" is only ever set by the lookup below
    const toGuide = j => normalizeGuide({ ...j, finishes: Array.isArray(j.finishes) ? j.finishes.filter(f => f && typeof f === 'object').map(f => ({ ...f, source: 'manual' })) : null });
    let [guide, checks] = tidy(toGuide(json)), repaired = false;
    const readFinishes = guide.finishes;
    const before = countIssues(checks);
    // Share AI-extracted tools after the first complete, validated response.
    if (guide.tools.length > 0) {
      send({ type: 'tools', tools: guide.tools });
    }
    console.log(`analyze: ${guide.steps.length} steps, check: ${before.error} errors, ${before.warn} warnings`);
    // a repair or compare reply: a list of edits (asked for), or a whole guide (accepted too)
    const readReply = text => {
      const j = parseJson(text);
      if (!j) return null;
      if (!isEditList(j)) return { guide: toGuide(j), how: 'whole guide' };
      const r = applyEdits(guide, j.edits);
      if (r.skipped.length) console.log('edits skipped:', r.skipped.join('; '));
      return { guide: r.guide, how: `${r.applied} edits` };
    };
    // errors first (the list is sorted); a long list is cut so the repair stays short, the rest waits for the next scan
    const issueList = list => {
      const lines = list.filter(i => i.level !== 'info').map(i => `${issueLine(i)}${i.refs.length ? ` [${[...new Set(i.refs)].slice(0, 8).join(', ')}]` : ''}`);
      return lines.length > 60 ? [...lines.slice(0, 60), `... and ${lines.length - 60} more warnings like these: fix the same kind of mistake everywhere it occurs.`] : lines;
    };

    // pass 2: ask the model to fix what is left; keep the fix only if it is better and keeps the steps
    if (REPAIR && before.error + before.warn > 0) {
      const repairAsk = [...first, { role: 'assistant', content: JSON.stringify(guide) }, { role: 'user', content: REPAIR_PROMPT(issueList(checks)) }];
      send({ type: 'progress', steps: guide.steps.length, phase: 'checking' });
      try {
        const fixRaw = await ask('repair', repairAsk);
        if (aborted) return;
        const fix = readReply(fixRaw);
        if (fix) {
          const [g2, c2] = tidy(fix.guide), after = countIssues(c2);
          // hardware turned into boards (or back) quiets the check but changes how the build screen shows the part
          const regrouped = Object.entries(guide.parts).filter(([id, p]) => g2.parts[id] && ((p.kind === 'panel') !== (g2.parts[id].kind === 'panel') || !!p.fitting !== !!g2.parts[id].fitting)).map(([id]) => id);
          console.log(`repair (${fix.how}): ${after.error} errors, ${after.warn} warnings${regrouped.length ? `; refused: turns ${regrouped.join(', ')} between board and hardware` : ''}`);
          if (!regrouped.length && g2.steps.length === guide.steps.length && (after.error < before.error || (after.error === before.error && after.warn < before.warn))) {
            guide = g2; checks = c2; repaired = true;
          }
        } else console.log('repair: reply was not valid JSON');
      } catch (e) { if (aborted) return; console.warn('repair pass failed:', e.message); }
    }

    // pass 3: render the 3D model and let the model compare it with the drawings; keep the fix only if the check is not worse
    let compared = null;
    if (COMPARE) {
      send({ type: 'progress', steps: guide.steps.length, phase: 'comparing' });
      try {
        const views = await renderGuide(guide, renderBase());
        if (aborted) return;
        const label = v => v.step === 0 ? '3D model: all parts laid out on the floor (parts check).'
            : `3D model at the end of step ${v.step} ("${guide.steps[v.step - 1].title}"${guide.steps[v.step - 1].page != null ? `, manual page ${guide.steps[v.step - 1].page}` : ''}).`;
        const cmpRaw = await ask('compare', [...first, { role: 'assistant', content: JSON.stringify(guide) }, { role: 'user', content: [
            { type: 'text', text: COMPARE_INTRO },
            ...views.flatMap(v => [{ type: 'text', text: label(v) }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: v.data } }]),
            { type: 'text', text: COMPARE_PROMPT }] }]);
        if (aborted) return;
        compared = { views: views.length, changed: false };
        const cmp = /^\s*NO_CHANGES\s*$/.test(cmpRaw) ? null : readReply(cmpRaw);
        if (cmp) {
          const [g3, c3] = tidy(cmp.guide), now = countIssues(checks), after = countIssues(c3);
          console.log(`compare (${cmp.how}): ${after.error} errors, ${after.warn} warnings`);
          // warnings may move (a box becomes a real shape and is checked more closely); errors must not grow
          if (g3.steps.length !== guide.steps.length) compared.dropped = 'different number of steps';
          else if (after.error > now.error) compared.dropped = `more errors (${now.error} → ${after.error})`;
          else { guide = g3; checks = c3; compared.changed = true; }
          if (compared.dropped) console.log('compare: fix dropped,', compared.dropped);
        } else { compared.reply = /NO_CHANGES/.test(cmpRaw) ? 'no changes' : 'not valid JSON'; console.log('compare:', compared.reply); }
      } catch (e) { if (aborted) return; console.warn('compare pass skipped:', e.message); }
    }

    // a repair that answers with a whole guide may leave the colours out: the first reading's stay
    if (!guide.finishes && readFinishes) guide = normalizeGuide({ ...guide, finishes: readFinishes });
    // the colours the product comes in, from its own web page. Never holds up or breaks a scan: at most 45 seconds, and
    // whatever goes wrong the guide is saved without them
    if (FINISHES && finder && finishKind(guide)) {
      send({ type: 'progress', steps: guide.steps.length, phase: 'colours' });
      const limit = AbortSignal.any([stop.signal, AbortSignal.timeout(45000)]);
      try {
        const search = async prompt => { let urls = []; const reply = await ask('colours', [{ role: 'user', content: prompt }], undefined, { by: finder, signal: limit, search: 8, onFound: u => { urls = u; } }); return { reply, urls }; };
        const r = await lookupFinishes(guide, { search, get: pageGetter({ signal: limit }) });
        r.tried.forEach(t => console.log(`colours: ${t.url}: ${t.why}`));
        if (r.finishes.length) guide = normalizeGuide({ ...guide, finishes: mergeFinishes(guide, r.finishes) });
        console.log(`colours: ${r.finishes.map(f => f.name).join(', ') || r.why || 'none found'}`);
      } catch (e) { if (aborted) return; console.warn('colours not looked up:', e.message); }
    }

    guide.id = scanId;
    delete guide.example; // only the built-in example may hide the accuracy notes, never a scan (or text planted in a manual)
    const total = calls.every(c => c.usd != null) ? Math.round(calls.reduce((s, c) => s + c.usd, 0) * 10000) / 10000 : null;
    console.log(`scan cost: ${total == null ? 'incomplete (a call had no price)' : '$' + total.toFixed(4)}`);
    const stored = { ...guide, created: new Date().toISOString(), pages, model: MODEL, check: { ...countIssues(checks), autofixed, repaired, compared },
      cost: { usd: total, calls } };
    delete stored.public; // publication is set by the backend, never the model
    // keep the manual: the PDF itself, or the page pictures when they were made from a PDF (photos are not in page order)
    try {
      const dir = path.join(PAGES, guide.id), pdf = files.find(isPdf);
      if (pdf) { await mkdir(dir, { recursive: true }); await writeFile(path.join(dir, 'manual.pdf'), pdf.buffer); stored.manual = { pdf: true }; }
      else if (req.body?.from_pdf === '1') {
        await mkdir(dir, { recursive: true });
        await Promise.all(files.map((f, i) => writeFile(path.join(dir, `${String(i + 1).padStart(3, '0')}.jpg`), f.buffer)));
        stored.manual = { images: files.length };
      }
    } catch (e) { console.warn('manual pages not saved:', e.message); }
    await withAccountLock(user.id, async () => {
      if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(user.id)) {
        throw Object.assign(new Error('Your account was deleted, so the guide was not kept.'), { code: 'gone' });
      }
      // A recovery envelope is never used for normal reads, listing or access checks.
      try {
        await mkdir(RECOVERY, { recursive: true });
        await writeFile(path.join(RECOVERY, `${scanId}.json`), JSON.stringify({ ownerId: user.id, guide: stored }));
      } catch (e) { console.warn('recovery snapshot failed:', e.message); }
      saveAttempted = true;
      await saveProcessedGuide(stored, { ownerId: user.id, isPublic: false });
      saved = true;
      await rm(path.join(RECOVERY, `${scanId}.json`), { force: true }).catch(e => console.warn('recovery cleanup:', e.message));
    });
    if (!aborted) send({ type: 'done', guide: guideForResponse(stored, { admin: isAdmin(user), manual: true }) });
  } catch (e) {
    if (!aborted) console.error('analyze failed:', e?.status || '', e?.message, e?.status ? '' : `\n${String(e?.stack || '').split('\n').slice(1, 4).join('\n')}`);
    const pdfRejected = files.some(isPdf) && e?.status === 400 && /pdf|document/i.test(e?.message || '');
    const message = e?.code === 'guide_storage'
        ? `We could not confirm that your guide was saved. Check My guides before scanning again. Reference: ${scanId}.`
        : friendly(e);
    if (!aborted) send({ type: 'error', error: message, ...(pdfRejected ? { code: 'pdf_rejected', detail: apiReason(e) } : {}) });
  } finally {
    // A timed-out write may already have committed. Never delete a remote row from this cleanup path.
    if (!saved && !saveAttempted) await cleanupGuideFiles(scanId);
  }
  res.end();
}));

// "Stuck on this step?": the browser sends only the guide, the step and the question; the context comes from the stored guide
app.post('/api/ask', requireUser, asyncRoute(async (req, res) => {
  if (!asker) return needKey(res);
  const { guide: id, step, question } = req.body || {};
  if (typeof question !== 'string') return res.status(400).json({ error: 'Ask a question first.' });
  const q = question.trim();
  if (!q) return res.status(400).json({ error: 'Ask a question first.' });
  if (q.length > 500) return res.status(400).json({ error: 'Please keep the question under 500 characters.' });
  if (!asks(req.user.id) || !askIps(req.ip)) return res.status(429).json({ error: 'That is a lot of questions in one hour. Try again a little later.' });
  if (!askDay('all')) { console.warn('ask: daily limit reached'); return res.status(503).json({ error: 'The help box is resting for today. Try again tomorrow.' }); }
  let g;
  if (id === 'example-bookcase') g = JSON.parse(await readFile(path.join(here, '..', 'web', 'public', 'examples', 'bookcase.json'), 'utf8'));
  else if (typeof id === 'string' && /^[\w-]{1,64}$/.test(id)) {
    const row = await getGuideRecord(id);
    if (canView(req.user, row)) {
      g = row.payload;
      if (teamLook(req.user, row)) noteAdminView(req.user.email, id, 'guide');
    }
  }
  if (!g) return res.status(404).json({ error: 'Guide not found' });
  const counted = !isAdmin(req.user);
  if (counted && offTopicCount(id, req.user.id) >= ASK_OFF_TOPIC)
    return res.status(403).json({ error: `The help box is closed for this guide after ${ASK_OFF_TOPIC} questions that were not about the build.` });
  if (counted && !takeAsk(id, req.user.id, ASK_PER_GUIDE))
    return res.status(429).json({ error: `You have used all ${ASK_PER_GUIDE} questions for this guide.` });
  const n = Math.max(0, Math.min(g.steps.length, Number.parseInt(step, 10) || 0)), s = g.steps[n - 1];
  const ctx = { product: g.product, step_number: n, total_steps: g.steps.length,
    step: s ? { title: s.title, text: s.text, tip: s.tip, warn: s.warn, need: (s.need || []).map(([p, k]) => ({ id: p, qty: k, name: g.parts?.[p]?.name })) } : 'Parts check before building',
    previous: g.steps[n - 2]?.text || null, next: g.steps[n]?.text || null };
  try {
    let answer = (await asker.ask([{ role: 'user', content: ASK_PROMPT(ctx, q) }])).trim();
    const off = /\[OFF_TOPIC\]/i.test(answer);
    answer = answer.replace(/\s*\[OFF_TOPIC\]\s*/gi, ' ').trim();
    if (off && counted) {
      const used = noteOffTopic(id, req.user.id), left = ASK_OFF_TOPIC - used;
      if (left <= 0) answer += ' The help box is now closed for this guide.';
      else if (left === 1) answer += ' One more question that is not about this build and the help box closes for this guide.';
    }
    res.json({ answer });
  } catch (e) {
    if (counted) giveBackAsk(id, req.user.id);
    res.status(502).json({ error: friendly(e) });
  }
}));

// the signed-in user's guides (admins also see the guides from before accounts)
app.get('/api/guides', requireUser, asyncRoute(async (req, res) => {
  const rows = await listGuideRows(isAdmin(req.user) ? {} : { ownerId: req.user.id });
  const summary = r => ({ id: r.id, product: r.product, steps: r.steps, created: r.created });
  const own = rows.filter(r => r.owner === req.user.id).map(summary);
  const old = rows.filter(r => r.owner === null && !r.public).map(r => ({ ...summary(r), old: true }));
  const others = rows.filter(r => r.owner && r.owner !== req.user.id && !r.public).map(r => ({ ...summary(r), team: true }));
  res.json([...own, ...old, ...others]);
}));
// The existing catalogue keeps its checked-in list of IDs. Guide contents and visibility come from Supabase.
const cards = new Map();
const EXAMPLE = path.join(here, '..', 'web', 'public', 'examples');
function cardFromGuide(id, g, extra = {}) {
  const parts = Object.values(normalizeGuide(g).parts).filter(inBox);
  const count = board => parts.filter(p => isBoard(p) === board).reduce((n, p) => n + (Number(p.qty) || 1), 0);
  return { id, product: String(g.product || '').replace(/^\s*ok\.\s*/i, ''), summary: g.summary || '',
    steps: g.steps?.length || 0, minutes: Number(g.time_minutes) || null, people: Number(g.people) || null,
    boards: count(true), fittings: count(false), tools: g.tools || [], ...extra };
}
const libraryCards = createLibraryCards({ listGuideRows, getGuideRecord, makeCard: cardFromGuide });
async function card(id, file, extra = {}) {
  const { mtimeMs } = await stat(file);
  let c = cards.get(id);
  if (!c || c.mtimeMs !== mtimeMs) {
    // counted as the person unpacking sees them: furniture from another box left out, runners and rods are fittings
    const g = JSON.parse(await readFile(file, 'utf8')), parts = Object.values(normalizeGuide(g).parts).filter(inBox);
    const count = board => parts.filter(p => isBoard(p) === board).reduce((n, p) => n + (Number(p.qty) || 1), 0);
    c = { mtimeMs, product: String(g.product || '').replace(/^\s*ok\.\s*/i, ''), summary: g.summary || '', steps: g.steps?.length || 0,
      minutes: Number(g.time_minutes) || null, people: Number(g.people) || null, boards: count(true), fittings: count(false), tools: g.tools || [] };
    cards.set(id, c);
  }
  const { mtimeMs: _m, ...rest } = c;
  return { id, ...rest, ...extra };
}
const coverUrl = async id => { try { return `/api/library/${id}/cover.jpg?v=${Math.round((await stat(path.join(COVERS, `${id}.jpg`))).mtimeMs)}`; } catch { return null; } };
app.get('/api/library', asyncRoute(async (_req, res) => {
  const manifest = JSON.parse(await readFile(path.join(LIB, 'manuals.json'), 'utf8'));
  // count and average per card, read alongside the guides; the list still shows when ratings cannot be read
  const ratings = ratingSummaries([...manifest.map(e => e.id), EXAMPLE_ID])
    .catch(e => { console.warn('library ratings:', e.message); return null; });
  const out = await Promise.all((await libraryCards(manifest)).map(async ({ row, entry, card }) => ({ ...card,
    title: row.title || entry.title || null, article: row.article ?? entry.article ?? null, cover: await coverUrl(row.id) })));
  out.forEach(c => (c.title ||= c.product));
  out.sort((a, b) => a.title.localeCompare(b.title));
  try {
    const ex = await card('example-bookcase', path.join(EXAMPLE, 'bookcase.json'), { example: true, article: null,
      cover: existsSync(path.join(EXAMPLE, 'bookcase-cover.jpg')) ? '/examples/bookcase-cover.jpg' : null });
    out.unshift({ ...ex, title: ex.product.replace(/\s*\(example\)\s*$/i, '') });
  } catch { /* no example */ }
  const sums = await ratings;
  if (sums) for (const c of out) c.rating = sums.get(c.id) ?? null;
  res.set('Cache-Control', 'no-cache').json(out);
}));
app.get('/api/library/:id/cover.jpg', viewable, (req, res) => {
  res.sendFile(path.join(COVERS, `${req.params.id}.jpg`), { maxAge: '30d' }, err => err && res.status(404).end());
});
// delete a guide and the manual it was made from (only the owner)
app.delete('/api/guides/:id', requireUser, asyncRoute(async (req, res) => {
  const row = /^[\w-]{1,64}$/.test(req.params.id) ? await getGuideRecord(req.params.id) : null;
  if (!row || !(row.owner === req.user.id || (!row.owner && !row.public && isAdmin(req.user)))) return res.status(404).json({ error: 'Guide not found' });
  await removeGuide(row.id);
  res.json({ ok: true });
}));
// delete the account: its guides, manuals, ratings and sessions
app.delete('/api/me', requireUser, asyncRoute(async (req, res) => {
  await withAccountLock(req.user.id, async () => {
    for (const g of await listGuideRows({ ownerId: req.user.id })) await removeGuide(g.id);
    await cleanupAccountRecovery(req.user.id);
    await deleteRatings({ userId: req.user.id }); // before the account: if Supabase fails, the account stays and can try again
    deleteUser(req.user);
  });
  res.append('Set-Cookie', '__Host-bi_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
  console.log('account deleted');
  res.json({ ok: true });
}));
async function removeGuide(id) {
  await deleteProcessedGuide(id);
  await deleteRatings({ guideId: id });
  deleteAsksOfGuide(id);
  await cleanupGuideFiles(id);
}
async function cleanupGuideFiles(id) {
  // A cloud acknowledgement comes first. Local assets are never used to recreate deleted guides.
  const local = [
    rm(path.join(DATA, `${id}.json`), { force: true }),
    rm(path.join(RECOVERY, `${id}.json`), { force: true }),
    rm(path.join(PAGES, id), { recursive: true, force: true }),
    rm(path.join(VOICE, id), { recursive: true, force: true })
  ];
  for (const result of await Promise.allSettled(local)) {
    if (result.status === 'rejected') console.warn(`local cleanup ${id}:`, result.reason.message);
  }
  // the model's raw replies for this scan (server/data/raw/<id>-<pass>.txt)
  try { for (const f of await readdir(RAW)) if (f.startsWith(`${id}-`)) await rm(path.join(RAW, f), { force: true }); }
  catch (e) { if (e.code !== 'ENOENT') console.warn(`raw cleanup ${id}:`, e.message); }
}
async function cleanupAccountRecovery(ownerId) {
  let files;

  try {
    files = await readdir(RECOVERY);
  } catch (e) {
    if (e.code === 'ENOENT') return;
    throw e;
  }

  for (const file of files.filter(
      f => /^[\w-]{1,64}\.json$/.test(f)
  )) {
    let recovery;

    try {
      recovery = JSON.parse(
          await readFile(path.join(RECOVERY, file), 'utf8')
      );
    } catch (e) {
      // Another scan may have successfully removed its snapshot.
      if (e.code === 'ENOENT') continue;

      // Preserve an unreadable snapshot rather than guessing its owner.
      if (e instanceof SyntaxError) {
        console.warn(
            'Invalid recovery snapshot left for manual cleanup:',
            file
        );
        continue;
      }

      throw e;
    }

    if (recovery?.ownerId === ownerId) {
      await cleanupGuideFiles(file.slice(0, -5));
    }
  }
}

/* ---------- ratings: one per person and guide, changed by saving again ---------- */
// only for a guide the person can open (the example too), and only signed in, so each rating is one real person's
const EXAMPLE_ID = 'example-bookcase';
const rateable = (user, id, row) => id === EXAMPLE_ID || (canView(user, row) && !teamLook(user, row));
const rates = limiter(30, 60 * 60e3); // saves per account per hour
const ratingRoute = asyncRoute(async (req, res, next) => {
  if (!/^[\w-]{1,64}$/.test(req.params.id)) return res.status(404).json({ error: 'Guide not found' });
  const row = req.params.id === EXAMPLE_ID ? null : await getGuideRecord(req.params.id);
  if (!rateable(req.user, req.params.id, row)) return res.status(404).json({ error: 'Guide not found' });
  req.guideRow = row;
  next();
});
// how the guide is rated (count and average) is shown to everyone who can open it, signed in or not; the person's own
// rating only to them
app.get('/api/guides/:id/rating', asyncRoute(async (req, res) => {
  const id = req.params.id;
  if (!/^[\w-]{1,64}$/.test(id)) return res.status(404).json({ error: 'Guide not found' });
  const row = id === EXAMPLE_ID ? null : await getGuideRecord(id);
  if (id !== EXAMPLE_ID && !canView(req.user, row)) return res.status(404).json({ error: 'Guide not found' });
  if (teamLook(req.user, row)) noteAdminView(req.user.email, id, 'guide');
  const [summary, rating] = await Promise.all([ratingSummaries([id]).then(m => m.get(id)),
    req.user && rateable(req.user, id, row) ? ratingOf(id, req.user.id) : null]);
  res.json({ summary, rating });
}));
app.put('/api/guides/:id/rating', requireUser, ratingRoute, asyncRoute(async (req, res) => {
  const { stars, comment = '' } = req.body || {};
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return res.status(400).json({ error: 'Choose 1 to 5 stars.' });
  if (typeof comment !== 'string') return res.status(400).json({ error: 'Bad request.' });
  // plain text only: control characters out (line breaks stay), at most 500 characters
  const text = comment.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '').trim();
  if (text.length > 500) return res.status(400).json({ error: 'Please keep the comment under 500 characters.' });
  if (!rates(req.user.id)) return res.status(429).json({ error: 'That is a lot of ratings in one hour. Try again later.' });
  const g = req.guideRow?.payload ?? JSON.parse(await readFile(path.join(EXAMPLE, 'bookcase.json'), 'utf8'));
  const rating = await saveRating({ guideId: req.params.id, userId: req.user.id, stars, comment: text,
    product: String(g.furniture || g.product || '').slice(0, 100) || null, company: g.company ? String(g.company).slice(0, 60) : null });
  const summary = (await ratingSummaries([req.params.id])).get(req.params.id);
  res.json({ rating, summary });
}));
// all ratings combined, for admins: per guide (count, average, stars) and the newest comments, without who wrote them
app.get('/api/ratings', requireUser, asyncRoute(async (req, res) => {
  if (!isAdmin(req.user)) return res.status(404).json({ error: 'Not found' });
  const [guides, comments] = await Promise.all([allRatingSummaries(), ratingComments()]);
  res.json({ guides, comments });
}));
// the manual a guide was made from: the PDF, or page n as a picture
app.get('/api/guides/:id/manual.pdf', manualViewable, (req, res) => {
  res.sendFile(path.join(PAGES, req.params.id, 'manual.pdf'), err => err && res.status(404).end());
});
app.get('/api/guides/:id/page/:n', manualViewable, (req, res) => {
  if (!/^\d{1,3}$/.test(req.params.n)) return res.status(400).end();
  res.sendFile(path.join(PAGES, req.params.id, `${req.params.n.padStart(3, '0')}.jpg`), err => err && res.status(404).end());
});
// recordings of the spoken steps (scripts/voice.mjs), named after their words (clipName in web/src/speech.js)
// the example is a file of the website, not a stored guide: its recordings are open to everyone, as it is
const voiceViewable = (req, res, next) => (req.params.id === EXAMPLE_ID ? next() : viewable(req, res, next));
app.get('/api/guides/:id/voice', voiceViewable, asyncRoute(async (req, res) => {
  const files = await readdir(path.join(VOICE, req.params.id)).catch(() => []);
  res.json({ clips: files.filter(f => /^[0-9a-f]{16}\.mp3$/.test(f)).map(f => f.slice(0, 16)) });
}));
app.get('/api/guides/:id/voice/:name.mp3', voiceViewable, (req, res) => {
  if (!/^[0-9a-f]{16}$/.test(req.params.name)) return res.status(400).end();
  res.sendFile(path.join(VOICE, req.params.id, `${req.params.name}.mp3`), { maxAge: '30d', headers: { 'Cache-Control': 'private, max-age=2592000' }, cacheControl: false }, err => err && !res.headersSent && res.status(404).end());
});
app.get('/api/guides/:id', viewable, (req, res) => {
  res.json(guideForResponse(req.guideRow.payload, { admin: isAdmin(req.user), manual: ownsGuide(req.user, req.guideRow) }));
});

// production: serve the built web app
const dist = path.join(here, '..', 'dist');
// where the compare pass loads web/render.html: this server once the app is built, else the Vite dev server
const renderBase = () => process.env.RENDER_URL || (existsSync(path.join(dist, 'render.html')) ? `http://localhost:${PORT}` : `https://localhost:${process.env.WEB_PORT || 5173}`);
// the page itself: only our own scripts; styles inline (the step card sets a few); pictures from data:/blob: URLs
const CSP = ["default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'",
  "font-src 'self'", "img-src 'self' data: blob:", "media-src 'self' blob:", "connect-src 'self' blob: data:",
  "worker-src 'self' blob:", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'"].join('; ');
app.use((req, res, next) => { if (!req.path.startsWith('/api/')) res.set('Content-Security-Policy', CSP); next(); });
app.use(express.static(dist));
app.get(/^\/(?!api\/).*/, (_req, res, next) => res.sendFile(path.join(dist, 'index.html'), err => err && next()));

// anything that throws: a short JSON answer, never the stack trace
app.use((err, _req, res, _next) => {
  console.error('request failed:', err?.message);
  if (res.headersSent) return res.end();
  if (err?.code === 'guide_storage' || err?.code === 'rating_storage') return res.status(503).json({ error: err.message });
  const s = err?.status && err.status < 500 ? err.status : 500;
  res.status(s).json({ error: s === 413 ? 'That is too large.' : s === 400 ? 'Bad request.' : 'Something went wrong.' });
});

function parseJson(text) {
  const tries = [text, text.match(/```(?:json)?\s*([\s\S]*?)```/)?.[1], text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)];
  for (const t of tries) { if (!t) continue; try { return JSON.parse(t); } catch { /* next */ } }
  return null;
}
// the API's own error text, without the SDK's status prefix and JSON wrapper
function apiReason(e) { return String(e?.error?.error?.message || e?.message || 'unknown reason').replace(/^\d{3}\s*/, '').slice(0, 200); }
function friendly(e) {
  const s = e?.status;
  if (s === 401) return e?.where ? `${e.where} rejected the key (${apiReason(e)}). Check SCAN_API_KEY in .env.` : 'Claude rejected the key. Check ANTHROPIC_API_KEY in .env.';
  if (s === 402) return 'The AI account is out of credit. Top it up and try again.';
  if (s === 429) return 'Too many requests to the AI right now. Wait a minute and try again.';
  if (e?.code === 'LIMIT_FILE_SIZE') return 'A file is too big. Up to 24 MB each.';
  if (e?.code === 'LIMIT_FILE_COUNT' || e?.code === 'LIMIT_UNEXPECTED_FILE') return 'Too many files. Up to 60 per scan.';
  if (s === 413 || /too large|too many pages/i.test(e?.message)) return 'Too much at once. Try fewer pages, or split the PDF.';
  if (s === 400 && /pdf|document/i.test(e?.message)) return `The AI could not open that PDF (${apiReason(e)}).`;
  if (s === 529 || s >= 500) return 'The AI is busy right now. Try again in a minute.';
  return e?.message || 'Something went wrong.';
}

app.listen(PORT, () => console.log(`Buildit API on http://localhost:${PORT}  (AI: ${ai ? MODEL : 'off, no API key'})`))
    .on('error', e => {
      // usually a Buildit server that is still running in another terminal
      if (e.code === 'EADDRINUSE') console.error(`Port ${PORT} is already in use: Buildit is probably still running somewhere else. Stop it (Ctrl+C in that terminal, or: lsof -ti :${PORT} | xargs kill) and start again.`);
      else console.error('Server could not start:', e.message);
      process.exit(1);
    });