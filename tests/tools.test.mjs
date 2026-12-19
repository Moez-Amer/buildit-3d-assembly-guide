import test from 'node:test';
import assert from 'node:assert/strict';
import { toolType, toolList, stepTools } from '../web/src/tools.js';

const parts = {
  1: { name: 'Side panel', kind: 'panel', size_mm: [16, 481, 475] },
  K: { name: 'Allen key 4 mm', kind: 'other' },
  A0: { name: 'Wooden dowel 8 x 30 mm', kind: 'dowel', look: 'Fluted wooden peg' },
  C2: { name: 'Cam screw', kind: 'cam_screw', look: 'Metal pin with a ribbed plastic sleeve and a cross head' },
  C3: { name: 'Cam screw', kind: 'cam_screw', look: 'Metal pin with ribbed plastic sleeve' },
  C7: { name: 'Cam lock 16 mm', kind: 'cam_lock' },
  D21: { name: 'Euro screw 5 x 13 mm', kind: 'screw' },
  B2: { name: 'Confirmat screw 7 x 70 mm', kind: 'allen_bolt' },
  N2: { name: 'Drawer runner', kind: 'other', shape: [{ type: 'box' }] },
};
const tools = ['Flat screwdriver', 'Phillips screwdriver', 'Hammer', 'Drill with 5 mm and 8 mm bits (shown on the tool list)', 'Allen key (supplied, K)'];
const names = list => list.map(e => e.name);

test('tool names are sorted into kinds', () => {
  assert.equal(toolType('Phillips screwdriver'), 'phillips');
  assert.equal(toolType('Flat-head screwdriver'), 'flat');
  assert.equal(toolType('Screwdriver'), 'screwdriver');
  assert.equal(toolType('Hex key 4 mm'), 'allen');
  assert.equal(toolType('Allen keys (included)'), 'allen');
  assert.equal(toolType('Drill with 8 mm and 3 mm bits'), 'drill');
  assert.equal(toolType('Spirit level'), 'level');
  assert.equal(toolType('Step ladder'), 'ladder');
  // fittings are not tools
  assert.equal(toolType('Allen bolt M8 × 45 mm'), 'other');
  assert.equal(toolType('Euro screw 5 x 13 mm'), 'other');
});

test('the tool list puts the packed Allen key first, once, and drops notes that only say where it comes from', () => {
  const list = toolList({ parts, tools: [...tools, 'Drill (wall fixing only, not for screwing)'] });
  assert.deepEqual(names(list), ['Allen key 4 mm', 'Flat screwdriver', 'Phillips screwdriver', 'Hammer', 'Drill with 5 mm and 8 mm bits', 'Drill']);
  assert.equal(list[0].part, 'K');
  assert.equal(list[4].note, '');
  assert.equal(list[5].note, 'wall fixing only, not for screwing');
  assert.equal(new Set(list.map(e => e.key)).size, list.length);
});

test('each sub-step gets the tool its fittings take; parts pushed in by hand get none', () => {
  const guide = { parts, tools, steps: [{ title: 'Fit hardware to side panel 1', text: 'Screw in 2 cam screws (C2), press in 2 cam locks (C7) and tap 4 dowels (A0) into the edge holes.', need: [['1', 1], ['A0', 4]] }] };
  const units = [{ parts: ['A0'] }, { parts: ['C7'] }, { parts: ['C2'] }, { parts: ['N2', 'D21'] }];
  assert.deepEqual(stepTools(guide, 1, units).map(names), [['Hammer'], [], ['Phillips screwdriver'], ['Phillips screwdriver']]);
});

test('dowels get a hammer only where the manual taps them in, in any step', () => {
  const steps = [
    { title: 'Side 1', text: 'Tap 4 dowels (A0) into the edge.', need: [['A0', 4]] },
    { title: 'Side 2', text: 'Do the same on side 2.', need: [['A0', 4]] },
  ];
  assert.deepEqual(names(stepTools({ parts, tools, steps }, 2, [{ parts: ['A0'] }])[0]), ['Hammer']);
  const pushed = [{ title: 'Dowels', text: 'Push 4 dowels into the side.', need: [['A0', 4]] }];
  assert.deepEqual(stepTools({ parts, tools, steps: pushed }, 1, [{ parts: ['A0'] }])[0], []);
});

test('the Allen key comes with Allen bolts; cam locks are turned with the screwdriver; cam screws by hand get nothing', () => {
  const steps = [
    { title: 'Fit the bottom', text: 'Fix it with 4 long screws (B2) using the Allen key (K).', need: [['B2', 4], ['K', 1]] },
    { title: 'Join', text: 'Turn the cam locks clockwise to lock.', need: [] },
    { title: 'Cam screws', text: 'Screw 4 cam screws into the holes by hand. Do not use a power drill.', need: [['C2', 4]] },
    { title: 'Cam screws', text: 'Screw in 4 cam screws.', need: [['C3', 4]] },
  ];
  const g = { parts, tools, steps };
  assert.deepEqual(names(stepTools(g, 1, [{ parts: ['B2'] }])[0]), ['Allen key 4 mm']);
  assert.deepEqual(names(stepTools(g, 2, [{ parts: [], turns: 4 }])[0]), ['Phillips screwdriver']);
  assert.deepEqual(stepTools(g, 3, [{ parts: ['C2'] }])[0], []);
  // a cam screw whose head nobody describes: no guess
  assert.deepEqual(stepTools(g, 4, [{ parts: ['C3'] }])[0], []);
});

test("the step's own tools, read from the manual, win over the guess", () => {
  const steps = [{ title: 'Fit hardware', text: 'Tap 4 dowels in and screw on the runners.', need: [], tools: ['Phillips screwdriver', 'K'] }];
  const res = stepTools({ parts, tools, steps }, 1, [{ parts: ['A0'] }, { parts: ['N2', 'D21'] }]);
  // the hammer the text suggests is not in the manual's picture for this step; the Allen key it shows goes last
  assert.deepEqual(res.map(names), [[], ['Phillips screwdriver', 'Allen key 4 mm']]);
});

test('screws keep their screwdriver where the manual draws no tool for the step', () => {
  const steps = [
    { title: 'Screw on the feet', text: 'Screw the 4 feet on with 3 screws each.', need: [['D21', 12]], tools: [] },
    { title: 'Bolt on the bottom', text: 'Drive 4 bolts in.', need: [['B2', 4]], tools: [] },
    { title: 'Cam screws', text: 'Put 4 cam screws in.', need: [['C2', 4]], tools: [] },
    { title: 'Runners', text: 'Screw on the runners.', need: [['D21', 4]], tools: ['Flat screwdriver'] },
  ];
  const g = { parts, tools, steps };
  assert.deepEqual(names(stepTools(g, 1, [{ parts: ['D21'] }])[0]), ['Phillips screwdriver']);
  assert.deepEqual(names(stepTools(g, 2, [{ parts: ['B2'] }])[0]), ['Allen key 4 mm']);
  // a cam screw may go in by hand: the manual's empty list wins
  assert.deepEqual(stepTools(g, 3, [{ parts: ['C2'] }])[0], []);
  // the screwdriver the manual draws replaces the guessed one
  assert.deepEqual(names(stepTools(g, 4, [{ parts: ['D21'] }])[0]), ['Flat screwdriver']);
});

test('a guide without a tool list names no tools', () => {
  const steps = [{ title: 'Screws', text: 'Screw in 4 screws.', need: [['D21', 4]] }];
  assert.deepEqual(stepTools({ parts, tools: [], steps }, 1, [{ parts: ['D21'] }]), [[]]);
});
