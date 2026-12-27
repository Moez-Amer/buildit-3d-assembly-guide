// Read aloud: plays the recording saved with the guide when there is one (scripts/voice.mjs), else speaks with the voices
// built into the browser (speechSynthesis; free, works offline).
// Some browser voices are online ones that send the text to their maker's servers. They are never used without asking.
import { pickVoice } from './speech.js';

const KEY = 'bi-read', ONLINE = 'bi-read-online';

/**
 * store: {get, set}; onChange is called whenever `state` changes:
 *   on (the person's choice, remembered), speaking,
 *   problem: null | "online" (only an online voice; ask first) | "none" (no voice for this language).
 */
export function createReader({ synth = globalThis.speechSynthesis, Utterance = globalThis.SpeechSynthesisUtterance, store, onChange = () => {}, locale = globalThis.navigator?.language, player = globalThis.Audio ? new Audio() : null } = {}) {
  const supported = !!(synth && Utterance);
  const state = { on: supported && store.get(KEY) === '1', speaking: false, problem: null };
  let run = 0, timers = [], live = null; // live: the utterance being spoken (kept, or Chrome may drop its events)
  let waiting = null;                    // said before the first tap: browsers stay silent until then
  const set = o => { if (Object.entries(o).some(([k, v]) => state[k] !== v)) { Object.assign(state, o); onChange(state); } };
  const later = (f, ms) => { timers.push(setTimeout(f, ms)); };
  const voices = () => { try { return synth.getVoices() || []; } catch { return []; } };
  if (supported) voices(); // starts loading them in some browsers

  function stop() {
    run++; timers.forEach(clearTimeout); timers = []; waiting = null; live = null;
    if (supported && (synth.speaking || synth.pending)) synth.cancel();
    if (player && !player.paused) player.pause();
    set({ speaking: false });
  }

  /** Speak a list of short texts, one after the other. Whatever was being said stops. clip: address of a recording of
   *  these texts, or a promise of one while it is still being looked up (nothing is said until then); if there is none
   *  or it cannot be played, the device's voice says them. */
  function say(lines, lang = 'en', clip = null) {
    if (!supported) return;
    if (clip && typeof clip.then === 'function') {
      stop();
      const me = run, go = c => { if (me === run) say(lines, lang, c || null); };
      waiting = { lines, lang, clip };
      clip.then(go, () => go(null));
      return;
    }
    if (clip && player && lines.length) return play(lines, lang, clip);
    const busy = synth.speaking || synth.pending;
    stop();
    if (!lines.length) return;
    const me = run, now = () => me === run;
    waiting = { lines, lang };
    const speak = voice => {
      let i = 0;
      const next = () => {
        if (!now()) return;
        if (i >= lines.length) { live = null; return set({ speaking: false }); }
        const text = lines[i++], u = new Utterance(text);
        u.voice = voice; u.lang = voice.lang; u.rate = 0.95;
        let over = false;
        const done = () => { if (!over) { over = true; next(); } };
        u.onstart = () => { if (now()) { live = u; waiting = null; set({ speaking: true }); } };
        u.onend = done;
        u.onerror = e => {
          if (!now()) return;
          if (e.error === 'not-allowed') { over = true; live = null; set({ speaking: false }); } // no tap yet: `waiting` keeps it
          else if (e.error !== 'canceled' && e.error !== 'interrupted') done();
        };
        live = u; synth.speak(u);
        // nothing started: the browser wants a tap first, and the next one says it (see tapped)
        if (waiting) later(() => { if (now() && waiting) live = null; }, 1500);
        // an "end" that never comes must not leave the button on "Stop"
        later(() => { if (now() && live === u && !over) { over = true; synth.cancel(); later(next, 80); } }, 6000 + text.length * 160);
      };
      // some browsers swallow a text that follows a cancel at once; the first one must go out inside the tap itself
      if (busy) later(next, 80); else next();
    };
    const refuse = problem => { waiting = null; remember(false); set({ on: false, problem }); };
    const choose = last => {
      if (!now()) return true;
      const v = pickVoice(voices(), lang, locale);
      if (!v && !last) return false;
      if (!v) refuse('none');
      else if (v.online && store.get(ONLINE) !== '1') refuse('online');
      else { set({ problem: null }); speak(v.voice); }
      return true;
    };
    if (choose(false)) return;
    // The voice list can come late. An empty utterance inside the tap keeps the right to speak on iPhones.
    try { const u = new Utterance(''); u.volume = 0; synth.speak(u); } catch { /* not needed everywhere */ }
    for (let t = 150; t < 2500; t += 150) later(() => { if (now() && !state.speaking && waiting && !live) choose(t + 150 >= 2500); }, t);
  }

  function play(lines, lang, clip) {
    stop();
    const me = run, now = () => me === run, speak = () => { if (now()) say(lines, lang); };
    waiting = { lines, lang, clip }; set({ problem: null });
    player.onended = () => { if (now()) set({ speaking: false }); };
    player.onerror = speak;
    player.src = clip;
    player.play().then(() => { if (now()) { waiting = null; set({ speaking: true }); } },
      e => { if (e?.name !== 'NotAllowedError' && e?.name !== 'AbortError') speak(); }); // not allowed: `waiting` keeps it until the first tap
  }

  const remember = v => store.set(KEY, v ? '1' : '0');
  return {
    supported, state, say, stop,
    /** The person turns it on (then call say) or off. Off also takes back a yes to an online voice. */
    turn(v) { remember(v); if (!v) { store.set(ONLINE, '0'); stop(); } set({ on: v, problem: null }); },
    /** The answer to "only an online voice": yes = use it from now on. */
    allowOnline(yes) { store.set(ONLINE, yes ? '1' : '0'); remember(yes); set({ on: yes, problem: null }); },
    /** Call on every tap: says what could not be said before the first one. */
    tapped() { if (waiting && !live && !state.speaking && state.on) { const w = waiting; say(w.lines, w.lang, w.clip); } },
  };
}
