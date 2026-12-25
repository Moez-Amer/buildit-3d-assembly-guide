// How the build screen cuts every stored guide into sub-steps (web/src/substeps.js), measured in the viewer itself:
// how many there are, how many pieces and places each one has, and their titles. A change to the rules is judged on all
// guides at once, not on the one that asked for it.
//   node scripts/substeps.mjs [id …]            one line per guide, then the largest sub-steps
//   node scripts/substeps.mjs [id …] --titles   every step with its sub-steps' titles
//   node scripts/substeps.mjs --json <file>     everything, for a comparison
// Needs `npm run dev`. A place is one face or edge of one board; pieces in it are done without moving to another spot.
// It also names what must never happen: two neighbouring sub-steps with one title, no title, or counts that do not add
// up to the step's pieces.
import 'dotenv/config';
import { chromium } from 'playwright-core';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBrowser } from '../server/render.js';
import { listGuideRows, getProcessedGuide } from '../server/guide-store.js';
import { normalizeGuide } from '../web/src/guide.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const j = args.indexOf('--json'), json = j >= 0 ? args.splice(j, 2)[1] : null;
const titles = args.includes('--titles'), only = args.filter(a => a !== '--titles');

const guides = [];
if (!only.length || only.includes('example')) guides.push(['example', JSON.parse(await readFile(path.join(root, 'web/public/examples/bookcase.json'), 'utf8'))]);
for (const row of await listGuideRows()) {
  if (only.length && !only.includes(row.id)) continue;
  const g = await getProcessedGuide(row.id).catch(() => null);
  if (g?.panels?.length) guides.push([row.id, g]);
}
const browser = await chromium.launch({ executablePath: findBrowser(), args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-certificate-errors'] });
const page = await (await browser.newContext({ viewport: { width: 640, height: 480 }, ignoreHTTPSErrors: true, reducedMotion: 'reduce' })).newPage();
await page.goto(`https://localhost:${process.env.WEB_PORT || 5173}/render.html`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.renderReady, null, { timeout: 60000 });

const all = {};
for (const [id, raw] of guides) {
  const g = normalizeGuide(structuredClone(raw));
  all[id] = { product: raw.product || '', steps: await page.evaluate(async g => {
    const { Viewer } = await import('/src/viewer/Viewer.js');
    const c = document.createElement('canvas'), l = document.createElement('div'); document.body.append(c, l);
    const v = new Viewer(c, l, { colors: { wood: '#D6B98E', accent: '#FFB300', edge: '#2A2520' }, reducedMotion: true, split: true });
    v.paused = true; v.load(g);
    const out = [];
    for (let s = 1; s <= v.N; s++) {
      const subs = v.plan[s].subs.map((u, k) => {
        const arrives = u.moving.map(o => ({ o, k: o.kfs.find((f, i) => i > 0 && f.s === s) }));
        v.applyState(s, Infinity, k); v.root.updateMatrixWorld(true);
        const at = o => { const e = o.group.matrixWorld.elements; return [e[12], e[13], e[14]].map(x => Math.round(x * 1000)); };
        return { title: u.title, short: u.short, need: u.need, boards: arrives.filter(x => !x.k.rigid).map(x => [x.o.key, x.o.part]),
          groups: [...new Set(arrives.filter(x => x.k.rigid).map(x => x.k.rigid.key))],
          hw: u.added.map(o => [o.key, o.part, o.parent, o.dir, o.on || null, at(o)]), turn: u.turning.map(o => [o.key, o.part, o.parent, o.dir, null, at(o)]) };
      });
      // every piece of the step in exactly one sub-step
      const done = v.plan[s].subs.flatMap(u => [...u.moving.map(o => o.key), ...u.added.map(o => o.key), ...u.turning.map(o => `turn ${o.key}`)]).sort();
      const should = v.objs.flatMap(o => [...(o.kfs.some((k, i) => k.s === s && (i > 0 || o.parent)) ? [o.key] : []), ...(o.turnStep === s ? [`turn ${o.key}`] : [])]).sort();
      out.push({ lost: String(done) !== String(should), title: g.steps[s - 1].title, text: g.steps[s - 1].text, need: g.steps[s - 1].need, subs });
    }
    v.R.dispose(); v.R.forceContextLoss?.(); c.remove(); l.remove();
    return out;
  }, g) };
}
await browser.close();
if (json) await writeFile(json, JSON.stringify(all));

const size = u => {
  const places = new Set([...u.hw, ...u.turn].filter(h => !h[4]).map(h => h[2] + h[3]));
  return { boards: u.boards.length + u.groups.length, pieces: u.hw.length + u.turn.length, places: places.size,
    kinds: new Set([...u.boards, ...u.hw, ...u.turn].map(h => h[1])).size };
};
const rows = [], defects = [], big = [], silent = [], off = [];
for (const [id, { product, steps }] of Object.entries(all)) {
  const subs = steps.flatMap(s => s.subs);
  const sz = subs.map(size), max = k => Math.max(...sz.map(x => x[k])), avg = k => (sz.reduce((a, x) => a + x[k], 0) / sz.length).toFixed(1);
  rows.push({ id, product: product.slice(0, 26), steps: steps.length, clicks: subs.length, 'per step': (subs.length / steps.length).toFixed(1), 'most in a step': Math.max(...steps.map(s => s.subs.length)),
    'pieces avg': avg('pieces'), max: max('pieces'), 'places avg': avg('places'), 'max ': max('places'), 'boards max': max('boards') });
  steps.forEach((s, i) => {
    // the parts lists of the sub-steps add up to the step's own (the parts from this box; tools and spares may be extra)
    const got = {}; s.subs.forEach(u => (u.need || []).forEach(([p, n]) => (got[p] = (got[p] || 0) + n)));
    for (const [p, n] of s.need) if (got[p] !== n) off.push(`${id} step ${i + 1}: ${p} ${got[p] || 0} instead of ${n}`);
    if (s.lost) defects.push(`${id} step ${i + 1}: the sub-steps do not hold every piece of the step exactly once`);
    s.subs.forEach((u, k) => {
      const w = size(u);
      big.push({ w, line: `${id} step ${i + 1}.${k + 1}: ${w.boards} boards, ${w.pieces} pieces, ${w.kinds} kinds, ${w.places} places: ${u.title || `(${s.title})`}` });
      if (!u.title && w.boards + w.pieces) defects.push(`${id} step ${i + 1}.${k + 1}: no title (${s.title})`);
      if (!u.title) silent.push(`${id} ${i + 1} ${s.title}`);
      if (k && u.title && u.title === s.subs[k - 1].title) defects.push(`${id} step ${i + 1}.${k + 1}: same title as the one before: ${u.title}`);
      else if (u.title && s.subs.findIndex(x => x.title === u.title) < k) defects.push(`${id} step ${i + 1}.${k + 1}: title used earlier in the step: ${u.title}`);
      if (/undefined|null|NaN|\[object/.test(u.title || '')) defects.push(`${id} step ${i + 1}.${k + 1}: broken title: ${u.title}`);
      if (u.title?.length > 70) defects.push(`${id} step ${i + 1}.${k + 1}: long title (${u.title.length}): ${u.title}`);
    });
    if (titles) { console.log(`\n${id} ${i + 1}. ${s.title}\n   ${s.text}`); s.subs.forEach((u, k) => console.log(`   ${k + 1}) ${u.title}   [${(u.need || []).map(([p, n]) => `${n}x${p}`).join(' ')}]`)); }
  });
}
if (!titles) {
  console.table(rows);
  const sum = k => rows.reduce((a, r) => a + +r[k], 0);
  console.log(`${sum('steps')} steps, ${sum('clicks')} clicks, ${(sum('clicks') / sum('steps')).toFixed(2)} per step`);
  console.log('\nLargest sub-steps'); big.sort((a, b) => b.w.places * 3 + b.w.pieces + b.w.boards * 4 - (a.w.places * 3 + a.w.pieces + a.w.boards * 4)).slice(0, 25).forEach(b => console.log('  ' + b.line));
}
console.log(`\n${off.length} parts whose count over the sub-steps is not the step's`); off.forEach(d => console.log('  ' + d));
console.log(`\n${defects.length} title defects`); defects.forEach(d => console.log('  ' + d));
console.log(`${silent.length} steps without a title: nothing is put in, moved or turned (${silent.slice(0, 5).join('; ')} …)`);
