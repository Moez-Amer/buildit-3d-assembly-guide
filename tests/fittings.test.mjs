import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { HW_KINDS, familyAxes, normalizeGuide, shapeAxes } from '../web/src/guide.js';
import { FAMILIES, FAMILY_KINDS, STYLES, familyLines, formMatches, pieceFit, styleOf } from '../web/src/fittings.js';
import { shapeQuat } from '../web/src/viewer/parts3d.js';
import { ANALYZE_PROMPT } from '../server/prompt.js';
import { checkGuide } from '../web/src/check.js';
import { checkCode, dataFile, expectedSize, familyEntry, fittingBrief, lengthAxis, missingFittings, nameKey, placementWords,
  replyBlocks, sandboxed, screwSpots, useFamily } from '../server/fittings-tools.js';

const round = v => v.map(x => Math.round(x * 1000) / 1000 + 0);

test('the forms of each fitting model come from its catalogue entry; the first value is the default', () => {
  assert.deepEqual(STYLES.hinge, { mount: ['slide-on', 'clip-on'], flange: ['plate', 'round'] });
  assert.deepEqual(STYLES.hinge_plate, { mount: ['slide-on', 'clip-on'], plate: ['cross', 'straight'] });
  assert.deepEqual(styleOf('hinge_plate', { plate: 'straight', extra: 'x' }), { mount: 'slide-on', plate: 'straight' });
  for (const kind of FAMILY_KINDS) assert.ok(HW_KINDS.includes(kind), kind);
  assert.equal(HW_KINDS.at(-1), 'other');
  assert.ok(formMatches('', { mount: 'clip-on' }));
  assert.ok(formMatches('mount=clip-on', { mount: 'clip-on', flange: 'round' }));
  assert.ok(!formMatches('mount=clip-on', { mount: 'slide-on' }));
  assert.ok(formMatches('mount=clip-on&flange=round', { mount: 'clip-on', flange: 'round' }));
  assert.ok(!formMatches('mount=clip-on&flange=round', { mount: 'clip-on', flange: 'plate' }));
});

test('a model piece follows the part size by its role', () => {
  const runner = { l0: 300, along: 'z' };
  assert.deepEqual(pieceFit('mid', runner, { len: 450 }), { scale: [1, 1, 1.5], shift: [0, 0, 0] });
  assert.deepEqual(pieceFit('end_a', runner, { len: 450 }), { scale: [1, 1, 1], shift: [0, 0, -75] });
  assert.deepEqual(pieceFit('end_b', runner, { len: 250 }), { scale: [1, 1, 1], shift: [0, 0, -25] });
  assert.deepEqual(pieceFit('body', runner, { len: 450 }), { scale: [1, 1, 1], shift: [0, 0, 0] });
  assert.deepEqual(pieceFit('mid', runner, {}), { scale: [1, 1, 1], shift: [0, 0, 0] }); // no length given: as drawn
  // a middle drawn 276 mm long between two 12 mm ends grows by the 150 mm the ends move apart, so it meets them
  const ends = { l0: 300, m0: 276, along: 'z' };
  assert.deepEqual(pieceFit('mid', ends, { len: 450 }).scale, [1, 1, 426 / 276]);
  assert.deepEqual(pieceFit('mid', ends, { len: 200 }).scale, [1, 1, 176 / 276]);
  const screw = { d0: 3.8, l0: 16 };
  assert.deepEqual(pieceFit('shaft', screw, { len: 32, d: 7.6 }).scale, [2, 2, 2]);
  assert.deepEqual(pieceFit('head', screw, { len: 32, d: 7.6 }).scale, [2, 2, 2]);
});

test('a fitting model lies like a traced shape: +x out of the surface, +z along the shape\'s z', () => {
  for (const dir of ['+x', '-x', '+y', '-y', '+z', '-z']) for (const roll of [0, 90, 200]) {
    const [X, Y, Z] = shapeAxes(dir, roll), F = familyAxes(dir, roll);
    assert.deepEqual(F, [Y, X.map(v => -v), Z]);
    const q = shapeQuat(dir, roll); // the viewer's turn for shapes and fitting models
    for (let i = 0; i < 3; i++) assert.deepEqual(round(new THREE.Vector3(...[0, 1, 2].map(k => +(k === i))).applyQuaternion(q).toArray()), round(F[i]), `${dir} ${roll} axis ${i}`);
  }
});

