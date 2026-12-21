import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeGuide, pegHole, pegReach } from '../web/src/guide.js';

// a bottom between two sides: dowels in the bottom's ends, cam screws in the sides
const cabinet = hardware => normalizeGuide({
  parts: {
    B: { name: 'Bottom', qty: 1, kind: 'panel', size_mm: [400, 16, 300] },
    S: { name: 'Side', qty: 2, kind: 'panel', size_mm: [16, 500, 300] },
    D: { name: 'Wooden dowel', qty: 4, kind: 'dowel' },
    T: { name: 'Thin dowel', qty: 4, kind: 'dowel', d_mm: 6 },
    C: { name: 'Cam screw', qty: 4, kind: 'cam_screw' },
  },
  panels: [
    { key: 'B1', part: 'B', pos: [0, 108, 150], step: 1 },
    { key: 'SL', part: 'S', pos: [-208, 300, 150], step: 2 },
    { key: 'SR', part: 'S', pos: [208, 300, 150], step: 2 },
  ],
  hardware,
  steps: [{ title: 'Dowels', text: '', need: [] }, { title: 'Sides', text: '', need: [] }],
});
const hole = (g, i) => pegHole(g.hardware[i], g.parts, g.panels);

test('a dowel makes its hole in the face of the board it points into, on its line', () => {
  const g = cabinet([{ part: 'D', panel: 'B1', at: [-200, 0, 50], dir: '-x', step: 1 }]);
  assert.deepEqual(hole(g, 0), { panel: 'SL', face: '+x', at: [8, -192, 50], d: 8 });
});

test('a cam screw makes its hole in the edge of the board it joins', () => {
  const g = cabinet([{ part: 'C', panel: 'SR', at: [-8, -192, -50], dir: '-x', step: 1 }]);
  assert.deepEqual(hole(g, 0), { panel: 'B1', face: '+x', at: [200, 0, -50], d: 8 });
});

test('the hole takes the size of the dowel', () => {
  const g = cabinet([{ part: 'T', panel: 'B1', at: [200, 0, 0], dir: '+x', step: 1 }]);
  assert.equal(hole(g, 0).d, 6);
});

test('a peg that points into no board makes no hole', () => {
  const g = cabinet([{ part: 'D', panel: 'B1', at: [0, 8, 0], dir: '+y', step: 1 }]);
  assert.equal(hole(g, 0), null);
});

test('screws make no peg hole', () => {
  const g = cabinet([{ part: 'D', panel: 'B1', at: [-200, 0, 50], dir: '-x', step: 1 }]);
  assert.equal(pegHole({ ...g.hardware[0], part: 'X' }, { ...g.parts, X: { kind: 'screw' } }, g.panels), null);
});

test('how far a peg reaches into the other board', () => {
  assert.equal(pegReach({ kind: 'dowel', len_mm: 40 }), 24);
  assert.equal(pegReach({ kind: 'cam_screw' }), 22);
});
