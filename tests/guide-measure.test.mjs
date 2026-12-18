import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeGuide } from '../web/src/guide.js';
import { applyEdits } from '../web/src/edits.js';

// a drawer rail 728 x 16 x 92 with a push-to-open catch held by two screws, as in a real sideboard manual
const rail = (catchAt, measure) => ({
  parts: {
    15: { name: 'Drawer rail', qty: 1, kind: 'panel', size_mm: [728, 16, 92] },
    D: { name: 'Push-to-open catch', qty: 1, kind: 'other', shape: [{ type: 'box', at: [0, 2, 0], size: [42, 4, 14] }] },
    E: { name: 'Screw 3.5 x 9.5', qty: 2, kind: 'screw' },
    A: { name: 'Dowel', qty: 1, kind: 'dowel' },
  },
  panels: [{ key: '15a', part: '15', pos: [0, 8, 46], step: 1 }],
  hardware: [
    { part: 'D', panel: '15a', at: catchAt, dir: '+y', step: 1, ...(measure ? { measure } : {}) },
    { part: 'E', panel: '15a', at: [catchAt[0] - 14, 8, catchAt[2]], dir: '+y', step: 1 },
    { part: 'E', panel: '15a', at: [catchAt[0] + 14, 8, catchAt[2]], dir: '+y', step: 1 },
    { part: 'A', panel: '15a', at: [364, 0, 0], dir: '+x', step: 1 },
  ],
  steps: [{ title: 'Fit the catch', text: '...', need: [] }],
});

test('a printed distance moves a fitting there, and its screws go with it', () => {
  const g = normalizeGuide(rail([-150, 8, 0], [{ edge: '+z', mm: 37 }]));
  const [d, e1, e2, a] = g.hardware;
  assert.deepEqual(d.measure, [{ edge: '+z', mm: 37 }]);
  assert.equal(46 - d.at[2], 37); // 37 mm from the front edge
  assert.equal(e1.at[2], d.at[2]); assert.equal(e2.at[2], d.at[2]);
  assert.equal(e1.at[0], -164); assert.equal(e2.at[0], -136); // only the measured axis changes
  assert.deepEqual(a.at, [364, 0, 0]); // other fixings stay
});

test('normalizing again changes nothing', () => {
  const once = normalizeGuide(rail([-150, 8, 0], [{ edge: '-x', mm: 214 }, { edge: '+z', mm: 37 }]));
  const twice = normalizeGuide(once);
  assert.deepEqual(twice.hardware, once.hardware);
  assert.equal(once.hardware[0].at[0], -150);
});

test('distances that cannot be right are dropped', () => {
  // along the direction of the hole, longer than the board, not a side, on a shaped board
  for (const m of [[{ edge: '+y', mm: 5 }], [{ edge: '+z', mm: 120 }], [{ edge: 'front', mm: 37 }], [{ edge: '+z', mm: -3 }]]) {
    const g = normalizeGuide(rail([-150, 8, 9], m));
    assert.equal(g.hardware[0].measure, undefined, JSON.stringify(m));
    assert.deepEqual(g.hardware[0].at, [-150, 8, 9]);
  }
  const shaped = rail([0, 8, 0], [{ edge: '+z', mm: 37 }]);
  shaped.parts[15].shape = [{ type: 'box', at: [0, 0, 0], size: [728, 16, 92] }];
  assert.equal(normalizeGuide(shaped).hardware[0].measure, undefined);
});

test('a row keeps the printed distance on its first piece only', () => {
  const raw = rail([-150, 8, 9]);
  raw.hardware = [{ part: 'A', panel: '15a', at: [-300, 8, 0], to: [300, 8, 0], n: 3, dir: '+y', step: 1, measure: [{ edge: '-x', mm: 50 }] }];
  const g = normalizeGuide(raw);
  assert.deepEqual(g.hardware.map(h => h.at[0]), [-314, 0, 300]);
  assert.deepEqual(g.hardware.map(h => !!h.measure), [true, false, false]);
});

test('a repair can set a printed distance on a piece', () => {
  const g = normalizeGuide(rail([-150, 8, 0]));
  const key = g.hardware[0].key;
  const { guide } = applyEdits(g, [{ hardware: key, set: { measure: [{ edge: '+z', mm: 37 }] } }]);
  assert.equal(46 - guide.hardware[0].at[2], 37);
  assert.equal(guide.hardware[1].at[2], guide.hardware[0].at[2]);
});
