// Growing the fitting models from scanned manuals (docs/fitting-models.md). A person picks every model that goes in.
//   node scripts/fittings.mjs missing
//       fittings the saved guides still draw as a traced shape or a stand-in, grouped by name: the to-do list
//   node scripts/fittings.mjs build <guide> <part> [--kind <name>] [--tries 3] [--forms "ends=round|square"] [--image <file>]... [--dry]
//       the scan model writes Blender code for that fitting from the manual's pages (about $0.80 a try with Astra);
//       each try is checked, run in a sandbox, rendered and listed in server/data/fittings/<kind>/<time>/index.html
//   node scripts/fittings.mjs build <guide> <part> --extend <kind> --forms "choice=drawn|other"
//       the same for a new form of a model in assets/blender/fittings/: it keeps the old pieces and adds the new ones
//   node scripts/fittings.mjs try <kind> <code.py> [--forms ...] [--guide <id> --part <id>]
//       check, sandbox and render any model code (no AI): for a hand-written model or a changed try
//   node scripts/fittings.mjs approve <kind> <try folder> [--force]
//       put a picked try into the models (assets/blender/fittings/<kind>.py, web/src/fittings-data.js), rebuild, test
//   node scripts/fittings.mjs use <guide> <part> <kind> [--style a=b,c=d] [--len 450] [--copy | --apply]
//       draw a guide's part from a model: dry run by default, --copy saves a private test copy, --apply changes the
//       guide (a backup is kept in server/data/fittings/backups/)
import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkCode, dataFile, familyEntry, fittingBrief, kindFromName, KIND_RE, missingFittings, replyBlocks, sandboxed, useFamily } from '../server/fittings-tools.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BLENDER_DIR = path.join(root, 'assets', 'blender'), OUT_ROOT = path.join(root, 'server', 'data', 'fittings');
const PAGES = id => path.join(root, 'server', 'data', 'pages', id);
const [cmd, ...rest] = process.argv.slice(2);
const flags = name => rest.flatMap((a, i) => (a === `--${name}` && rest[i + 1] != null ? [rest[i + 1]] : []));
const flag = name => flags(name)[0];
const has = name => rest.includes(`--${name}`);
const args = rest.filter((a, i) => !a.startsWith('--') && !(rest[i - 1]?.startsWith('--') && !['--dry', '--copy', '--apply', '--force'].includes(rest[i - 1])));
const die = msg => { console.error(msg); process.exit(1); };
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
const store = () => import('../server/guide-store.js');
const fresh = async () => (await import(`${pathToFileURL(path.join(root, 'web/src/fittings.js')).href}?t=${Date.now()}`));

/** "ends=round|square;mount=a|b" → {ends: ['round', 'square'], mount: ['a', 'b']} */
const parseForms = s => Object.fromEntries((s || '').split(/[;,]/).map(x => x.trim()).filter(Boolean).map(x => {
  const [c, v] = x.split('='); const vals = (v || '').split('|').map(t => t.trim()).filter(Boolean);
  if (!c || vals.length < 2) die(`--forms "${x}": write choice=drawn|other (at least two values)`);
  return [c.trim(), vals];
}));

function blender() {
  const found = spawnSync('which', ['blender'], { encoding: 'utf8' }).stdout.trim();
  if (!found) die('Blender is not on the PATH (needs Blender 5.2).');
  return found;
}

/** Run one try's code in the sandbox: checks, pictures, model.glb → result.json in dir. */
function runTry(dir) {
  const [c, a] = sandboxed(blender(), ['-b', '--factory-startup', '--python', path.join(BLENDER_DIR, 'fitting_try.py'), '--',
    path.join(dir, 'code.py'), dir, path.join(dir, 'spec.json')], { readDirs: [BLENDER_DIR], writeDirs: [dir] });
  const r = spawnSync(c, a, { encoding: 'utf8', timeout: 240000 });
  const file = path.join(dir, 'result.json');
  if (!existsSync(file)) return { ok: false, problems: [`Blender stopped without a result${r.error ? ` (${r.error.message})` : ''}: ${(r.stderr || r.stdout || '').slice(-600)}`], notes: [], tris: {} };
  return JSON.parse(readFileSync(file, 'utf8'));
}

