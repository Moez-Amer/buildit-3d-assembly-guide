import test from 'node:test';
import assert from 'node:assert/strict';
import { sentences, pieces, stepNotes, warnAt, guideLang } from '../web/src/notes.js';

const parts = {
  1: { name: 'Left side panel', kind: 'panel', size_mm: [16, 481, 475] },
  9: { name: 'Front rail', kind: 'panel', size_mm: [366, 32, 59] },
  A0: { name: 'Wooden dowel 8 x 30 mm', kind: 'dowel' },
  C2: { name: 'Cam screw', kind: 'cam_screw' },
  C7: { name: 'Cam lock 16 mm', kind: 'cam_lock' },
  N2: { name: 'Drawer runner', kind: 'other' },
  D21: { name: 'Euro screw 5 x 13 mm', kind: 'screw' },
};
const guideOf = step => ({ parts, steps: [step] });
const notes = (step, subs) => stepNotes(guideOf(step), step, subs);

test('sentences: sizes and short forms do not end one', () => {
  assert.deepEqual(sentences('Leave approx. 3.5 mm free. Turn it over.'), ['Leave approx. 3.5 mm free.', 'Turn it over.']);
});

test('pieces: a long sentence is cut only in front of a new instruction', () => {
  assert.deepEqual(pieces('Tap 2 dowels into each end, screw in the 2 cam screws, and drop in the 2 cam locks with their arrows toward the nearest edge.'),
    ['Tap 2 dowels into each end.', 'Screw in the 2 cam screws.', 'Drop in the 2 cam locks with their arrows toward the nearest edge.']);
  // one instruction with two verbs, a condition, and a "do not" stay whole
  for (const s of ['Insert and tighten eight C locks, with their openings facing the B pins.', 'If a drawer jams, take it out and check the rails.', 'Do not tighten the bolts and leave the cap off.'])
    assert.deepEqual(pieces(s), [s]);
  // a sentence that leans on the one before stays with it
  assert.deepEqual(pieces('The groove must line up with the sheet. If it does not, turn the front around.').length, 1);
});

test('each sub-step gets the notes that are about it', () => {
  const step = { title: 'Prepare the left side panel', need: [],
    text: 'Lay board 1 on a rug with the grooved face up. Tap 2 dowels into each end, screw in the 2 cam screws, and drop in the 2 cam locks with their arrows toward the nearest edge. Fix the 2 rails with 4 D21 screws each, roller end at the front.',
    tip: 'Screw the cam screws in until no thread shows. Dowels are easy to lose.' };
  const subs = [
    { title: 'Tap 4 wooden dowels into the edges of board 1', need: [['1', 1], ['A0', 4]] },
    { title: 'Press 2 cam locks into the face of board 1', need: [['C7', 2]] },
    { title: 'Screw 2 cam screws into the face of board 1', need: [['C2', 2]] },
    { title: 'Fit 2 drawer runners to board 1 with 8 Euro screws', need: [['N2', 2], ['D21', 8]] },
  ];
  assert.deepEqual(notes(step, subs), [
    ['Lay board 1 on a rug with the grooved face up.'],
    ['Drop in the 2 cam locks with their arrows toward the nearest edge.'],
    ['Screw the cam screws in until no thread shows.'],
    ['Fix the 2 rails with 4 D21 screws each, roller end at the front.'],
  ]);
});

test('"do not tighten yet" and checks are never left out; plain placing is', () => {
  const step = { title: 'Mount the backrest', text: 'Insert 3 bolts into the bracket. Check that both diagonals are equal.', tip: 'Do not tighten these bolts fully yet. Bolts are in bag 2.', need: [] };
  assert.deepEqual(notes(step, []), [['Check that both diagonals are equal.', 'Do not tighten these bolts fully yet.']]);
});

test('an action the action line leaves out is a note', () => {
  const step = { title: 'Insert the drawers', text: 'Tilt each drawer. Push the drawers in.', need: [] };
  assert.deepEqual(notes(step, []), [['Tilt each drawer.']]);
});

test('what the action line already says is not repeated', () => {
  const step = { title: 'Join the sides', text: 'Turn the 2 cam locks in the rails to tighten.', need: [] };
  assert.deepEqual(notes(step, [{ title: 'Put boards 1 and 9 in place', need: [['1', 1], ['9', 1]] }, { title: 'Tighten 2 cam locks: half a turn clockwise', need: [] }]), [[], []]);
});

test('one sub-step works with and without a title of its own', () => {
  const step = { title: 'Fit the rail', text: 'Lay the rail with the lip facing up.', need: [['9', 1]] };
  for (const subs of [undefined, [], [{ title: null, need: null }], [{ title: 'Put board 9 in place', need: [['9', 1]] }]])
    assert.deepEqual(notes(step, subs), [['Lay the rail with the lip facing up.']]);
});

test('nothing is left out of a text in another language', () => {
  const step = { title: 'Seite vorbereiten', text: 'Die Seite auf den Boden legen. Den Dübel in die Bohrung stecken und nicht festziehen.', tip: 'Auf einem Teppich arbeiten.', need: [] };
  assert.equal(guideLang(guideOf(step)), 'de');
  assert.equal(notes(step, [])[0].length, 3);
});

test('a warning belongs to the sub-step it names, else to the first', () => {
  const subs = [{ title: 'Tap 4 wooden dowels into board 1', need: [['A0', 4]] }, { title: 'Fit 2 drawer runners to board 1', need: [['N2', 2]] }];
  const at = warn => { const s = { title: '', text: '', warn }; return warnAt(guideOf(s), s, subs); };
  assert.equal(at('The drawer runners have sharp edges.'), 1);
  assert.equal(at('Use two people.'), 0);
});

test('moving words go to the sub-step that moves a built part, and "at the back" is told', () => {
  const parts = { c: { name: 'Cover cap', kind: 'cap' }, 5: { name: 'Drawer side', kind: 'panel' }, T: { name: 'Top', kind: 'panel' } };
  const s = { title: 'Insert the drawers', text: 'Press the 8 cover caps into the cam locks. Lift the back rollers over the front rollers, then lower it and push it in.', tip: 'If a drawer jams, take it out.' };
  const subs = [{ title: 'Press 8 cover caps onto the 2 boards 5', need: [['c', 8]] }, { title: 'Put the 2 drawers in place', need: [] }];
  const [caps, drawers] = stepNotes({ parts, steps: [s] }, s, subs);
  assert.deepEqual(caps, []);
  assert.ok(drawers.some(n => /^Lift the back rollers/.test(n)) && drawers.some(n => /jams/.test(n)));
  const top = { title: 'Place the top', text: 'Lower the top onto the frame, brackets at the back.' };
  assert.deepEqual(stepNotes({ parts, steps: [top] }, top, [{ title: 'Put board T in place', need: [] }]), [[top.text]]);
});
