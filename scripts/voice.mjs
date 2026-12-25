// Records the spoken steps of a guide with a voice service (OpenRouter's /audio/speech), one MP3 per screen, for Read
// aloud. The build screen itself says what is spoken there, so the recordings hold exactly the app's words.
//   node scripts/voice.mjs <guide id> [--model elevenlabs/eleven-v4-turbo] [--voice sarah]   counts and prices only
//   … --apply                 records what is missing, into server/data/voice/<guide id>/
//   … --steps 1.1,9.1 --out <folder>   (with --apply) only these screens, as <step>.mp3 in a folder: samples
// Needs `npm run dev` (WEB_PORT). Only the guide's text is sent. Costs money: look at the count first.
import 'dotenv/config';
import { chromium } from 'playwright-core';
import { mkdir, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBrowser } from '../server/render.js';
import { adminSession } from './session.mjs';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args.splice(i, 2)[1]; };
const model = opt('--model', 'elevenlabs/eleven-v4-turbo'), voice = opt('--voice', 'sarah'), only = opt('--steps')?.split(','), folder = opt('--out');
const apply = args.includes('--apply'), id = args.find(a => !a.startsWith('--'));
if (!id || !/^[\w-]{1,64}$/.test(id)) { console.log('Usage: node scripts/voice.mjs <guide id> [--model …] [--voice …] [--apply]'); process.exit(1); }
const API = 'https://openrouter.ai/api/v1', key = process.env.VOICE_API_KEY || process.env.SCAN_API_KEY;
const out = folder || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server', 'data', 'voice', id);

const base = `https://localhost:${process.env.WEB_PORT || 5173}`;
const browser = await chromium.launch({ executablePath: findBrowser(), args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-certificate-errors'] });
const ctx = await browser.newContext({ ignoreHTTPSErrors: true, reducedMotion: 'reduce' });
await ctx.addCookies([{ ...adminSession(), url: base, secure: true, httpOnly: true, sameSite: 'Lax' }]);
const page = await ctx.newPage();
await page.goto(`${base}/#/guide/${id}`);
await page.waitForFunction(() => window.builditSpeech && window.builditViewer?.objs?.length > 0, null, { timeout: 60000 });
let screens = await page.evaluate(async () => {
  const list = [];
  for (let i = 0; i < 600; i++) {
    const s = window.builditSpeech(); list.push(s);
    if (s.step === 'done') break;
    document.querySelector('#next').click(); await new Promise(r => setTimeout(r, 10));
  }
  return list;
});
await browser.close();
if (only) screens = screens.filter(s => only.includes(s.step));
const file = s => path.join(out, `${folder ? s.step : s.name}.mp3`), todo = [], names = new Set();
for (const s of screens) if (!names.has(s.name)) { names.add(s.name); if (!await access(file(s)).then(() => true, () => false)) todo.push(s); }
const chars = todo.reduce((n, s) => n + s.lines.join(' ').length, 0);
const price = (await (await fetch(`${API}/models?output_modalities=speech`)).json()).data?.find(m => m.id === model)?.pricing;
const flat = price && Number(price.completion) === 0;
console.log(`${screens.length} screens, ${names.size} different texts, ${todo.length} to record, ${chars} characters${flat ? `, about $${(chars * price.prompt).toFixed(2)}` : ` (${JSON.stringify(price)})`} with ${model}, voice ${voice}`);
if (!apply) process.exit(0);
await mkdir(out, { recursive: true });
let failed = 0;
const queue = [...todo];
// a few at a time: quick, and gentle on the service
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let s; failed < 3 && (s = queue.shift());) {
    const r = await fetch(`${API}/audio/speech`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model, voice, input: s.lines.join(' '), response_format: 'mp3' }), signal: AbortSignal.timeout(90000) }).catch(e => ({ ok: false, status: e.name, text: async () => '' }));
    if (!r.ok || !/audio/.test(r.headers.get('content-type') || '')) { failed++; console.log(`${s.step}: not recorded (${r.status}) ${(await r.text()).slice(0, 200)}`); continue; }
    await writeFile(file(s), Buffer.from(await r.arrayBuffer()));
    process.stdout.write(`${s.step} `);
  }
}));
if (failed) console.log(`\n${failed} failed${queue.length ? `, stopped with ${queue.length} left` : ''}. Run it again: it records only what is missing.`);
console.log(`\nIn ${out}`);
