// What a person must still be told besides the action line. The step panel shows one short action ("Press 2 cam locks
// into the face of board 2") and folds the manual's text away. Some of that text the action line does not say: which
// way a face points, "do not tighten yet", "check that the diagonals are equal". This module finds those parts of the
// text, word for word, and gives each to the sub-step it is about. It works by leaving out, not by picking: a piece of
// text is folded only when it just says "put these parts in" and the action line says so too; the rest is a note.
import { PANEL } from './guide.js';
import { nounOf } from './substeps.js';

// verbs that only put parts where they belong: the action line, the pictures and the 3D view say the same
const PLACE = 'add|attach|bolt|connect|drop|fasten|fit|fix|get|hammer|hang|hook|insert|install|join|lay|lower|mount|nail|place|position|press|push|put|screw|secure|set|slide|slot|stick|take|tap';
// other verbs an instruction starts with (a sentence is cut only in front of a verb, so each part stands alone)
const OTHER = 'adjust|align|apply|bend|bring|centre|center|check|clip|close|drill|extend|flip|fold|guide|hold|keep|leave|lift|lock|loosen|make|mark|match|measure|move|open|peel|pull|remove|repeat|rest|rotate|seat|slacken|stand|start|support|test|tighten|tilt|turn|twist|undo|unfold|use|wipe';
const PLACING = new RegExp(`^(?:now |then |carefully |next )?(?:${PLACE})\\b`, 'i');
const STARTS = new RegExp(`^(?:now |then |carefully |next )?(?:${PLACE}|${OTHER})\\b`, 'i');
const NOT = /\b(?:do not|don['’]t|never|must not|cannot|can['’]t|without)\b/i;
// after "and" a verb must be followed by its object, so that "bolts and screw caps" is not cut
const CUT = new RegExp(`(?:[;,]\\s*(?:and then |then |and )?|\\s+and then\\s+|\\s+then\\s+|\\s+and\\s+)(?=(?:${PLACE}|${OTHER})\\s+(?:the|a|an|its|their|this|these|each|every|both|all|any|one|two|three|four|five|six|seven|eight|nine|ten|twelve|\\d+|in|on|to|into|onto|down|up|over|back|out|that|until|board|boards|panel|panels)\\b)`, 'gi');

