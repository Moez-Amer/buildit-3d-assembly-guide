import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeGuide } from '../web/src/guide.js';
import { checkGuide } from '../web/src/check.js';

// a drawer box (two sides, a back, a front) whose runners are screwed to the bottom edges of the sides in step 2
const drawer = groups => normalizeGuide({
  parts: {
    S: { name: 'Drawer side', qty: 2, kind: 'panel', size_mm: [16, 140, 400] },
    B: { name: 'Drawer back', qty: 1, kind: 'panel', size_mm: [300, 140, 16] },
    F: { name: 'Drawer front', qty: 1, kind: 'panel', size_mm: [332, 140, 16] },
    R: { name: 'Screw 3.5 x 16', qty: 4, kind: 'screw', len_mm: 16, d_mm: 3.5 },
  },
  panels: [
    { key: 'SL', part: 'S', pos: [-158, 70, 200], step: 1 },
    { key: 'SR', part: 'S', pos: [158, 70, 200], step: 1 },
    { key: 'BK', part: 'B', pos: [0, 70, 8], step: 1 },
    { key: 'FR', part: 'F', pos: [0, 70, 408], step: 1 },
  ],
  hardware: [
    ...[100, 300].map(z => ({ part: 'R', panel: 'SL', at: [0, -70, z - 200], dir: '-y', step: 2 })),
    ...[100, 300].map(z => ({ part: 'R', panel: 'SR', at: [0, -70, z - 200], dir: '-y', step: 2 })),
  ],
  groups,
  steps: [{ title: 'Build the drawer', text: '...', need: [] }, { title: 'Screw on the runners', text: '...', need: [['R', 4]] }, { title: 'Done', text: '...', need: [] }],
});
const below = g => checkGuide(g).filter(i => i.code === 'from-below');

test('screws put in from under a drawer that stands on the floor are reported', () => {
  const found = below(drawer([]));
  assert.equal(found.length, 1);
  assert.equal(found[0].step, 2);
  assert.match(found[0].msg, /4 × Screw 3\.5 x 16 \(R\)/);
});

test('the same screws with the drawer turned upside down, as manuals draw it, are fine', () => {
  assert.equal(below(drawer([{ key: 'drawer', panels: ['SL', 'SR', 'BK', 'FR'], until: 3, rot: [0, 0, 180] }])).length, 0);
});

test('a group with "from" turns the drawer over only from that step', () => {
  const turned = drawer([{ key: 'drawer', panels: ['SL', 'SR', 'BK', 'FR'], from: 2, until: 3, rot: [0, 0, 180] }]);
  assert.equal(turned.groups[0].from, 2);
  assert.equal(below(turned).length, 0);
  // turned over one step too late: the runners still go in from underneath
  const late = drawer([{ key: 'drawer', panels: ['SL', 'SR', 'BK', 'FR'], from: 3, until: 3, rot: [0, 0, 180] }]);
  assert.equal(late.groups[0].from, undefined, 'a "from" at or after "until" is dropped');
  const lateButOpen = normalizeGuide({ ...late, steps: [...late.steps, { title: 'Stand it up', text: '...', need: [] }], groups: [{ key: 'drawer', panels: ['SL', 'SR', 'BK', 'FR'], from: 3, until: 4, rot: [0, 0, 180] }] });
  assert.equal(lateButOpen.groups[0].from, 3);
  assert.equal(below(lateButOpen).length, 1);
});
