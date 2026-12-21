import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeGuide, downFace } from '../web/src/guide.js';

// a small cabinet: bottom in step 1, both sides in step 2, feet screwed on in step 3, stood up in step 4
const cabinet = (texts, groups) => normalizeGuide({
  parts: {
    B: { name: 'Bottom', qty: 1, kind: 'panel', size_mm: [400, 16, 300] },
    S: { name: 'Side', qty: 2, kind: 'panel', size_mm: [16, 500, 300] },
  },
  panels: [
    { key: 'B1', part: 'B', pos: [0, 58, 150], step: 1 },
    { key: 'SL', part: 'S', pos: [-208, 316, 150], step: 2 },
    { key: 'SR', part: 'S', pos: [208, 316, 150], step: 2 },
  ],
  groups,
  steps: texts.map(text => ({ title: 'Step', text, need: [] })),
});
const turned = { key: 'feet', panels: ['B1', 'SL', 'SR'], until: 4, rot: [0, 0, 180] };
const TEXTS = ['Put the bottom on the floor.', 'Stand both sides on the bottom.', 'Turn the cabinet upside down and screw on the feet.', 'Stand the cabinet up.'];

test('the face on the floor in a pose', () => {
  assert.equal(downFace([0, 0, 0]), '-y');
  assert.equal(downFace([0, 0, 180]), '+y');
  assert.equal(downFace([-90, 0, 0]), '-z');
  assert.equal(downFace([90, 0, 0]), '+z');
  assert.equal(downFace([0, 0, 90]), '-x');
});

test('a turned whole piece starts at the step whose text turns it', () => {
  assert.equal(cabinet(TEXTS, [turned]).groups[0].from, 3);
});

test('a piece the texts build turned from the start keeps its group as it is', () => {
  const texts = ['Lay the bottom upside down on a soft surface.', ...TEXTS.slice(1)];
  assert.equal(cabinet(texts, [turned]).groups[0].from, undefined);
});

test('a later step that only says it stays turned starts nothing', () => {
  const texts = [TEXTS[0], TEXTS[1], 'Keep the cabinet upside down and screw on the feet.', TEXTS[3]];
  assert.equal(cabinet(texts, [turned]).groups[0].from, undefined);
});

test('a group that does not hold the whole piece is left alone', () => {
  assert.equal(cabinet(TEXTS, [{ ...turned, panels: ['SL', 'SR'] }]).groups[0].from, undefined);
});

test('a "from" the scan gives is kept', () => {
  assert.equal(cabinet(TEXTS, [{ ...turned, from: 2 }]).groups[0].from, 2);
});

test('turning the piece back onto its feet starts nothing', () => {
  const texts = [TEXTS[0], TEXTS[1], 'Turn the cabinet over and stand it on its feet.', TEXTS[3]];
  assert.equal(cabinet(texts, [turned]).groups[0].from, undefined);
});
