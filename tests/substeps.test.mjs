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

test('a step with fittings of four kinds on one board is done kind by kind, runners one at a time', () => {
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
    'Press 2 cam locks into the face of the side panel (board 1)',
    'Screw 2 cam screws into the face of the side panel (board 1)',
    'Fit the first drawer runner to board 1 with 4 screws',
    'Fit the second drawer runner to board 1 with 4 screws',
  ]);
  // the board the step works on comes with the first sub-step; a runner and its screws come together
  assert.deepEqual(subs[0].need, [['1', 1], ['A0', 4]]);
  assert.deepEqual(subs[3].need, [['N2', 1], ['D21', 4]]);
  assert.deepEqual(subs[3].hardware.length, 5);
  assert.equal(subs[1].short, 'cam locks');
});

// where the boards are at the end of the step ('' = in the finished piece, null = still loose on the floor)
const at = (part, pose = '', c = [0, 0, 0], floor = null) => ({ part, pose, c, floor });

test('one action is one sub-step, and it has a title and the parts it takes', () => {
  const subs = splitStep(guide, { need: [['B2', 4]] }, { boards: [], where: { S1: at('1') }, hardware: [0, 1, 2, 3].map(i => hw(`b${i}`, 'B2', 'S1', '-y')), turning: [] });
  assert.equal(subs.length, 1);
  assert.equal(subs[0].title, 'Drive 4 Confirmat screws into the edge of board 1');
  assert.deepEqual(subs[0].need, [['B2', 4]]);
});

test('a board and the screws that hold it are two actions, the board first', () => {
  const subs = splitStep(guide, { need: [['1', 1], ['B2', 4]] }, { boards: [{ key: 'S1', part: '1' }], where: { S1: at('1') }, hardware: [0, 1, 2, 3].map(i => hw(`b${i}`, 'B2', 'S1', '-y')), turning: [] });
  assert.deepEqual(subs.map(u => [u.boards.length, u.hardware.length]), [[1, 0], [0, 4]]);
});

test('a step in which nothing moves has no title, and keeps its parts list', () => {
  const [u, ...rest] = splitStep(guide, { need: [] }, { boards: [], hardware: [], turning: [] });
  assert.equal(rest.length, 0);
  assert.equal(u.title, null);
  assert.deepEqual(u.need, []);
});

test('fittings on the parts list that the 3D view does not have are named, not left out', () => {
  const subs = splitStep(guide, { need: [['1', 1], ['A0', 2]] }, { boards: [{ key: 'S1', part: '1' }], where: { S1: at('1') }, hardware: [], turning: [], missing: [['A0', 2]] });
  const u = subs.find(x => x.unseen);
  assert.equal(u.title, 'Fit 2 wooden dowels (not shown in 3D)');
  assert.deepEqual(u.need, [['A0', 2]]);
});

test('boards go in one at a time before the cam locks are tightened, and dowels before the boards', () => {
  const boards = [{ key: 'S1', part: '1' }, { key: 'R1', part: '9', slide: '+z' }, { key: 'R2', part: '9', slide: '+z' }];
  const subs = splitStep(guide, { need: [['9', 2]] }, {
    boards, where: { S1: at('1'), R1: at('9', '', [0, 100, 0]), R2: at('9', '', [0, 400, 0]) },
    hardware: [hw('a0', 'A0', 'R1', '+x'), hw('a1', 'A0', 'R2', '-x')],
    turning: [0, 1, 2, 3].map(i => ({ key: `l${i}`, part: 'C7', parent: 'S1', parentPart: '1' })),
  });
  assert.equal(subs[0].title, 'Push 2 wooden dowels into the edges of both boards 9'); // the manual does not tap them in
  assert.deepEqual(subs.slice(1, -1).map(u => u.boards.length), [1, 1, 1]);
  assert.equal(new Set(subs.map(u => u.title)).size, subs.length); // the two rails are told apart
  assert.match(subs.at(-1).title, /^Tighten 4 cam locks/);
  assert.deepEqual(subs[1].need, [['1', 1]]);
  assert.deepEqual(subs.at(-1).need, []);
});