const esc = s => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
function report(dir, { title, pictures, tries }) {
  const pics = pictures.map(p => `<figure><img src="${esc(p.file)}"><figcaption>${esc(p.label)}</figcaption></figure>`).join('');
  const rows = tries.map(t => {
    const imgs = existsSync(path.join(dir, t.name)) ? readdirSync(path.join(dir, t.name)).filter(f => f.startsWith('view-')).sort()
      .map(f => `<figure><img src="${esc(t.name)}/${esc(f)}"><figcaption>${esc(f.slice(5, -4))}</figcaption></figure>`).join('') : '';
    const r = t.result || { problems: [], notes: [] };
    return `<section class="${r.ok ? 'ok' : 'bad'}"><h2>${esc(t.name)}: ${r.ok ? 'passes the checks' : 'fails the checks'}${t.usd != null ? ` · $${t.usd}` : ''}</h2>
<ul>${(r.problems || []).map(p => `<li class="p">${esc(p)}</li>`).join('')}${(r.notes || []).map(p => `<li>${esc(p)}</li>`).join('')}
<li>triangles: ${esc(Object.entries(r.tris || {}).map(([k, v]) => `${k} ${v}`).join(', '))}</li></ul>
${t.entry ? `<p><b>${esc(t.entry.label)}</b>: ${esc(t.entry.looks)}<br>Place: ${esc(t.entry.place)}<br>Forms: ${esc(JSON.stringify(t.entry.forms || {}))} · Sizes: ${esc(JSON.stringify(t.entry.sizes || {}))}</p>` : ''}
<div class="row">${imgs}</div><p><code>node scripts/fittings.mjs approve ${esc(t.kind)} ${esc(path.relative(root, path.join(dir, t.name)))}</code> · <a href="${esc(t.name)}/code.py">code</a></p></section>`;
  }).join('\n');
  writeFileSync(path.join(dir, 'index.html'), `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title>
<style>body{font:14px system-ui;margin:24px;max-width:1500px}figure{display:inline-block;margin:0 8px 8px 0}figure img{height:260px;border:1px solid #ccc}
figcaption{font-size:12px;color:#555}section{border-top:2px solid #ddd;padding-top:8px;margin-top:16px}.bad h2{color:#b00}.ok h2{color:#070}li.p{color:#b00}code{background:#f4f4f4;padding:2px 4px}</style>
<h1>${esc(title)}</h1><div class="row">${pics}</div>${rows}`);
}

async function missing() {
  const { listGuideRows, getProcessedGuide } = await store();
  const groups = new Map();
  for (const row of await listGuideRows()) {
    let g; try { g = await getProcessedGuide(row.id); } catch { continue; }
    if (!g) continue;
    const pdf = existsSync(path.join(PAGES(row.id), 'manual.pdf')), jpg = existsSync(path.join(PAGES(row.id), '001.jpg'));
    for (const f of missingFittings(g)) {
      const k = `${f.key}|${f.how}`;
      if (!groups.has(k)) groups.set(k, { key: f.key, how: f.how, items: [] });
      groups.get(k).items.push({ ...f, guide: row.id, product: g.product, pages: f.pages, manual: jpg ? 'pages' : pdf ? 'pdf' : 'none' });
    }
  }
  const list = [...groups.values()].sort((a, b) => new Set(b.items.map(i => i.guide)).size - new Set(a.items.map(i => i.guide)).size || a.key.localeCompare(b.key));
  if (!list.length) return console.log('Every fitting in the saved guides has a model.');
  for (const g of list) {
    const guides = new Set(g.items.map(i => i.guide)).size, pieces = g.items.reduce((n, i) => n + i.n, 0);
    console.log(`${g.key || '(no name)'} · ${g.how} · ${guides} guide${guides > 1 ? 's' : ''}, ${pieces} piece${pieces > 1 ? 's' : ''}`);
    for (const i of g.items.slice(0, 4)) console.log(`    ${i.guide} part ${i.id} "${i.name}" in ${i.product}, step ${i.steps.join(', ')}${i.pages.length ? `, page ${i.pages.join(', ')}` : ''}${i.manual === 'pages' ? '' : ` (manual: ${i.manual})`}`);
    if (g.items.length > 4) console.log(`    and ${g.items.length - 4} more`);
  }
}

