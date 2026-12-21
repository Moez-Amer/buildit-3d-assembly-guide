import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeGuide, pegHole, pegReach, intoEdge } from '../web/src/guide.js';

// a bottom between two sides: dowels in the bottom's ends, cam screws in the sides
const cabinet = hardware => normalizeGuide({
  parts: {
    B: { name: 'Bottom', qty: 1, kind: 'panel', size_mm: [400, 16, 300] },
    S: { name: 'Side', qty: 2, kind: 'panel', size_mm: [16, 500, 300] },
    D: { name: 'Wooden dowel', qty: 4, kind: 'dowel' },
    T: { name: 'Thin dowel', qty: 4, kind: 'dowel', d_mm: 6 },
    C: { name: 'Cam screw', qty: 4, kind: 'cam_screw' },
    J: { name: 'Joining screw', qty: 4, kind: 'allen_bolt', len_mm: 50, d_mm: 7 },
    W: { name: 'Short screw', qty: 4, kind: 'screw', len_mm: 16 },
    F: { name: 'Corner bracket', qty: 1, kind: 'bracket', shape: [{ type: 'box', at: [0, 1.5, 0], size: [20, 3, 20], mat: 'metal' }] },
  },
  panels: [
    { key: 'B1', part: 'B', pos: [0, 108, 150], step: 1 },
    { key: 'SL', part: 'S', pos: [-208, 300, 150], step: 2 },
    { key: 'SR', part: 'S', pos: [208, 300, 150], step: 2 },
  ],
  hardware,
  steps: [{ title: 'Dowels', text: '', need: [] }, { title: 'Sides', text: '', need: [] }, { title: 'Bracket', text: '', need: [] }],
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

test('a joining screw through a side into the end of the bottom goes in by that edge (its head sits flush)', () => {
  const g = cabinet([{ part: 'J', panel: 'SL', at: [-8, -192, 0], dir: '-x', step: 2 }]);
  assert.equal(intoEdge(g.hardware[0], g.parts, g.panels)?.key, 'B1');
});

test('a screw too short to reach past its own board, or with no board behind it, is not a joining screw', () => {
  const g = cabinet([{ part: 'W', panel: 'SL', at: [-8, -192, 0], dir: '-x', step: 2 }, { part: 'J', panel: 'SL', at: [-8, 100, 0], dir: '-x', step: 2 }]);
  assert.equal(intoEdge(g.hardware[0], g.parts, g.panels), null);
  assert.equal(intoEdge(g.hardware[1], g.parts, g.panels), null);
});

// a bracket fitted in step 3 on the outside of the left side, over the head of the joining screw put in at step 2
const bracket = { part: 'F', panel: 'SL', at: [-8, -192, 15], dir: '-x', step: 3 };

test('a screw head that a later fitting would cover moves the least that clears it, along the edge it goes into', () => {
  const g = cabinet([{ part: 'J', panel: 'SL', at: [-8, -192, 0], dir: '-x', step: 2 }, bracket]);
  assert.deepEqual(g.hardware[0].at, [-8, -192, -2]);
});

test('a screw put in after the fitting, or at a printed distance, stays where it is', () => {
  const g = cabinet([
    { part: 'J', panel: 'SL', at: [-8, -192, 0], dir: '-x', step: 3 },
    { part: 'J', panel: 'SR', at: [8, -192, 0], dir: '+x', step: 2, measure: [{ edge: '+z', mm: 150 }] },
    bracket, { ...bracket, panel: 'SR', at: [8, -192, 15], dir: '+x' },
  ]);
  assert.deepEqual(g.hardware.map(h => h.at[2]), [0, 0, 15, 15]);
});
