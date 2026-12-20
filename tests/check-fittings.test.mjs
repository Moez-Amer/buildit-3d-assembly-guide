import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeGuide } from '../web/src/guide.js';
import { checkGuide } from '../web/src/check.js';

// a cabinet base on four feet (hardware with a shape, 25 mm tall), each held by three screws, one through the foot's
// middle hole; a side board with a long runner held by four screws along it
const cabinet = ({ footTall = 25, extra = [] } = {}) => normalizeGuide({
  parts: {
    BASE: { name: 'Cabinet base', qty: 1, kind: 'panel', size_mm: [400, 16, 450] },
    SIDE: { name: 'Cabinet side', qty: 1, kind: 'panel', size_mm: [16, 500, 450] },
    T: { name: 'Cabinet foot', qty: 4, kind: 'foot', shape: [{ type: 'box', at: [0, footTall / 2, 0], size: [90, footTall, 44] }] },
    N: { name: 'Runner rail', qty: 1, kind: 'other', shape: [{ type: 'box', at: [0, 6, 0], size: [20, 12, 400] }] },
    F: { name: 'Foot screw', qty: 12, kind: 'screw', len_mm: 35 },
    R: { name: 'Runner screw', qty: 4, kind: 'screw', len_mm: 16 },
    J: { name: 'Joining screw', qty: 1, kind: 'screw', len_mm: 30 },
  },
  panels: [
    { key: 'B', part: 'BASE', pos: [0, 25 + 8, 225], step: 1 },
    { key: 'S', part: 'SIDE', pos: [-208, 25 + 250, 225], step: 1 },
  ],
  hardware: [
    ...[[-145, -195], [145, -195], [-145, 195], [145, 195]].flatMap(([x, z]) => [
      { part: 'T', panel: 'B', at: [x, -8, z], dir: '-y', step: 2 },
      ...[-32, 0, 32].map(dx => ({ part: 'F', panel: 'B', at: [x + dx, -8, z], dir: '-y', step: 2 })),
    ]),
    { part: 'N', panel: 'S', at: [8, 0, 0], dir: '+x', step: 3 },
    ...[-150, -50, 50, 150].map(z => ({ part: 'R', panel: 'S', at: [8, 0, z], dir: '+x', step: 3 })),
    ...extra,
  ],
  steps: [{ title: 'Join', text: '...', need: [] }, { title: 'Feet', text: '...', need: [['T', 4], ['F', 12]] }, { title: 'Runner', text: '...', need: [['N', 1], ['R', 4], ['J', 1]] }],
});
// from-below (feet screwed in while the base stands) is its own check: left out here
const codes = g => checkGuide(g).filter(i => i.level !== 'info' && i.code !== 'from-below').map(i => i.code);

test('screws that hold feet and runners, and the feet the piece stands on, are not reported', () => {
  assert.deepEqual(codes(cabinet()), []);
});

test('feet that do not reach the floor are still reported', () => {
  const floor = checkGuide(cabinet({ footTall: 15 })).filter(i => i.code === 'floor');
  assert.equal(floor.length, 1);
  assert.match(floor[0].msg, /feet end 10 mm above the floor/);
});

test('a joining screw far from any fitting that misses every board is still reported', () => {
  const extra = [{ part: 'J', panel: 'S', at: [8, 230, 0], dir: '+x', step: 3 }];
  assert.deepEqual(codes(cabinet({ extra })), ['hw-no-partner']);
});

test('two screws in one spot are still reported', () => {
  const extra = [{ part: 'R', panel: 'S', at: [8, 2, 150], dir: '+x', step: 3 }]; // exact copies are merged by normalizeGuide
  assert.ok(codes(cabinet({ extra })).includes('hw-double'));
});

// a carcass (two sides, a base) with a 3 mm back board in its groove, a door on two hinges 3 mm in front of it,
// and a screw-on shelf support (a shelf pin with its own shape) held by a screw in its hole
const cupboard = () => normalizeGuide({
  parts: {
    SIDE: { name: 'Side', qty: 2, kind: 'panel', size_mm: [16, 600, 300] },
    BASE: { name: 'Base', qty: 1, kind: 'panel', size_mm: [368, 16, 300] },
    BACK: { name: 'Back', qty: 1, kind: 'panel', size_mm: [368, 584, 3] },
    DOOR: { name: 'Door', qty: 1, kind: 'panel', size_mm: [400, 600, 16] },
    H: { name: 'Hinge', qty: 2, kind: 'other', shape: [{ type: 'cyl', from: [0, 0, 0], to: [0, 12, 0], d: 35 }] },
    S: { name: 'Screw-on shelf support', qty: 1, kind: 'shelf_pin', shape: [{ type: 'box', at: [0, 1, 4], size: [10, 2, 16] }] },
    R: { name: 'Support screw', qty: 1, kind: 'screw', len_mm: 12 },
  },
  panels: [
    { key: 'L', part: 'SIDE', pos: [8, 300, 150], step: 1 },
    { key: 'Rt', part: 'SIDE', pos: [392, 300, 150], step: 1 },
    { key: 'B', part: 'BASE', pos: [200, 8, 150], step: 1 },
    { key: 'BK', part: 'BACK', pos: [200, 308, 1.5], step: 2 },
    { key: 'D', part: 'DOOR', pos: [200, 300, 311], step: 3 },
  ],
  hardware: [
    ...[-200, 200].map(y => ({ part: 'H', panel: 'D', at: [-170, y, -8], dir: '-z', step: 3 })),
    { part: 'S', panel: 'L', at: [8, 100, 0], dir: '+x', step: 2 },
    { part: 'R', panel: 'L', at: [8, 100, 0], dir: '+x', step: 2 },
  ],
  steps: [{ title: 'Carcass', text: '...', need: [] }, { title: 'Back', text: '...', need: [['S', 1], ['R', 1]] }, { title: 'Door', text: '...', need: [['H', 2]] }],
});

test('a back board in its groove, a door on hinges and a screw through a shelf support are not reported', () => {
  assert.deepEqual(codes(cupboard()), []);
});
