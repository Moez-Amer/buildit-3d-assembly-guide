import test from 'node:test';
import assert from 'node:assert/strict';
import { sayText, sayId, stepSpeech, chunks, pickVoice } from '../web/src/speech.js';

const guide = { parts: {
  1: { name: 'Left side panel', kind: 'panel' }, 101: { name: 'Wooden dowel', kind: 'dowel' }, C7: { name: 'Cam lock 16 mm', kind: 'cam_lock' },
  B1: { name: 'Hex socket screw 5 x 40 mm', kind: 'allen_bolt' }, B2: { name: 'Hex socket screw 7 x 70 mm', kind: 'allen_bolt' },
  10069953: { name: 'Screw', kind: 'screw' }, 110630: { name: 'Cam', kind: 'cam_lock' }, 220630: { name: 'Pin', kind: 'other' }, 'N2-CL': { name: 'Runner', kind: 'other' },
}, steps: [] };

test('units and signs are spoken as words', () => {
  const say = (s, lang) => sayText(s, guide, lang);
  assert.equal(say('Use 8 x 30 mm dowels.'), 'Use 8 by 30 millimetre dowels.');
  assert.equal(say('Leave 1 mm at the top and 3.5 mm (1/8 inch) below.'), 'Leave 1 millimetre at the top and 3.5 millimetres, 1 eighth of an inch, below.');
  assert.equal(say('Set it 37 mm from the edge. Max. 15 kg.'), 'Set it 37 millimetres from the edge. maximum 15 kilograms.');
  assert.equal(say('It is 20 cm.'), 'It is 20 centimetres.');
  assert.equal(say('Turn 90° & wait 20–30 min.'), 'Turn 90 degrees and wait 20 to 30 minutes.');
  assert.equal(say('Take 4× screws / bolts → rail.'), 'Take 4 screws or bolts, to rail.');
  assert.equal(say('Bohre Ø 8 mm, ca. 20 mm tief.', 'de'), 'Bohre Durchmesser 8 Millimeter, etwa 20 Millimeter tief.');
});

test('no web addresses, no long codes', () => {
  assert.equal(sayText('Scan https://example.com/x?y=1 for help.', guide), 'Scan for help.');
  assert.equal(sayText('Fasten it with screw 10069953 and lock C7.', guide), 'Fasten it with screw 9 9 5 3 and lock C 7.');
  // two parts end the same: the whole number, digit by digit
  assert.equal(sayText('Press in 110630.', guide), 'Press in 1 1 0 6 3 0.');
});

test('part numbers after a name', () => {
  assert.equal(sayId('1', guide), 'board 1');
  assert.equal(sayId('101', guide), 'part 101');
  assert.equal(sayId('C7', guide), 'part C 7');
  assert.equal(sayId('10069953', guide), 'part ending in 9 9 5 3');
  assert.equal(sayId('N2-CL', guide), 'part N 2 C L');
});

test('a step: what to do, what to take, what to watch, what is dangerous', () => {
  assert.deepEqual(stepSpeech(guide, { step: { n: 2, title: 'Prepare the side' }, action: 'Tap 4 wooden dowels into board 1', parts: [['1', 1], ['101', 4]],
    tools: ['Hammer'], notes: ['Do not tighten yet.'], warn: 'Use two people', doubt: true }),
  ['Step 2.', 'Prepare the side.', 'Tap 4 wooden dowels into board 1.', 'Take the left side panel, board 1; 4 wooden dowels, part 101.', 'Tools: Hammer.',
    'Do not tighten yet.', 'Careful.', 'Use two people.', 'The three D view may be wrong here.', 'Follow the paper manual if they differ.']);
  // the step's own title is not said twice, and two screws of one name are told apart by their size
  assert.deepEqual(stepSpeech(guide, { step: { n: 3, title: 'Fit it' }, action: 'Fit it', parts: [['B2', 1]] }),
    ['Step 3.', 'Fit it.', 'Take the hex socket screw, 7 by 70 millimetres, part B 2.']);
  assert.deepEqual(stepSpeech(guide, { action: 'Join all', parts: ['1', '101', 'C7', 'B1', 'B2', '110630'].map(id => [id, 1]) })[1], 'Take the 6 kinds of parts shown on the screen.');
});

test('long sentences are cut so that a browser does not stop in the middle', () => {
  const long = `Lay the panel down, ${'then slide the thin sheet into its groove, '.repeat(9)}and stop.`;
  const out = chunks([long]);
  assert.ok(out.length > 2 && out.every(s => s.length <= 171));
  assert.equal(out.join(' '), long);
  assert.ok(chunks(['x'.repeat(500)]).length > 1);
});

test('the voice: on the device first, right language, never a joke voice', () => {
  const v = (name, lang, localService, def) => ({ name, lang, localService, default: !!def });
  const pick = (...a) => pickVoice(...a);
  assert.equal(pick([v('Google', 'en-GB', false, true), v('Daniel', 'en-GB', true)], 'en').voice.name, 'Daniel');
  assert.equal(pick([v('Zarvox', 'en-US', true, true), v('Daniel', 'en_GB', true)], 'en', 'en-GB').voice.name, 'Daniel');
  assert.equal(pick([v('Anna', 'de-DE', true), v('Daniel', 'en-GB', true)], 'de').voice.name, 'Anna');
  assert.deepEqual(pick([v('Google', 'en-GB', false)], 'en').online, true);
  assert.equal(pick([v('Anna', 'de-DE', true)], 'en'), null);
});