test('the scan prompt lists every fitting model with its forms and placing rule', () => {
  const lines = familyLines();
  for (const [kind, f] of Object.entries(FAMILIES)) {
    assert.ok(lines.includes(`kind "${kind}"`), kind);
    for (const vals of Object.values(f.forms || {})) for (const v of Object.keys(vals)) assert.ok(lines.includes(`"${v}"`), v);
  }
  assert.ok(ANALYZE_PROMPT.includes(lines));
  assert.match(ANALYZE_PROMPT, /If none matches, never use the nearest one/);
});

test('a fitting model keeps its style and size and loses a traced shape', () => {
  const g = normalizeGuide({
    parts: { A: { name: 'Door', qty: 1, kind: 'panel', size_mm: [300, 600, 16] },
      H: { name: 'Hinge', qty: 1, kind: 'hinge', len_mm: 40, shape: [{ type: 'box', at: [0, 5, 0], size: [40, 10, 10] }] } },
    panels: [{ key: 'A', part: 'A', pos: [150, 300, 300], step: 1 }], hardware: [], steps: [{ title: 'x', text: '' }],
  });
  assert.equal(g.parts.H.shape, undefined);
  assert.equal(g.parts.H.len_mm, 40);
  assert.deepEqual(g.parts.H.style, { mount: 'slide-on', flange: 'plate' });
});

// a small cabinet: a side panel with a traced runner and its screws, a bracket stand-in, a block, a tool, a hinge model
const cabinet = () => normalizeGuide({
  product: 'Test cabinet',
  parts: {
    S: { name: 'Side panel', qty: 1, kind: 'panel', size_mm: [16, 400, 300] },
    R: { name: 'Drawer runner, left 300 mm', qty: 1, kind: 'other', shape: [{ type: 'box', at: [0, 6, 0], size: [17, 12, 300], mat: 'metal' }] },
    s: { name: 'Screw', qty: 2, kind: 'screw' },
    B: { name: 'Shelf bracket with hook', qty: 1, kind: 'bracket' },
    W: { name: 'Wall bracket', qty: 1, kind: 'bracket' },
    X: { name: 'Catch', qty: 1, kind: 'other' },
    K: { name: 'Allen key', qty: 1, kind: 'other' },
    H: { name: 'Hinge', qty: 1, kind: 'hinge' },
    F: { name: 'Rail', qty: 1, kind: 'panel', fitting: true, shape: [{ type: 'box', at: [0, 0, 0], size: [10, 10, 200], mat: 'metal' }] },
    U: { name: 'Unused clip', qty: 2, kind: 'other', shape: [{ type: 'box', at: [0, 2, 0], size: [10, 4, 10] }] },
  },
  panels: [{ key: 'S1', part: 'S', pos: [8, 200, 150], step: 1 }, { key: 'F1', part: 'F', pos: [100, 100, 150], step: 2 }],
  hardware: [
    { part: 'R', panel: 'S1', at: [8, 0, 0], dir: '+x', step: 1 },
    { part: 's', panel: 'S1', at: [8, 0, -120], dir: '+x', step: 1 }, { part: 's', panel: 'S1', at: [8, 0, 120], dir: '+x', step: 1 },
    { part: 'B', panel: 'S1', at: [8, 150, 0], dir: '+x', step: 2 }, { part: 'W', panel: 'S1', at: [8, 180, 0], dir: '+x', step: 2 },
    { part: 'X', panel: 'S1', at: [8, -150, 0], dir: '+x', step: 2 }, { part: 'H', panel: 'S1', at: [8, -100, 100], dir: '+x', step: 2 },
  ],
  steps: [{ title: 'Fit the runner', text: '', need: [['R', 1], ['s', 2]], page: 4 }, { title: 'Fit the rest', text: '', page: 5 }],
});

test('the missing list finds traced fittings, stand-ins and plain blocks, and nothing else', () => {
  const found = Object.fromEntries(missingFittings(cabinet()).map(f => [f.id, f]));
  assert.deepEqual(Object.keys(found).sort(), ['B', 'F', 'R', 'X']);
  assert.equal(found.R.how, 'traced shape');
  assert.equal(found.B.how, 'stand-in angle');
  assert.equal(found.X.how, 'plain block');
  assert.equal(found.F.how, 'placed part');
  assert.deepEqual(found.R.steps, [1]);
  assert.deepEqual(found.R.pages, [4]);
  assert.equal(nameKey('Drawer runner, left 300 mm'), 'drawer runner');
  assert.equal(nameKey('Right drawer runner (450)'), 'drawer runner');
});