async function build() {
  const [guideId, partId] = args;
  if (!guideId || !partId) die('build <guide> <part>');
  const { getProcessedGuide } = await store();
  const g = await getProcessedGuide(guideId);
  if (!g) die(`no guide ${guideId}`);
  const part = g.parts[partId];
  if (!part) die(`no part ${partId} in ${guideId}`);
  const { FAMILIES } = await fresh();
  const extendKind = flag('extend'), kind = extendKind || flag('kind') || kindFromName(part.name);
  if (!KIND_RE.test(kind)) die(`"${kind}" is not a usable model name: give --kind with lower-case letters and _`);
  if (!extendKind && FAMILIES[kind]) die(`there is a model "${kind}" already: use --extend ${kind} to add a form, or another --kind`);
  let extend = null, forms = parseForms(flag('forms'));
  if (extendKind) {
    const file = path.join(BLENDER_DIR, 'fittings', `${extendKind}.py`);
    if (!existsSync(file)) die(`--extend works for models in assets/blender/fittings/; ${extendKind} is not there`);
    if (!Object.keys(forms).length) die('--extend needs --forms with the new form(s)');
    extend = readFileSync(file, 'utf8');
    // the model keeps its forms; the new values come after them
    const old = Object.fromEntries(Object.entries(FAMILIES[extendKind].forms || {}).map(([c, v]) => [c, Object.keys(v)]));
    for (const [c, vals] of Object.entries(old)) forms[c] = [...vals, ...(forms[c] || []).filter(v => !vals.includes(v))];
  }
  // the pictures: the parts list (pages 2-3) and the pages of the steps that use the part, at most 5, plus --image files
  const dirPages = PAGES(guideId), stepPages = [];
  for (const [i, s] of g.steps.entries()) if (s.page != null && (s.need.some(([n]) => n === partId) || g.hardware.some(h => h.part === partId && h.step === i + 1) || g.panels.some(p => p.part === partId && p.step === i + 1))) stepPages.push([+s.page, `step ${i + 1}: ${s.title}`]);
  const pages = [[2, 'the parts list'], [3, 'the parts list (continued)'], ...stepPages].filter(([n], i, a) => a.findIndex(x => x[0] === n) === i);
  const files = pages.map(([n, label]) => ({ file: path.join(dirPages, `${String(n).padStart(3, '0')}.jpg`), label: `manual page ${n} (${label})` })).filter(p => existsSync(p.file)).slice(0, 5);
  for (const f of flags('image')) { if (!existsSync(f)) die(`no file ${f}`); files.push({ file: path.resolve(f), label: `an enlarged crop of the drawing (${path.basename(f)})` }); }
  if (!files.length) die(existsSync(path.join(dirPages, 'manual.pdf')) ? `this guide keeps its manual as a PDF: save the pages with the part as pictures and pass them with --image` : `no manual pages stored for ${guideId}: pass pictures with --image`);

  const dir = path.join(OUT_ROOT, kind, `${stamp()}-${guideId}-${partId}`);
  mkdirSync(path.join(dir, 'pictures'), { recursive: true });
  const pictures = files.map((p, i) => { const name = `pictures/${i + 1}${path.extname(p.file)}`; copyFileSync(p.file, path.join(dir, name)); return { ...p, file: name }; });
  const template = readFileSync(path.join(BLENDER_DIR, 'fitting-brief.md'), 'utf8'), helpers = readFileSync(path.join(BLENDER_DIR, 'lib.py'), 'utf8');
  const { text, spec } = fittingBrief(template, { kind, id: partId, part, guide: g, pictures: pictures.map(p => p.label), helpers, forms, extend });
  writeFileSync(path.join(dir, 'brief.txt'), text);
  writeFileSync(path.join(dir, 'source.json'), JSON.stringify({ guide: guideId, part: partId, product: g.product, name: part.name, extend: extendKind || null }, null, 1));
  console.log(`${kind}: ${pictures.length} pictures, brief in ${path.relative(root, dir)}/brief.txt`);
  if (has('dry')) return;

  const { scanModel } = await import('../server/ai.js');
  const ai = scanModel();
  if (!ai) die('no scan model set up (.env)');
  const n = Math.max(1, Math.min(5, Number(flag('tries') || 3)));
  const mime = f => (/\.png$/i.test(f) ? 'image/png' : 'image/jpeg');
  const content = [...pictures.map(p => ({ type: 'image', source: { type: 'base64', media_type: mime(p.file), data: readFileSync(path.join(dir, p.file)).toString('base64') } })), { type: 'text', text }];
  console.log(`asking ${ai.model} for ${n} tries (several minutes each, in parallel)…`);
  let total = 0;
  const tries = await Promise.all(Array.from({ length: n }, async (_, i) => {
    const name = `try${i + 1}`, tdir = path.join(dir, name), t0 = Date.now();
    mkdirSync(tdir, { recursive: true });
    let usd = null;
    try {
      const reply = await ai.ask([{ role: 'user', content }], { onUsage: u => { usd = u.usd; total += u.usd || 0; } });
      writeFileSync(path.join(tdir, 'reply.txt'), reply);
      const { code, entry } = replyBlocks(reply);
      if (!code) return { name, kind, usd, result: { ok: false, problems: ['the reply has no python block'], notes: [] } };
      writeFileSync(path.join(tdir, 'code.py'), code);
      if (entry) writeFileSync(path.join(tdir, 'entry.json'), JSON.stringify(entry, null, 1));
      writeFileSync(path.join(tdir, 'spec.json'), JSON.stringify(spec, null, 1));
      const bad = checkCode(code);
      const result = bad.length ? { ok: false, problems: bad.map(b => `not run: ${b}`), notes: [], tris: {} } : runTry(tdir);
      if (!entry) { result.ok = false; result.problems.push('the reply has no usable json block (label, looks, place)'); }
      console.log(`${name}: ${result.ok ? 'passes' : 'fails'} the checks, $${usd ?? '?'}, ${Math.round((Date.now() - t0) / 1000)} s`);
      return { name, kind, usd, entry, result };
    } catch (e) {
      console.log(`${name} failed: ${e.message}`);
      return { name, kind, usd, result: { ok: false, problems: [`the call failed: ${e.message}`], notes: [] } };
    }
  }));
  writeFileSync(path.join(dir, 'cost.json'), JSON.stringify({ model: ai.model, usd: Math.round(total * 100) / 100, tries: tries.map(t => ({ name: t.name, usd: t.usd })) }, null, 1));
  report(dir, { title: `${kind} from ${g.product}, part ${partId} "${part.name}"`, pictures, tries });
  console.log(`total $${Math.round(total * 100) / 100}; open ${path.relative(root, path.join(dir, 'index.html'))} and pick one`);
}

