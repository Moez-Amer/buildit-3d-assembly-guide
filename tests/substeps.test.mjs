import test from 'node:test';
import assert from 'node:assert/strict';
import { splitStep, nounOf } from '../web/src/substeps.js';

const parts = {
  1: { name: 'Side panel', kind: 'panel', size_mm: [16, 481, 475] },
  9: { name: 'Front rail', kind: 'panel', size_mm: [366, 32, 59] },
  T2: { name: 'Block foot', kind: 'panel', fitting: true, size_mm: [90, 25, 40] },
  A0: { name: 'Wooden dowel 8 x 30 mm', kind: 'dowel' },
  C2: { name: 'Cam screw', kind: 'cam_screw' },
  C7: { name: 'Cam lock 16 mm', kind: 'cam_lock' },
  D21: { name: 'Euro screw 5 x 13 mm', kind: 'screw' },
  D14: { name: 'Screw 4 x 35 mm', kind: 'screw' },
  N2: { name: 'Drawer runner, cabinet member (from N2 set)', kind: 'other', shape: [{ type: 'box' }] },
  B2: { name: 'Confirmat screw 7 x 70 mm', kind: 'allen_bolt' },
};
const guide = { parts };
const hw = (key, part, parent, dir, on) => ({ key, part, parent, parentPart: { S1: '1', R1: '9', R2: '9', F1: 'T2' }[parent], dir, on });

test('a step with fittings of four kinds on one board becomes four sub-steps in a sensible order', () => {
  const step = { text: 'Screw in 2 cam screws, press in 2 cam locks and tap 4 dowels into the edge holes.', need: [['1', 1], ['A0', 4], ['C7', 2], ['C2', 2], ['D21', 8], ['N2', 2]] };
  const hardware = [
    ...['+z', '+z', '-z', '-z'].map((d, i) => hw(`a${i}`, 'A0', 'S1', d)),
    hw('r0', 'N2', 'S1', '+x'), hw('r1', 'N2', 'S1', '+x'),
    ...Array.from({ length: 8 }, (_, i) => hw(`s${i}`, 'D21', 'S1', '+x', i < 4 ? 'r0' : 'r1')),
    hw('c0', 'C2', 'S1', '+x'), hw('c1', 'C2', 'S1', '+x'),
    hw('l0', 'C7', 'S1', '+x'), hw('l1', 'C7', 'S1', '+x'),
  ];
  const subs = splitStep(guide, step, { boards: [], hardware, turning: [] });
  assert.deepEqual(subs.map(u => u.title), [
    'Tap 4 wooden dowels into the edges of board 1',
    'Press 2 cam locks into the face of board 1',
    'Screw 2 cam screws into the face of board 1',
    'Fit 2 drawer runners to board 1 with 8 Euro screws',
  ]);
  // the board the step works on comes with the first sub-step; a runner and its screws come together
  assert.deepEqual(subs[0].need, [['1', 1], ['A0', 4]]);
  assert.deepEqual(subs[3].need, [['N2', 2], ['D21', 8]]);
  assert.deepEqual(subs[3].hardware.length, 10);
  assert.equal(subs[1].short, 'cam locks');
});

test('a small step stays whole', () => {
  const subs = splitStep(guide, { need: [] }, { boards: [{ key: 'BOT', part: '1' }], hardware: [0, 1, 2, 3].map(i => hw(`b${i}`, 'B2', 'S1', '-y')), turning: [] });
  assert.equal(subs.length, 1);
  assert.equal(subs[0].title, null);
  assert.equal(subs[0].hardware.length, 4);
});

test('boards go in before the cam locks are tightened, and dowels before the boards', () => {
  const boards = [{ key: 'S1', part: '1' }, { key: 'R1', part: '9', slide: '+z' }, { key: 'R2', part: '9', slide: '+z' }];
  const subs = splitStep(guide, { need: [['9', 2]] }, {
    boards, hardware: [hw('a0', 'A0', 'R1', '+x'), hw('a1', 'A0', 'R2', '-x')],
    turning: [0, 1, 2, 3].map(i => ({ key: `l${i}`, part: 'C7' })),
  });
  assert.deepEqual(subs.map(u => u.title), [
    'Push 2 wooden dowels into the edges of both boards 9', // the manual does not tap them in
    'Put boards 1 and 9 in place',
    'Tighten 4 cam locks: half a turn clockwise',
  ]);
  assert.deepEqual(subs[1].need, [['1', 1], ['9', 2]]);
  assert.deepEqual(subs[2].need, []);
});

test('turning the piece over comes first and takes no parts', () => {
  const rigid = k => ({ key: k, part: '1', rigid: 'carcass', angle: 90, down: '-y', from: '-z' });
  const subs = splitStep(guide, { need: [] }, {
    boards: [rigid('S1'), rigid('S2'), { key: 'F1', part: 'T2' }],
    hardware: [0, 1, 2].map(i => hw(`d${i}`, 'D14', 'F1', '-y')),
    turning: [0, 1, 2, 3].map(i => ({ key: `l${i}`, part: 'C7' })),
  });
  assert.deepEqual(subs.map(u => u.title), ['Stand it up', 'Fit 1 block foot with 3 screws', 'Tighten 4 cam locks: half a turn clockwise']);
  assert.deepEqual(subs[0].need, []);
  const flip = splitStep(guide, { need: [] }, { boards: [{ ...rigid('S1'), angle: 180, down: '+y' }, { key: 'R1', part: '9' }], hardware: [], turning: [0, 1, 2, 3, 4, 5, 6].map(i => ({ key: `l${i}`, part: 'C7' })) });
  assert.equal(flip[0].title, 'Turn it over');
  const slide = splitStep(guide, { need: [] }, { boards: [{ ...rigid('S1'), angle: 0, slide: '+z' }, { ...rigid('S2'), rigid: 'drawer2', angle: 0, slide: '+z' }], hardware: [], turning: [0, 1, 2, 3, 4, 5, 6].map(i => ({ key: `l${i}`, part: 'C7' })) });
  assert.equal(slide[0].title, 'Slide them in from the front');
});

test('part names become plain plurals', () => {
  assert.equal(nounOf(parts.T2, 4), 'block feet');
  assert.equal(nounOf(parts.A0, 4), 'wooden dowels');
  assert.equal(nounOf(parts.B2, 2), 'Confirmat screws');
  assert.equal(nounOf({ name: 'Ø8 × 30', kind: 'dowel' }, 3), 'dowels');
  assert.equal(nounOf({ name: '', kind: 'other' }, 4, '104'), 'parts 104');
  assert.equal(nounOf({ name: 'Hex socket bolt M6 × 25 mm (flange head)', kind: 'allen_bolt' }, 2), 'hex socket bolts');
  assert.equal(nounOf({ name: 'Wall fitting half (I or II)', kind: 'bracket' }, 2), 'wall fitting halves');
  assert.equal(nounOf({ name: 'Drawer bottom support bar', kind: 'other' }, 4), 'drawer bottom support bars');
});