test('a traced fitting is described in the model\'s own frame', () => {
  const g = cabinet();
  assert.deepEqual(expectedSize(g.parts.R), [12, 17, 300]); // out of the board, then across, then along its length
  assert.equal(lengthAxis(expectedSize(g.parts.R)), 'z');
  assert.equal(lengthAxis([12, 40, 60]), null);
  assert.deepEqual(screwSpots(g, 'R'), [[0, -120], [0, 120]]);
  assert.deepEqual(placementWords(g, g.hardware.find(h => h.part === 'R')), { board: 'Side panel (S1)', face: 'right-hand face', x: 'right', y: 'up', z: 'towards the front' });
  const { text, spec } = fittingBrief('{{KIND}} {{ID}} {{NAME}} {{SIZES}} {{SCREWS}} {{AXES}} {{FORMS}} {{UNKNOWN}}',
    { kind: 'drawer_runner', id: 'R', part: g.parts.R, guide: g, pictures: [], helpers: '', forms: { ends: ['round', 'square'] } });
  assert.match(text, /^drawer_runner R Drawer runner, left 300 mm /);
  assert.match(text, /along='z'/);
  assert.match(text, /\(0, -120\), \(0, 120\)/);
  assert.match(text, /\+z points towards the front/);
  assert.match(text, /choice "ends" with the values "round", "square"/);
  assert.match(text, /\{\{UNKNOWN\}\}$/);
  assert.deepEqual(spec, { kind: 'drawer_runner', size: [12, 17, 300], along: 'z', screws: [[0, -120], [0, 120]], forms: { ends: ['round', 'square'] } });
});

test('model-written code is checked before it runs', () => {
  const ok = `import bmesh, math\nfrom mathutils import Vector\nclass P:\n    def __init__(self):\n        self.v = []\ndef build():\n    return kind('x', {'body': [box('b', (1, 1, 1), (0, 0, 0), 'zinc')]})\n`;
  assert.deepEqual(checkCode(ok), []);
  const bad = c => checkCode(`def build():\n    pass\n${c}\n`);
  assert.ok(bad('import os').some(p => /imports/.test(p)));
  assert.ok(bad('from pathlib import Path').some(p => /imports/.test(p)));
  assert.ok(bad("x = open('/etc/passwd')").length);
  assert.ok(bad("__import__('os')").length);
  assert.ok(bad("getattr(bpy, 'ops')").length);
  assert.ok(bad('bpy.ops.wm.save_as_mainfile()').length);
  assert.ok(bad("bpy.data.libraries.load('a.blend')").length);
  assert.ok(bad('().__class__.__bases__').length);
  assert.ok(checkCode('x = 1').some(p => /build\(\)/.test(p)));
});

test('a reply gives its code and its description; a description is cleaned before it goes in the catalogue', () => {
  const { code, entry } = replyBlocks('Here:\n```python\ndef build():\n    pass\n```\n```json\n{"label": "drawer runner", "looks": "a long rail", "place": "at = its middle", "forms": {"ends": {"square": "square ends", "round": "round ends"}, "Bad Choice": {"a": 1}}, "sizes": {"len": "its length", "weight": "x"}}\n```');
  assert.equal(code, 'def build():\n    pass\n');
  const e = familyEntry(entry, { source: 'Vaasa, part H', forms: { ends: ['round', 'square'] } });
  assert.deepEqual(Object.keys(e.forms), ['ends']);
  assert.deepEqual(Object.keys(e.forms.ends), ['round', 'square']); // the drawn form stays first
  assert.deepEqual(e.sizes, { len: 'its length' });
  assert.equal(e.noun, 'drawer runner');
  assert.throws(() => familyEntry({ label: 'x' }), /needs/);
});

test('the catalogue file is written as plain data and reads back the same', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'fit-')), file = path.join(dir, 'data.mjs');
  const fams = { ...FAMILIES, drawer_runner: familyEntry({ label: 'drawer runner', looks: 'a rail', place: 'at = middle' }, {}) };
  writeFileSync(file, dataFile(fams));
  assert.deepEqual((await import(pathToFileURL(file).href)).default, fams);
});