async function tryCode() {
  const [kind, codeFile] = args;
  if (!kind || !codeFile || !KIND_RE.test(kind)) die('try <kind> <code.py>');
  const code = readFileSync(codeFile, 'utf8'), dir = path.join(OUT_ROOT, kind, `${stamp()}-try`), tdir = path.join(dir, 'try1');
  mkdirSync(tdir, { recursive: true });
  let spec = { kind, size: null, along: null, screws: [], forms: parseForms(flag('forms')) };
  if (flag('guide') && flag('part')) {
    const { getProcessedGuide } = await store();
    const g = await getProcessedGuide(flag('guide'));
    spec = { ...fittingBrief('', { kind, id: flag('part'), part: g.parts[flag('part')], guide: g, pictures: [], helpers: '', forms: spec.forms }).spec };
    writeFileSync(path.join(dir, 'source.json'), JSON.stringify({ guide: flag('guide'), part: flag('part'), product: g.product, name: g.parts[flag('part')]?.name, extend: null }, null, 1));
  }
  writeFileSync(path.join(tdir, 'code.py'), code);
  writeFileSync(path.join(tdir, 'spec.json'), JSON.stringify(spec, null, 1));
  const entryFile = path.join(path.dirname(codeFile), 'entry.json');
  const entry = existsSync(entryFile) ? JSON.parse(readFileSync(entryFile, 'utf8')) : null;
  if (entry) writeFileSync(path.join(tdir, 'entry.json'), JSON.stringify(entry, null, 1));
  const bad = checkCode(code);
  const result = bad.length ? { ok: false, problems: bad.map(b => `not run: ${b}`), notes: [], tris: {} } : runTry(tdir);
  report(dir, { title: `${kind}: ${path.basename(codeFile)}`, pictures: [], tries: [{ name: 'try1', kind, entry, result }] });
  console.log(`${result.ok ? 'passes' : 'fails'} the checks`);
  for (const p of result.problems || []) console.log('  problem:', p);
  for (const p of result.notes || []) console.log('  note:', p);
  console.log(`pictures: ${path.relative(root, path.join(dir, 'index.html'))}`);
  if (!result.ok) process.exitCode = 2;
}

