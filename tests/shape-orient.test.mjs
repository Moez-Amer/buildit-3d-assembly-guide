import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { normalizeGuide, shapeToBoard } from '../web/src/guide.js';
import { checkGuide } from '../web/src/check.js';
import { autoFix } from '../web/src/autofix.js';
import { makeHardware, shapeQuat } from '../web/src/viewer/parts3d.js';

const DIRS = ['+x', '-x', '+y', '-y', '+z', '-z'];
const round = v => v.map(x => Math.round(x * 1000) / 1000 + 0);

test('a hardware shape keeps the board axes it can, on every face', () => {
  const ax = (dir, v) => round(shapeToBoard(dir)(v));
  // y always points out of the surface
  for (const dir of DIRS) {
    const out = [0, 0, 0]; out['xyz'.indexOf(dir[1])] = dir[0] === '+' ? 1 : -1;
    assert.deepEqual(ax(dir, [0, 1, 0]), out, dir);
  }
  // front and back: x runs across the board; top: x and z as they are; sides and underneath: z runs front to back
  assert.deepEqual(ax('+z', [1, 0, 0]), [1, 0, 0]);
  assert.deepEqual(ax('-z', [1, 0, 0]), [1, 0, 0]);
  assert.deepEqual(ax('+z', [0, 0, 1]), [0, -1, 0]);
  assert.deepEqual(ax('-z', [0, 0, 1]), [0, 1, 0]);
  assert.deepEqual(ax('+y', [1, 0, 0]), [1, 0, 0]);
  for (const dir of ['+x', '-x', '+y', '-y']) assert.deepEqual(ax(dir, [0, 0, 1]), [0, 0, 1], dir);
  assert.deepEqual(ax('+x', [1, 0, 0]), [0, -1, 0]);
  assert.deepEqual(ax('-x', [1, 0, 0]), [0, 1, 0]);
  assert.deepEqual(ax('-y', [1, 0, 0]), [-1, 0, 0]);
  // roll turns it about dir, counter-clockwise seen from outside: on a top face x goes to -z (away from the viewer)
  assert.deepEqual(round(shapeToBoard('+y', 90)([1, 0, 0])), [0, 0, -1]);
  assert.deepEqual(round(shapeToBoard('+z', 90)([1, 0, 0])), [0, 1, 0]);
});

test('the viewer draws a hardware shape where the shared rule puts it', () => {
  // the real materials paint wood grain on a canvas, which node lacks; any material will do for positions
  const M = new Proxy({}, { get: (t, k) => (t[k] ||= new THREE.MeshBasicMaterial()) });
  // a lopsided shape, so any wrong turn or mirror shows: a block off to +x, a smaller one off to +z
  const part = { kind: 'other', shape: [{ type: 'box', at: [60, 5, 0], size: [10, 10, 10], rot: [0, 0, 0], r: 0 }, { type: 'box', at: [0, 5, 30], size: [6, 10, 6], rot: [0, 0, 0], r: 0 }] };
  for (const dir of DIRS) for (const roll of [0, 90, 180, 270]) {
    const g = makeHardware('other', M, {}, part).group;
    g.quaternion.copy(shapeQuat(dir, roll)); g.updateMatrixWorld(true);
    const meshes = []; g.traverse(o => o.isMesh && meshes.push(o));
    const centres = meshes.map(o => new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()).toArray());
    const want = part.shape.map(q => round(shapeToBoard(dir, roll)(q.at)));
    for (const w of want) assert.ok(centres.some(c => c.every((v, i) => Math.abs(v - w[i]) < 0.5)), `${dir} roll ${roll}: nothing drawn at ${w}`);
  }
});