test('a guide part is drawn from a model: kind, form and size change, its place stays', () => {
  const g = cabinet(), before = JSON.stringify(g);
  const out = useFamily(g, 'R', 'hinge_plate', { style: { plate: 'straight' }, len: 450 });
  assert.equal(JSON.stringify(g), before); // the original is untouched
  assert.equal(out.parts.R.kind, 'hinge_plate');
  assert.equal(out.parts.R.shape, undefined);
  assert.deepEqual(out.parts.R.style, { mount: 'slide-on', plate: 'straight' });
  assert.equal(out.parts.R.len_mm, 450);
  assert.deepEqual(out.hardware, g.hardware);
  assert.throws(() => useFamily(g, 'F', 'hinge'), /placed part/);
  assert.throws(() => useFamily(g, 'R', 'nothing'), /no fitting model/);
  assert.throws(() => useFamily(g, 'Q', 'hinge'), /no part/);
});

test('the check counts the screws along a long fitting model as holding it, by its drawn size and length', () => {
  const noPartner = x => checkGuide(normalizeGuide(structuredClone(x))).filter(i => i.code === 'hw-no-partner').length;
  const fam = FAMILIES.hinge_plate, saved = fam.size;
  // the runner's screws are 120 mm from its middle: outside the 40 mm a fitting without a known size reaches
  const g = useFamily(cabinet(), 'R', 'hinge_plate', {});
  try {
    delete fam.size;
    assert.ok(noPartner(g) > 0); // one line for both screws
    fam.size = [7.6, 17, 300];
    assert.equal(noPartner(g), 0);
    assert.ok(noPartner(useFamily(cabinet(), 'R', 'hinge_plate', { len: 200 })) > 0); // stretched shorter: they miss it
  } finally { if (saved) fam.size = saved; else delete fam.size; }
  assert.deepEqual(familyEntry({ label: 'r', looks: 'a rail', place: 'middle' }, { size: [7.62, 17, 310] }).size, [7.6, 17, 310]);
  assert.equal(familyEntry({ label: 'r', looks: 'a rail', place: 'middle' }, { size: [1, 'x', 3] }).size, undefined);
});

test('the hardware models have every fitting model, each with a piece for every form and none for others', () => {
  const glb = readFileSync(new URL('../web/public/models/hardware.glb', import.meta.url));
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
  for (const kind of FAMILY_KINDS) {
    assert.ok(json.nodes.some(n => n.name === kind), kind);
    const pieces = json.nodes.filter(n => n.name.startsWith(`${kind}.`) && n.extras?.style).flatMap(n => n.extras.style.split('&'));
    for (const p of pieces) { const [c, v] = p.split('='); assert.ok(STYLES[kind]?.[c]?.includes(v), `${kind} has a piece for ${p}, which the catalogue does not list`); }
  }
});

test('model-written code runs without network and cannot write or read outside its folder', { skip: spawnSync('which', ['blender']).status !== 0 && 'no Blender' }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sbx-')), outside = path.join(process.env.HOME, `.buildit-sandbox-test-${process.pid}`);
  writeFileSync(path.join(dir, 't.py'), `import socket, os
r = []
try: open(${JSON.stringify(outside)}, 'w').write('x'); r.append('wrote')
except Exception: r.append('no write')
try: socket.create_connection(('example.com', 80), timeout=3); r.append('net')
except Exception: r.append('no net')
try: open(${JSON.stringify(path.join(process.env.HOME, '.zshrc'))}).read(); r.append('read home')
except Exception: r.append('no read')
open(os.path.join(${JSON.stringify(dir)}, 'r.txt'), 'w').write(' '.join(r))
`);
  const blender = spawnSync('which', ['blender'], { encoding: 'utf8' }).stdout.trim();
  const [c, a] = sandboxed(blender, ['-b', '--factory-startup', '--python', path.join(dir, 't.py')], { readDirs: [], writeDirs: [dir] });
  spawnSync(c, a, { timeout: 120000 });
  assert.equal(readFileSync(path.join(dir, 'r.txt'), 'utf8'), 'no write no net no read');
  assert.ok(!existsSync(outside));
});