async function approve() {
  const [kind, tryDir0] = args;
  if (!kind || !tryDir0) die('approve <kind> <try folder>');
  const tryDir = path.resolve(tryDir0);
  const read = f => JSON.parse(readFileSync(path.join(tryDir, f), 'utf8'));
  const spec = read('spec.json'), result = read('result.json'), code = readFileSync(path.join(tryDir, 'code.py'), 'utf8');
  if (spec.kind !== kind) die(`this try builds "${spec.kind}", not "${kind}"`);
  if (!result.ok && !has('force')) die(`this try fails its checks (${result.problems.join('; ')}); --force to take it anyway`);
  const bad = checkCode(code);
  if (bad.length) die(`the code does not pass the code check: ${bad.join('; ')}`);
  const srcFile = path.join(tryDir, '..', 'source.json'), source = existsSync(srcFile) ? JSON.parse(readFileSync(srcFile, 'utf8')) : {};
  const entry = familyEntry(existsSync(path.join(tryDir, 'entry.json')) ? read('entry.json') : {}, { source: source.product ? `${source.product}, part ${source.part}` : '', forms: spec.forms, size: result.size });
  for (const [c, vals] of Object.entries(spec.forms || {})) if (!entry.forms[c]) entry.forms[c] = Object.fromEntries(vals.map(v => [v, v]));

  const modelFile = path.join(BLENDER_DIR, 'fittings', `${kind}.py`);
  mkdirSync(path.dirname(modelFile), { recursive: true });
  writeFileSync(modelFile, `# ${entry.label}: ${entry.looks}\n# Modelled after ${entry.source || 'a manual drawing'}; picked on ${new Date().toISOString().slice(0, 10)} (node scripts/fittings.mjs approve).\n# Frame, roles and forms: see the top of ../hardware.py. build() returns kind('${kind}', ...).\n\n${code.trim()}\n`);
  const { FAMILIES } = await fresh();
  writeFileSync(path.join(root, 'web', 'src', 'fittings-data.js'), dataFile({ ...FAMILIES, [kind]: entry }));
  console.log(`wrote ${path.relative(root, modelFile)} and web/src/fittings-data.js; building the models…`);
  // the models are built in the sandbox too (the picked code is still model-written), from a copy of assets/blender
  const tmp = path.join(OUT_ROOT, `build-${stamp()}`);
  mkdirSync(tmp, { recursive: true });
  for (const f of ['hardware.py', 'lib.py', 'fittings']) cpSync(path.join(BLENDER_DIR, f), path.join(tmp, f), { recursive: true });
  const [c, a] = sandboxed(blender(), ['-b', '--factory-startup', '--python', path.join(tmp, 'hardware.py'), '--', path.join(tmp, 'hardware.glb')],
    { readDirs: [tmp], writeDirs: [tmp] });
  const r = spawnSync(c, a, { encoding: 'utf8', timeout: 300000 });
  const lines = (r.stdout || '').split('\n').filter(l => /triangles|wrote|Error|Traceback/.test(l));
  console.log(lines.join('\n'));
  if (r.status !== 0 || !existsSync(path.join(tmp, 'hardware.glb'))) die(`the models did not build:\n${(r.stderr || r.stdout || '').slice(-1500)}`);
  copyFileSync(path.join(tmp, 'hardware.glb'), path.join(root, 'web', 'public', 'models', 'hardware.glb'));
  if (existsSync(path.join(tmp, 'hardware.blend'))) copyFileSync(path.join(tmp, 'hardware.blend'), path.join(BLENDER_DIR, 'hardware.blend'));
  const t = spawnSync('node', ['--test', ...readdirSync(path.join(root, 'tests')).filter(f => f.endsWith('.test.mjs')).map(f => path.join('tests', f))], { cwd: root, encoding: 'utf8' });
  console.log((t.stdout || '').split('\n').filter(l => /^ℹ (pass|fail)|^not ok/.test(l)).join('\n'));
  if (t.status !== 0) die('tests fail: see npm test');
  console.log(`"${kind}" is in. Next: node scripts/fittings.mjs use <guide> <part> ${kind} --copy, then look at it in the app; commit when it is right.`);
}

