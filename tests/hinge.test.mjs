import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { normalizeGuide, styleOf, STYLES } from '../web/src/guide.js';
import { fittingQuat } from '../web/src/viewer/parts3d.js';

const round = v => v.toArray().map(x => Math.round(x * 1000) / 1000 + 0);
const turn = (kind, dir, at, size) => {
  const q = fittingQuat(kind, dir, at, size), axis = v => round(new THREE.Vector3(...v).applyQuaternion(q));
  return { out: axis([1, 0, 0]), back: axis([0, 0, -1]), along: axis([0, 1, 0]) };
};

test('a cup hinge and its plate keep their style, fill in defaults and drop a traced shape', () => {
  assert.deepEqual(styleOf('hinge'), { mount: 'slide-on', flange: 'plate' });
  assert.deepEqual(styleOf('hinge', { mount: 'clip-on', flange: 'oval' }), { mount: 'clip-on', flange: 'plate' });
  assert.equal(styleOf('screw', { mount: 'clip-on' }), null);
  const g = normalizeGuide({
    product: 'Cabinet',
    parts: {
      A: { name: 'Door', qty: 1, kind: 'panel', size_mm: [300, 600, 16] },
      H: { name: 'Hinge', qty: 2, kind: 'hinge', style: { mount: 'clip-on', flange: 'round' }, shape: [{ type: 'box', at: [0, 5, 0], size: [40, 10, 10] }] },
      P: { name: 'Mounting plate', qty: 2, kind: 'hinge_plate' },
      S: { name: 'Screw', qty: 4, kind: 'screw', style: { mount: 'clip-on' } },
    },
    panels: [{ key: 'A', part: 'A', pos: [150, 300, 300], step: 1 }],
    hardware: [], steps: [{ title: 'Fit the hinges', text: '' }],
  });
  assert.deepEqual(g.parts.H.style, { mount: 'clip-on', flange: 'round' });
  assert.equal(g.parts.H.shape, undefined);
  assert.deepEqual(g.parts.P.style, { mount: 'slide-on', plate: 'cross' });
  assert.equal(g.parts.S.style, undefined);
});

test('a hinge turns its arm to the edge the door hangs on, its plate its back away from the front', () => {
  // ANDREA's doors: 281 wide, cups 22.5 mm from the outer edge, on the inside (back) face
  const door = [281, 654, 16];
  assert.deepEqual(turn('hinge', '-z', [-118, 243, -8], door), { out: [0, 0, -1], back: [-1, 0, 0], along: [0, 1, 0] });
  assert.deepEqual(turn('hinge', '-z', [118, -243, -8], door).back, [1, 0, 0]);
  // a flap hinged at its top edge
  assert.deepEqual(turn('hinge', '-z', [60, 228, -8], [600, 500, 16]).back, [0, 1, 0]);
  // plates on both side panels, 53 mm from the front edge: the raised middle runs front to back, the screws up and down
  const side = [16, 658, 300];
  for (const dir of ['+x', '-x']) {
    const t = turn('hinge_plate', dir, [dir === '+x' ? 8 : -8, 243, 97], side);
    assert.deepEqual(t.back, [0, 0, -1], dir);
    assert.deepEqual(t.along.map(Math.abs), [0, 1, 0], dir);
  }
});

test('the hardware models have a piece for every style the format allows', () => {
  const glb = readFileSync(new URL('../web/public/models/hardware.glb', import.meta.url));
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
  const styled = new Set(json.nodes.filter(n => n.extras?.style).map(n => `${n.name.split('.')[0]} ${n.extras.style}`));
  for (const [kind, opts] of Object.entries(STYLES)) {
    assert.ok(json.nodes.some(n => n.name === kind), kind);
    for (const [k, vals] of Object.entries(opts)) for (const v of vals) assert.ok(styled.has(`${kind} ${k}=${v}`), `${kind} ${k}=${v}`);
  }
});