// a cabinet with a door: a bar handle on its front held by two screws from the inside, a hinge on its back held by two
// screws, a runner on the inside of the right side held by two screws
const cabinet = ({ handleRoll = 0, hingeRoll = 0 } = {}) => normalizeGuide({
  parts: {
    SIDE: { name: 'Side', qty: 2, kind: 'panel', size_mm: [16, 600, 400] },
    BASE: { name: 'Base', qty: 1, kind: 'panel', size_mm: [468, 16, 400] },
    DOOR: { name: 'Door', qty: 1, kind: 'panel', size_mm: [496, 600, 16] },
    H: { name: 'Bar handle', qty: 1, kind: 'knob', shape: [{ type: 'box', at: [0, 20, 0], size: [128, 8, 12] }, { type: 'cyl', from: [-48, 0, 0], to: [-48, 20, 0], d: 8 }, { type: 'cyl', from: [48, 0, 0], to: [48, 20, 0], d: 8 }] },
    G: { name: 'Hinge', qty: 1, kind: 'other', shape: [{ type: 'box', at: [0, 6, 0], size: [36, 12, 64] }] },
    N: { name: 'Runner', qty: 1, kind: 'other', shape: [{ type: 'box', at: [0, 6, -150], size: [20, 12, 300] }] },
    S: { name: 'Handle screw', qty: 2, kind: 'screw', len_mm: 25 },
    C: { name: 'Hinge screw', qty: 2, kind: 'screw', len_mm: 13 },
    R: { name: 'Runner screw', qty: 2, kind: 'screw', len_mm: 13 },
  },
  panels: [
    { key: 'L', part: 'SIDE', pos: [-242, 300, 200], step: 1 },
    { key: 'RS', part: 'SIDE', pos: [242, 300, 200], step: 1 },
    { key: 'B', part: 'BASE', pos: [0, 8, 200], step: 1 },
    { key: 'D', part: 'DOOR', pos: [0, 300, 411], step: 3 },
  ],
  hardware: [
    { part: 'H', panel: 'D', at: [100, 150, 8], dir: '+z', roll: handleRoll, step: 3 },
    { part: 'S', panel: 'D', at: [52, 150, -8], dir: '-z', step: 3 },
    { part: 'S', panel: 'D', at: [148, 150, -8], dir: '-z', step: 3 },
    { part: 'G', panel: 'D', at: [-220, 200, -8], dir: '-z', roll: hingeRoll, step: 3 },
    { part: 'C', panel: 'D', at: [-220, 226, -8], dir: '-z', step: 3 },
    { part: 'C', panel: 'D', at: [-220, 174, -8], dir: '-z', step: 3 },
    { part: 'N', panel: 'RS', at: [-8, 0, 180], dir: '-x', step: 2 },
    { part: 'R', panel: 'RS', at: [-8, 0, 140], dir: '-x', step: 2 },
    { part: 'R', panel: 'RS', at: [-8, 0, -100], dir: '-x', step: 2 },
  ],
  steps: [{ title: 'Carcass', text: '...', need: [] }, { title: 'Runner', text: '...', need: [['N', 1], ['R', 2]] }, { title: 'Door', text: '...', need: [['H', 1], ['S', 2], ['G', 1], ['C', 2]] }],
});
const turned = g => checkGuide(g).filter(i => i.code === 'fitting-turned');

test('handle, hinge and runner drawn by the rule: their screws go through them', () => {
  assert.deepEqual(turned(cabinet()), []);
});

test('a handle drawn standing up while its screws sit side by side is reported, and autofix lays it down', () => {
  const g = cabinet({ handleRoll: 90 });
  const found = turned(g);
  assert.equal(found.length, 1);
  assert.match(found[0].msg, /Bar handle on D is drawn turned: 2 of the 2 screws/);
  assert.match(found[0].msg, /set its "roll" to (0|180)/);
  const fixed = autoFix(g);
  assert.deepEqual(turned(fixed.guide), []);
  assert.ok([0, 180].includes(fixed.guide.hardware.find(h => h.part === 'H').roll));
});

test('a hinge turned a quarter turn is reported', () => {
  const found = turned(cabinet({ hingeRoll: 270 }));
  assert.equal(found.length, 1);
  assert.match(found[0].msg, /Hinge on D/);
});
