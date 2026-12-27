// What the 3D view makes of every stored guide, measured in the viewer itself.
// The automatic check (web/src/check.js) tests the guide data. The viewer adds geometry of its own on top: where loose
// boards lie, where working positions are set down, where screw heads sit on fittings. Nothing tested that, and the
// errors seen on 21 Dec 2026 were there (two cabinet sides lying inside each other, castor screws on top of the wheels).
// Use it after every change to Viewer.js or guide.js, so a fix is measured on all guides, not on the one that showed it.
//   node scripts/audit-3d.mjs                     problems in every guide
//   node scripts/audit-3d.mjs --save before       also keep where every piece is, in every pose (and where it
//                                                 starts its straight way in, <x,y,z, the curve's control point
//                                                 on the trip there, ~x,y,z, and a raised arc, ^mm)
//   node scripts/audit-3d.mjs --compare before    list the pieces that moved since that snapshot (what a change did)
//   node scripts/audit-3d.mjs <id> …              only these guides ("example" = the example bookcase)
// Needs `npm run dev` (the viewer runs in web/render.html). Snapshots: server/data/audit3d/<name>/<id>.txt.
// Problems it reports:
//   clash  two boards pass through each other while one lies on the floor or in a working position
//          (boards that are both in their final place are the check's job; boards turned together as one group too)
//   path   in the build screen's sub-steps, a board that comes in passes through one that is already there. Measured on the
//          way the viewer really draws it (applyState), with the boards of the earlier sub-steps in place. A little of it
//          is meant (a tenon, a groove): only more than 6 mm deep, and more than where the board ends up, counts. Flat
//          boards only: a shaped part (a chair leg, a frame) does not fill its box
//   end    the last sub-step of a step does not leave every piece where the whole step does
//   view   the camera of a step or sub-step does not show what is worked on: a board it moves is off the picture,
//          or none of the fittings in a close-up is on it (an empty 3D view)
//   hidden the close-up points at its fittings, but something in front covers them. Measured on the picture: less than
//          4% of the dots they would fill with nothing else in the scene are there
// Snapshots also list the hinge leaves that turn on their own (leaf:<piece>), so --compare shows where that rule applies.
import 'dotenv/config';
import { chromium } from 'playwright-core';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBrowser } from '../server/render.js';
import { listGuideRows, getProcessedGuide } from '../server/guide-store.js';
import { normalizeGuide } from '../web/src/guide.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = k => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : null; };
const save = opt('--save'), compare = opt('--compare'), only = args;
const base = `https://localhost:${process.env.WEB_PORT || 5173}`;
const snapDir = name => path.join(root, 'server', 'data', 'audit3d', name);

const guides = [];
if (!only.length || only.includes('example')) guides.push(['example', JSON.parse(await readFile(path.join(root, 'web/public/examples/bookcase.json'), 'utf8'))]);
for (const row of await listGuideRows()) {
  if (only.length && !only.includes(row.id)) continue;
  try { const g = await getProcessedGuide(row.id); if (g?.panels?.length) guides.push([row.id, g]); } catch (e) { console.log(row.id, 'could not be read:', e.message); }
}
const exe = findBrowser();
if (!exe) { console.log('No Chrome found. Set RENDER_BROWSER or run: npx playwright-core install chromium'); process.exit(1); }
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-certificate-errors'] });
const ctx = await browser.newContext({ viewport: { width: 640, height: 480 }, ignoreHTTPSErrors: true, reducedMotion: 'reduce' });
if (save) await mkdir(snapDir(save), { recursive: true });

