import test from 'node:test';
import assert from 'node:assert/strict';
import { createReader } from '../web/src/readaloud.js';

// a stand-in for the browser's speechSynthesis; blocked = silent until the first tap
function setup({ voices, saved = {}, blocked = false, lateMs = 0 }) {
  const said = [], kept = new Map(Object.entries(saved)), start = Date.now(); let cur = null;
  const env = { said, kept, blocked, hold: false };
  const synth = {
    pending: false, get speaking() { return !!cur; },
    getVoices: () => (Date.now() - start >= lateMs ? voices : []),
    speak(u) {
      if (env.blocked) return void setTimeout(() => u.onerror?.({ error: 'not-allowed' }), 1);
      cur = u;
      setTimeout(() => { if (cur !== u) return; if (u.text) said.push([u.text, u.voice?.name]); u.onstart?.(); if (!env.hold) setTimeout(() => { if (cur === u) { cur = null; u.onend?.(); } }, 2); }, 1);
    },
    cancel() { const u = cur; cur = null; u?.onerror?.({ error: 'canceled' }); },
  };
  env.synth = synth;
  env.reader = createReader({ synth, Utterance: class { constructor(t) { this.text = t; } }, store: { get: k => kept.get(k) ?? null, set: (k, v) => kept.set(k, String(v)) }, locale: 'en-GB' });
  return env;
}
const local = [{ name: 'Daniel', lang: 'en-GB', localService: true }], online = [{ name: 'Cloud', lang: 'en-GB', localService: false }];
const wait = ms => new Promise(r => setTimeout(r, ms));

test('speaks in order with a voice of the device, and remembers the choice', async () => {
  const e = setup({ voices: [...online, ...local] });
  e.reader.turn(true); e.reader.say(['One.', 'Two.']); await wait(40);
  assert.deepEqual(e.said, [['One.', 'Daniel'], ['Two.', 'Daniel']]);
  assert.equal(e.kept.get('bi-read'), '1');
  assert.equal(e.reader.state.speaking, false);
});

test('a new step replaces what is being said, stop is silent', async () => {
  const e = setup({ voices: local }); e.hold = true;
  e.reader.turn(true); e.reader.say(['One.', 'Two.']); await wait(20);
  assert.equal(e.reader.state.speaking, true);
  e.reader.say(['Three.']); await wait(140);
  assert.deepEqual(e.said.map(x => x[0]), ['One.', 'Three.']);
  e.reader.stop(); assert.equal(e.reader.state.speaking, false); assert.equal(e.synth.speaking, false);
});

test('an online voice is used only after a yes, and "off" takes the yes back', async () => {
  const e = setup({ voices: online });
  e.reader.turn(true); e.reader.say(['One.']); await wait(20);
  assert.deepEqual(e.said, []); assert.equal(e.reader.state.problem, 'online'); assert.equal(e.reader.state.on, false);
  e.reader.allowOnline(true); e.reader.say(['One.']); await wait(20);
  assert.deepEqual(e.said, [['One.', 'Cloud']]);
  e.reader.turn(false); e.reader.turn(true); e.reader.say(['Two.']); await wait(20);
  assert.equal(e.said.length, 1); assert.equal(e.reader.state.problem, 'online');
});

test('voices that load late, and a browser that wants a tap first', async () => {
  const late = setup({ voices: local, lateMs: 200 });
  late.reader.turn(true); late.reader.say(['One.']); await wait(450);
  assert.deepEqual(late.said, [['One.', 'Daniel']]);
  const tap = setup({ voices: local, saved: { 'bi-read': '1' }, blocked: true });
  assert.equal(tap.reader.state.on, true);
  tap.reader.say(['One.']); await wait(20); assert.deepEqual(tap.said, []);
  tap.blocked = false; tap.reader.tapped(); await wait(20);
  assert.deepEqual(tap.said, [['One.', 'Daniel']]);
  tap.reader.tapped(); await wait(20); assert.equal(tap.said.length, 1);
});

test('no speech in the browser: not supported, and nothing breaks', () => {
  const r = createReader({ synth: null, Utterance: null, store: { get: () => '1', set() {} } });
  assert.equal(r.supported, false); assert.equal(r.state.on, false); r.say(['One.']); r.stop();
});