/** The sentences of a text. Points inside numbers, sizes and short forms ("approx. 5 mm") do not end one. */
export function sentences(text) {
  return String(text || '').replace(/\s+/g, ' ').trim()
    .split(/(?<=[.!?]["”)]?)(?<!\b(?:e\.g|i\.e|approx|incl|max|min|no|nr|fig|ca|z\.B|bzw|ggf|St|Art)\.)\s+(?=["“(]?[A-ZÄÖÜ0-9])/).filter(Boolean);
}

// a sentence that means nothing without the one before it: "If it does not, turn the front around", "Press each one down".
// A question stays with its answer.
const LEANS = new RegExp(`^(?:it|they|this|these|that|those|otherwise|one|both|if (?:it|they|not|so)|(?:${PLACE}|${OTHER}) (?:it|them|each one|both|one))\\b(?! (?:board|panel|side|end|rail|door|drawer|hinge|runner|long|short)s?\\b)`, 'i');
function together(list) {
  const out = [];
  for (const s of list) if (out.length && (LEANS.test(s) || /\?$/.test(out[out.length - 1]))) out[out.length - 1] += ` ${s}`; else out.push(s);
  return out;
}

/** A text in pieces that each stand alone: its sentences, and long ones cut in front of each new instruction ("Lay the
 *  board flat, tap in 4 dowels and drop in 2 cam locks with the arrows up"). A sentence with a condition or a "do not"
 *  stays whole, and one that leans on the sentence before it stays with that one. */
export function pieces(text) {
  return together(sentences(text)).flatMap(s => {
    if (!STARTS.test(s) || NOT.test(s)) return [s];
    const parts = s.split(CUT).map(t => t.trim()).filter(Boolean);
    // "Insert and tighten four locks": one instruction, not two
    if (parts.length < 2 || parts.some(t => t.split(' ').length < 3 || !STARTS.test(t))) return [s];
    return parts.map(t => t[0].toUpperCase() + t.slice(1).replace(/[.;,]?$/, '.'));
  });
}

// what an action line cannot say: what must not happen or must wait, which way round, sizes
const CUES = [
  /\b(?:do not|don['’]t|never|must(?: not)?|not|cannot|avoid|only|yet|until|before|make sure|ensure|check|careful(?:ly)?|leave|later|loosely|loose|by hand|hand[- ]tight|fully|flush|equal|instead|if|when)\b/gi,
  /\b(?:facing|faces? (?:up|down|in|out)\w*|(?:up|down|in|out|back|for)wards?|(?:facing|face|faces|side|end|holes?|edge) (?:up|down)|towards?|away from|pointing|points?|upside down|underside|upright|on (?:its|their|the) (?:back|side|front|face)s?|(?:at|to|toward|towards|near|against|from) the (?:back|front|rear|top|bottom|left|right|wall|middle|centre|center)|mirror(?:ed)?(?: images?)?|opposite|same (?:way|side|edge|direction|height|line)|in line|left|right|level|horizontal(?:ly)?|vertical(?:ly)?|(?:front|rear|back|top|bottom|long|longer|short|shorter|upper|lower|inner|outer|inside|outside|nearest|grooved|smooth|drilled|finished|unfinished|narrow|wide|open|flat|larger?|smaller?|middle|centre|center|roller|bevelled|curved) (?:edges?|ends?|faces?|sides?|holes?|corners?))\b/gi,
  /\b\d+(?:[.,]\d+)?\s?(?:mm|cm|kg|minutes?|hours?|degrees|°)(?!\w)/gi,
];
const low = s => String(s || '').toLowerCase();
/** Whether a piece says one of these things and the action line does not. */
const adds = (piece, title) => CUES.some(re => [...piece.matchAll(re)].some(m => !low(title).includes(low(m[0]))));

/** The language a guide's text is written in: "de" or "en" (the default). */
export function guideLang(guide) {
  const t = ' ' + low((guide?.steps || []).map(s => `${s.title} ${s.text}`).join(' ')).replace(/[^a-zäöüß]+/g, '  ') + ' ';
  const n = re => (t.match(re) || []).length;
  return n(/ (?:der|die|das|den|dem|und|mit|auf|ein|eine|einen|nicht|sie|wird) /g) > n(/ (?:the|and|with|on|of|a|to|it|into|not) /g) ? 'de' : 'en';
}

const reEsc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const BOARD_WORD = '(?:boards?|panels?|sides?|shel(?:f|ves)|tops?|bottoms?|backs?|fronts?|rails?|doors?|dividers?|legs?|frames?|bases?|drawers?|sheets?|parts?|and|,)';
// "Tighten 4 screws in boards 1, 2 and 4": the boards an action line names
const boardsIn = title => [...String(title || '').matchAll(/\bboards? ((?:[\w-]+(?:, | and )?)+)/g)].flatMap(m => m[1].split(/, | and | /));
const GOES = /^(?:now |then |carefully )?(?:turn|tilt|tip|lift|lower|insert|slide|push|place|put|stand|lay|flip|hold|engage|bring)\b/i;
const FITTINGS = /\b(?:screws?|locks?|dowels?|bolts?|caps?|nails?|pins?|heads?|plugs?)\b/;
/** How strongly a piece of text is about one sub-step: its fittings by number or name, then its boards, then its verb. */
function about(piece, sub, P) {
  const t = low(piece), title = low(sub.title); let score = 0, main = true;
  for (const id of new Set([...(sub.need || []).map(([x]) => x), ...boardsIn(sub.title)])) {
    const p = P[id]; if (!p) continue;
    const board = p.kind === PANEL && !p.fitting;
    // the first fitting is what the sub-step is about; screws that come with it are used in other places too
    const full = board ? 2 : main ? 4 : 1.5, byId = board ? 2 : main ? 4 : 3; if (!board) main = false;
    const named = new RegExp(/^\d+$/.test(id) && id.length < 4 ? `\\b${BOARD_WORD}\\s*\\(?${reEsc(id)}\\b` : `(?<![\\w-])${reEsc(id)}(?![\\w-])`).test(piece);
    const noun = nounOf(p, 1), words = noun === 'part' ? [] : noun.split(' ').filter(w => w.length > 2);
    if (named) score = Math.max(score, byId);
    else if (words.length && (t.includes(noun) || t.includes(nounOf(p, 2)))) score = Math.max(score, full);
    else if (words.some(w => new RegExp(`\\b${reEsc(w)}s?\\b`).test(t))) score = Math.max(score, 1);
  }
  const verb = title.split(' ')[0];
  if (verb === 'tighten' && /\b(?:tighten|turn|lock|close)\b/.test(t)) score += 4;
  else if (/^(?:turn|lay|stand|flip)$/.test(verb) && /^(?:turn|lay|stand|flip|rest)\b(?!.*\b(?:screws?|locks?|bolts?|heads?)\b)/.test(t)) score += 4;
  // a sub-step that takes no new parts and moves what is built ("Put the 2 drawers in place"): text that names that part
  // is about it; other moving words are, unless they name something of another sub-step
  else if (!(sub.need || []).length && /^(?:put|turn|stand|lay|slide|lower|move) (?!out\b)/.test(title) && !FITTINGS.test(t)) {
    if (/^(?:put|slide|lower|move)\b.*\bdrawers?\b/.test(title) && /\bdrawers?\b/.test(t)) score = Math.max(score, 3.5);
    else if (GOES.test(piece) && !/\([\w-]{1,8}\)/.test(piece)) score = Math.max(score, 1.9);
  }
  else if (score && verb && t.startsWith(verb)) score += .5;
  return score;
}

/**
 * The notes of one step: one list of texts per sub-step, in the manual's order. subs: what viewer.subsOf gives
 * ([{title, need}]); a step that is not split has one entry, or none, and its title may be missing.
 */
export function stepNotes(guide, step, subs) {
  const P = guide.parts || {}, whole = !subs?.length || (subs.length === 1);
  const units = whole ? [{ title: subs?.[0]?.title || step.title, need: subs?.[0]?.need?.length ? subs[0].need : step.need }] : subs;
  // the words above are English: of a text in another language nothing is left out
  const all = guideLang(guide) !== 'en';
  const out = units.map(() => []);
  const place = (text, tip) => {
    let last = -1; const waiting = [];
    const put = (piece, i, score = 0) => {
      const { title } = units[i];
      // Left to the full text: advice that says no "must", and text that only puts in parts the panel shows anyway or
      // repeats the action line ("Turn the 4 cam locks to tighten" under "Tighten 4 cam locks"). An action of its own
      // that the action line leaves out ("Tilt each drawer …") stays.
      const again = PLACING.test(piece) || score >= 4 || low(piece).split(' ')[0] === low(title).split(' ')[0];
      if (all || adds(piece, title) || (!tip && !again)) out[i].push(piece);
    };
    for (const piece of (tip ? together(sentences(text)) : pieces(text))) {
      const sc = units.map(u => about(piece, u, P)), best = Math.max(...sc);
      let at = best >= 3 ? sc.flatMap((x, i) => (x > best - .5 ? [i] : [])) : best > 0 ? [sc[last] === best ? last : sc.indexOf(best)] : [];
      // "insert and tighten the locks, openings facing the back": which way round matters when they go in
      if (at.length > 1 && at.some(i => !/^tighten/i.test(units[i].title))) at = at.filter(i => !/^tighten/i.test(units[i].title));
      if (!at.length) {
        // names nothing of a sub-step ("Lay it flat on a rug"): it goes with what it stands next to
        if (last < 0 && !tip) { waiting.push(piece); continue; }
        at = [Math.max(0, last)];
      }
      waiting.splice(0).forEach(p => put(p, Math.min(...at)));
      at.forEach(i => put(piece, i, sc[i])); last = at[at.length - 1];
    }
    waiting.forEach(p => put(p, 0));
  };
  place(step.text, false); place(step.tip, true);
  return out;
}

/** The sub-step a warning is about (the first one when it names nothing): there it is also read aloud. */
export function warnAt(guide, step, subs) {
  if (!step.warn || !(subs?.length > 1)) return 0;
  const sc = subs.map(u => about(step.warn, u, guide.parts || {}));
  return sc.indexOf(Math.max(...sc));
}