let problems = 0, moved = 0; const total = guides.length;
const check = async ([id, raw]) => {
  let g; try { g = normalizeGuide(structuredClone(raw)); } catch (e) { console.log(id, 'does not normalize:', e.message); return; }
  const page = await ctx.newPage();
  await page.goto(`${base}/render.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.renderReady, null, { timeout: 60000 });
  const r = await page.evaluate(async g => {
    const { Viewer } = await import('/src/viewer/Viewer.js');
    const c = document.createElement('canvas'), l = document.createElement('div'); document.body.append(c, l);
    const v = new Viewer(c, l, { colors: { wood: '#D6B98E', accent: '#FFB300', edge: '#2A2520' }, reducedMotion: true });
    v.load(g);
    const r3 = p => [p.x, p.y, p.z].map(Math.round).join(',');
    const boards = v.objs.filter(o => o.size && o.kfs && !o.context);
    // the box a board fills in a keyframe (axis-aligned around its turned corners)
    const boxOf = (o, k) => {
      const V = k.P.constructor, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      for (let c = 0; c < 8; c++) {
        const p = new V((c & 1 ? 0.5 : -0.5) * o.size[0], (c & 2 ? 0.5 : -0.5) * o.size[1], (c & 4 ? 0.5 : -0.5) * o.size[2]).applyQuaternion(k.Q).add(k.P);
        ['x', 'y', 'z'].forEach((a, n) => { lo[n] = Math.min(lo[n], p[a]); hi[n] = Math.max(hi[n], p[a]); });
      }
      return { lo, hi };
    };
    const clash = {};
    for (let s = 0; s <= v.N; s++) {
      const at = boards.map(o => {
        let i = -1; o.kfs.forEach((f, j) => { if (f.s <= s) i = j; });
        if (i < 0) return null;
        const k = o.kfs[i], last = i === o.kfs.length - 1;
        return { o, b: boxOf(o, k), gk: k.gk, still: last || (!k.gk && i > 0), where: i === 0 && o.kfs.length > 1 ? 'on the floor' : k.gk ? `in ${k.gk}` : 'in place' };
      });
      for (let a = 0; a < at.length; a++) for (let b = a + 1; b < at.length; b++) {
        const A = at[a], B = at[b];
        if (!A || !B || (A.still && B.still) || (A.gk && A.gk === B.gk)) continue;
        const d = [0, 1, 2].map(n => Math.min(A.b.hi[n], B.b.hi[n]) - Math.max(A.b.lo[n], B.b.lo[n]));
        if (Math.min(...d) <= 3) continue;
        const k = `${A.o.key} (${A.where}) and ${B.o.key} (${B.where})`;
        (clash[k] ||= []).push(s);
      }
    }
    // the same in sub-steps, boards going on one at a time, on the way as well as where they end
    const w = new Viewer(document.createElement('canvas'), document.createElement('div'), { colors: { wood: '#D6B98E', accent: '#FFB300', edge: '#2A2520' }, split: true });
    w.paused = true; w.load(g);
    const path = [], V3 = w.root.position.constructor, M4 = w.root.matrix.constructor, one = new V3(1, 1, 1);
    const obb = o => { const m = new M4().compose(o.group.position, o.group.quaternion, one), e = m.elements;
      return { c: [e[12], e[13], e[14]], u: [[e[0], e[1], e[2]], [e[4], e[5], e[6]], [e[8], e[9], e[10]]], h: o.size.map(x => x / 2) }; };
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    // how deep two turned boxes are in each other (separating axes), 0 = clear
    const depth = (A, B) => {
      const t = B.c.map((x, i) => x - A.c[i]), axes = [...A.u, ...B.u];
      for (const a of A.u) for (const b of B.u) { const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = Math.hypot(...c); if (l > 1e-3) axes.push(c.map(x => x / l)); }
      let best = Infinity;
      for (const x of axes) { const d = A.h.reduce((s, h, i) => s + h * Math.abs(dot(A.u[i], x)), 0) + B.h.reduce((s, h, i) => s + h * Math.abs(dot(B.u[i], x)), 0) - Math.abs(dot(t, x)); if (d <= 0) return 0; best = Math.min(best, d); }
      return best;
    };
    const pose = x => x.objs.filter(o => o.group.visible).map(o => [o.key, ...o.group.position.toArray().map(Math.round), ...o.group.quaternion.toArray().map(n => Math.round(Math.abs(n) * 1000)), Math.round(o.inner.rotation.x * 100)].join()).join('\n');
    // how each step ends when it is shown as a whole
    const whole = []; w.split = false; w.planSteps();
    for (let s = 1; s <= w.N; s++) { w.applyState(s, Infinity, 0); whole[s] = pose(w); }
    w.split = true; w.planSteps();
    for (let s = 1; s <= w.N; s++) {
      const subs = w.plan[s].subs;
      w.applyState(s, Infinity, subs.length - 1);
      if (pose(w) !== whole[s]) path.push(`end    step ${s} ends differently in sub-steps`);
      subs.forEach((u, j) => {
        const plain = o => !o.context && !g.parts[o.part].shape; // a shaped part does not fill its box
        const mine = u.moving.filter(plain);
        if (!mine.length) return;
        const still = w.objs.filter(o => o.size && plain(o) && !u.moving.includes(o));
        w.applyState(s, Infinity, j);
        const there = still.filter(o => o.group.visible && o.kfs.some((k, i) => i > 0 && (k.s < s || (k.s === s && (o.sub[s] ?? 0) < j)))).map(o => ({ o, b: obb(o) }));
        const end = new Map(mine.map(o => { const b = obb(o); return [o, there.map(x => depth(b, x.b))]; }));
        const worst = new Map();
        for (let t = 0; t <= 60; t++) {
          w.applyState(s, (t / 60) * (u.span + 1.3), j);
          for (const o of mine) { const b = obb(o); there.forEach((x, i) => { const d = depth(b, x.b); if (d > 6 && d > end.get(o)[i] + 3) { const k = `${o.key} through ${x.o.key}`; worst.set(k, Math.max(worst.get(k) || 0, d)); } }); }
        }
        worst.forEach((d, k) => path.push(`path   step ${s}.${j + 1}: ${k} (${Math.round(d)} mm) on its way in: ${u.title}`));
      });
    }
    // what the camera shows at the end of every sub-step, as on the build screen
    // (the viewer loaded with sub-steps: its boards go on in the build screen's order)
    v.R.dispose(); document.body.append(w.canvas); w.canvas.style.cssText = 'width:640px;height:480px;display:block'; w.RM = true; w.resize();
    const view = [], dots = [], W = 320, H = 240, gl = w.R.getContext();
    w.R.setPixelRatio(1); w.R.setSize(W, H, false);
    w.S.traverse(x => { x.castShadow = false; }); // a fitting's shadow is not the fitting
    const shot = () => { w.R.render(w.S, w.cam); const p = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, p); return p; };
    for (let s = 1; s <= w.N; s++) w.plan[s].subs.forEach((pl, j) => {
      w.setStep(s, true, j); w.applyState(s, Infinity, j); w.root.updateMatrixWorld(true); w.ctrl.update(); w.cam.updateMatrixWorld(true);
      const focus = [...pl.moving, ...pl.added, ...pl.turning]; if (!focus.length) return;
      const off = focus.filter(o => { const q = w.boxOf([o]).getCenter(new o.group.position.constructor()).project(w.cam); return !(Math.abs(q.x) < 1 && Math.abs(q.y) < 1 && q.z < 1); });
      if (pl.cam.detail ? off.length === focus.length : off.length) view.push(`view   step ${s}${pl.title ? ` (${j + 1} of ${w.plan[s].subs.length})` : ''}: ${off.length} of ${focus.length} pieces it works on are outside the picture`);
      else if (pl.cam.detail) {
        // the dots that change when the fittings are taken away
        const own = () => {
          const a = shot(); focus.forEach(o => { o.inner.visible = false; });
          const b = shot(); focus.forEach(o => { o.inner.visible = true; });
          let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) + Math.abs(a[i + 3] - b[i + 3]) > 12) n++;
          return n;
        };
        const n = own(), rest = w.objs.filter(o => !focus.includes(o)), wall = w.wall?.visible;
        rest.forEach(o => { o.inner.visible = false; }); if (wall) w.wall.visible = false;
        const free = own();
        rest.forEach(o => { o.inner.visible = true; }); if (wall) w.wall.visible = true;
        dots.push(`${s}.${j + 1} ${n} ${free}`);
        if (n < free * 0.04) view.push(`hidden step ${s}${pl.title ? ` (${j + 1} of ${w.plan[s].subs.length})` : ''}: nothing to be seen of the ${focus.length} fitting${focus.length > 1 ? 's' : ''} it works on: ${pl.title || ''}`);
      }
    });
    // where every piece is: boards in each keyframe, hardware on its board
    const snap = v.objs.map(o => `${o.key} ${o.kfs.map(k => `${k.s}:${r3(k.P)}${k.slide ? `<${r3(k.slide)}` : ''}${k.via ? `~${r3(k.via)}` : ''}${k.lift ? `^${Math.round(k.lift)}` : ''}`).join(' ')}${o.on ? ` on ${o.on}` : ''}`)
      // hinge leaves that turn on their own (Viewer.planLeaves): with which board, from which step, open flat before
      .concat((v.leaves || []).map(L => `leaf:${L.h.key} with ${L.other} from ${L.A}${L.flat ? ' open before' : ''}`)).sort();
    v.dispose?.(); c.remove(); l.remove();
    w.canvas.remove(); w.R.dispose();
    return { path, view, dots, clash: Object.entries(clash).map(([k, s]) => `clash  ${k} pass through each other in step${s.length > 1 ? 's' : ''} ${s[0]}${s.length > 1 ? `-${s.at(-1)}` : ''}`), snap };
  }, g).catch(e => ({ error: e.message.split('\n')[0] }));
  await page.close();
  if (r.error) { console.log(`${id}: viewer error: ${r.error}`); problems++; return; }
  const lines = [...r.clash, ...r.path, ...r.view];
  if (compare) {
    const file = path.join(snapDir(compare), `${id}.txt`);
    if (!existsSync(file)) lines.push('new    (not in the snapshot)');
    else {
      const was = new Map((await readFile(file, 'utf8')).split('\n').filter(Boolean).map(l => [l.split(' ')[0], l]));
      const now = r.snap.filter(l => was.get(l.split(' ')[0]) !== l);
      moved += now.length;
      if (now.length) lines.push(`moved  ${now.length} piece${now.length > 1 ? 's' : ''}: ${now.slice(0, 12).map(l => l.split(' ')[0]).join(', ')}${now.length > 12 ? ', …' : ''}`);
    }
  }
  if (save) await writeFile(path.join(snapDir(save), `${id}.txt`), r.snap.join('\n') + '\n');
  if (save) await writeFile(path.join(snapDir(save), `${id}.dots`), r.dots.join('\n') + '\n');
  problems += r.clash.length + r.path.length + r.view.length;
  console.log([`${id} ${(raw.product || '').slice(0, 40)}${lines.length ? '' : ': ok'}`, ...lines.map(l => `  ${l}`)].join('\n'));
};
// four guides at a time, the big ones first
const queue = guides.sort((a, b) => b[1].steps.length * b[1].panels.length - a[1].steps.length * a[1].panels.length);
await Promise.all([0, 1, 2, 3].map(async () => { while (queue.length) await check(queue.shift()); }));
await browser.close();
console.log(`\n${total} guides, ${problems} problem${problems === 1 ? '' : 's'}${compare ? `, ${moved} piece${moved === 1 ? '' : 's'} moved since "${compare}"` : ''}`);
process.exit(problems ? 1 : 0);