async function use() {
  const [guideId, partId, kind] = args;
  if (!guideId || !partId || !kind) die('use <guide> <part> <kind>');
  const { getGuideRecord, saveProcessedGuide, updateProcessedGuide } = await store();
  const { normalizeGuide } = await import('../web/src/guide.js');
  const { checkGuide } = await import('../web/src/check.js');
  const rec = await getGuideRecord(guideId);
  if (!rec) die(`no guide ${guideId}`);
  const style = Object.fromEntries((flag('style') || '').split(',').filter(Boolean).map(s => s.split('=').map(t => t.trim())));
  const num = v => (v == null ? undefined : Number(v));
  const g = useFamily(rec.payload, partId, kind, { style, len: num(flag('len')), d: num(flag('d')) });
  const count = x => { const r = checkGuide(normalizeGuide(structuredClone(x))); return (r.issues || r).filter(i => i.level !== 'info'); };
  const before = count(rec.payload), after = count(g);
  console.log(`check: ${before.length} warnings/errors before, ${after.length} after`);
  for (const i of after.filter(i => !before.some(b => b.code === i.code && (b.text || b.msg) === (i.text || i.msg)))) console.log('  new:', i.level, i.code, i.text || i.msg);
  if (has('copy')) {
    const id = randomUUID().replace(/-/g, '').slice(0, 12);
    await saveProcessedGuide({ ...g, id, product: `${g.product} (model test)` }, { ownerId: rec.owner, isPublic: false });
    if (existsSync(PAGES(guideId))) cpSync(PAGES(guideId), PAGES(id), { recursive: true });
    console.log(`saved a private copy: ${id} (https://localhost:5173/#/guide/${id})`);
  } else if (has('apply')) {
    const backups = path.join(OUT_ROOT, 'backups');
    mkdirSync(backups, { recursive: true });
    const file = path.join(backups, `${guideId}-${stamp()}.json`);
    writeFileSync(file, JSON.stringify(rec, null, 1));
    await updateProcessedGuide(g);
    console.log(`changed ${guideId} (backup: ${path.relative(root, file)})`);
  } else console.log('dry run: --copy saves a private test copy, --apply changes the guide');
}

const run = { missing, build, try: tryCode, approve, use }[cmd];
if (!run) die(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(0, 17).map(l => l.replace(/^\/\/ ?/, '')).join('\n'));
await run();
process.exit(process.exitCode || 0);