test('like loose boards are done in one go only when they lie next to each other', () => {
  const step = { need: [['A0', 2]] }, hardware = [hw('a0', 'A0', 'R1', '+x'), hw('a1', 'A0', 'R2', '-x')];
  const near = splitStep(guide, step, { boards: [], hardware, turning: [], where: { R1: at('9', null, null, [0, 366, 0, 60]), R2: at('9', null, null, [0, 366, 120, 180]) } });
  const far = splitStep(guide, step, { boards: [], hardware, turning: [], where: { R1: at('9', null, null, [0, 366, 0, 60]), R2: at('9', null, null, [3000, 3366, 0, 60]) } });
  assert.deepEqual([near.length, far.length], [1, 2]);
});

test('turning the piece over comes first and takes no parts', () => {
  const rigid = k => ({ key: k, part: '1', rigid: 'carcass', angle: 90, down: '-y', from: '-z', whole: true });
  const locks = n => Array.from({ length: n }, (_, i) => ({ key: `l${i}`, part: 'C7', parent: 'S1', parentPart: '1' }));
  const subs = splitStep(guide, { need: [] }, {
    boards: [rigid('S1'), rigid('S2'), { key: 'F1', part: 'T2' }],
    hardware: [0, 1, 2].map(i => hw(`d${i}`, 'D14', 'F1', '-y')), turning: locks(4),
  });
  assert.equal(subs[0].title, 'Stand the piece up');
  assert.deepEqual(subs[0].need, []);
  assert.equal(subs.at(-1).title, 'Fit a block foot with 3 screws');
  const flip = splitStep(guide, { need: [] }, { boards: [{ ...rigid('S1'), angle: 180, down: '+y' }, { key: 'R1', part: '9' }], hardware: [], turning: locks(7) });
  assert.equal(flip[0].title, 'Turn the piece over');
});

test('a way in the table of sides does not have never ends up in a title', () => {
  for (const slide of ['+x', '-x', '+y', '-y', '+z', '-z', null]) for (const text of ['Slide the panel in from the front, back, left or right.', 'Lower it.', '']) {
    const [u] = splitStep(guide, { need: [['1', 1]], text }, { boards: [{ key: 'S1', part: '1', slide }], where: { S1: at('1') }, hardware: [], turning: [] });
    assert.doesNotMatch(u.title, /undefined|null|NaN/, `${slide} ${text}`);
  }
});

test('names stay short: a title fits one glance, the next button fits a phone', () => {
  const long = { parts: { ...parts, X: { name: 'Preassembled extra wide left cabinet side panel with grooves', kind: 'panel', size_mm: [16, 481, 475] } } };
  const subs = splitStep(long, { need: [['X', 1]] }, { boards: [{ key: 'X1', part: 'X' }], where: { X1: at('X') }, hardware: [], turning: [] });
  assert.ok(subs[0].title.length <= 60, subs[0].title);
  assert.ok(subs[0].short.length <= 26, subs[0].short);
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

test('a finished part that goes against the rest is put in place, not "stood up"; only a turned piece is marked as turned', () => {
  const guide = { parts: { 1: { name: 'Drawer side', qty: 2, kind: 'panel', size_mm: [16, 100, 300] } } };
  const of = x => splitStep(guide, { need: [] }, { names: { d: ['Drawer side', 'Drawer front'] }, boards: ['A', 'B'].map(key => ({ key, part: '1', rigid: 'd', angle: 90, down: '-y', from: '-z', ...x })) })[0];
  assert.deepEqual([of({ joins: true }).title, of({ joins: true }).turned], ['Put the drawer in place', false]);
  assert.deepEqual([of({}).title, of({}).turned], ['Stand the drawer up', true]);
});

test('caps on a finished drawer are pressed on before the drawer goes in', () => {
  const guide = { parts: { 1: { name: 'Drawer side', qty: 1, kind: 'panel', size_mm: [16, 100, 300] }, c: { name: 'Cover cap', qty: 1, kind: 'cap' } } };
  const run = joins => splitStep(guide, { need: [['c', 1]] }, { names: { d: ['Drawer side', 'Drawer front'] }, boards: [{ key: 'A', part: '1', rigid: 'd', angle: 180, down: '-y', joins }],
    hardware: [{ key: 'h', part: 'c', parent: 'A', parentPart: '1', dir: '+x', face: '+x' }] }).map(u => (u.hardware.length ? 'cap' : 'drawer'));
  assert.deepEqual(run(true), ['cap', 'drawer']);
  assert.deepEqual(run(false), ['drawer', 'cap']);
});
