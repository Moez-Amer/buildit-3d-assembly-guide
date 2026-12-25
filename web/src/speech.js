// The words that are read aloud: natural sentences made from the guide, with sizes and part numbers written out the way
// a person says them. No browser calls here (those are in readaloud.js), so the tests can check every word.
import { PANEL, isBoard } from './guide.js';
import { nounOf } from './substeps.js';
import { sentences } from './notes.js';

const SAY = {
  en: { units: { mm: ['millimetre', 'millimetres'], cm: ['centimetre', 'centimetres'], m: ['metre', 'metres'], kg: ['kilogram', 'kilograms'], g: ['gram', 'grams'], min: ['minute', 'minutes'], '°': ['degree', 'degrees'], '"': ['inch', 'inches'] },
    by: 'by', to: 'to', and: 'and', or: 'or', about: 'about', diameter: 'diameter', max: 'maximum', min: 'minimum', number: 'number',
    part: 'part', board: 'board', ending: 'ending in', the: 'the', take: 'Take', many: n => `Take the ${n} kinds of parts shown on the screen.`,
    tools: 'Tools', step: 'Step', careful: 'Careful.', doubt: 'The 3D view may be wrong here. Follow the paper manual if they differ.', threeD: 'three D' },
  de: { units: { mm: ['Millimeter', 'Millimeter'], cm: ['Zentimeter', 'Zentimeter'], m: ['Meter', 'Meter'], kg: ['Kilogramm', 'Kilogramm'], g: ['Gramm', 'Gramm'], min: ['Minute', 'Minuten'], '°': ['Grad', 'Grad'], '"': ['Zoll', 'Zoll'] },
    by: 'mal', to: 'bis', and: 'und', or: 'oder', about: 'etwa', diameter: 'Durchmesser', max: 'maximal', min: 'mindestens', number: 'Nummer',
    part: 'Teil', board: 'Brett', ending: 'mit den letzten Ziffern', the: '', take: 'Nimm', many: n => `Nimm die ${n} Arten von Teilen auf dem Bildschirm.`,
    tools: 'Werkzeug', step: 'Schritt', careful: 'Achtung.', doubt: 'Die 3D-Ansicht kann hier falsch sein. Im Zweifel gilt die Papieranleitung.', threeD: 'drei D' },
};
const AFTER_UNIT = /^ (?:about|above|across|and|apart|as|at|away|before|behind|below|between|by|deep|each|for|from|high|in|inside|into|is|long|of|off|on|or|over|past|so|square|tall|thick|to|under|until|wide|with)\b/;
const words = lang => SAY[lang] || SAY.en;
const reEsc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// "C7" as "C 7", "DL" as "D L", "21L" as "21 L": letters one by one, a short number as a number
const spell = id => String(id).split(/[^A-Za-z0-9]+/).filter(Boolean).map(w => (/^(?:[a-z]{3,}|[A-Za-z]{4,})$/.test(w) ? w
  : w.toUpperCase().replace(/([A-Z])(?=[A-Z0-9])/g, '$1 ').replace(/(\d)(?=[A-Z])/g, '$1 '))).join(' ');
/** The last four digits of a long part number, spoken one by one, when no other part of the guide ends the same; else all. */
function digits(id, ids) {
  const end = id.slice(-4), only = ids.filter(x => /^\d{5,}$/.test(x) && x.endsWith(end)).length < 2;
  return { short: only, text: [...(only ? end : id)].join(' ') };
}
/** A part number as it is said after a name: "board 1", "part C 7", "part 101", "part ending in 0 3 5 0". */
export function sayId(id, guide, lang = 'en') {
  const W = words(lang), s = String(id), p = guide?.parts?.[id], kind = p && isBoard(p) ? W.board : W.part;
  if (!/^\d{5,}$/.test(s)) return `${kind} ${spell(s)}`;
  const d = digits(s, Object.keys(guide?.parts || {}));
  return `${kind} ${d.short ? `${W.ending} ` : ''}${d.text}`;
}

/** A text as it is spoken: units, signs and part numbers in words, no web addresses. */
export function sayText(text, guide, lang = 'en') {
  const W = words(lang), ids = Object.keys(guide?.parts || {});
  let t = ` ${String(text || '')} `;
  // a bare number in brackets after a name, "both front rails (9)", is said as "board 9"
  for (const id of ids) t = t.replace(new RegExp(`\\(${reEsc(id)}\\)`, 'g'), () => `(${sayId(id, guide, lang)})`);
  t = t.replace(/\b(?:https?:\/\/|www\.)\S+/gi, '').replace(/\S+@\S+\.\S+/g, '');
  // part numbers in the text: long ones by their last digits, codes letter by letter. Plain letters and small numbers
  // ("board 4", "screw A") are said as they stand.
  for (const id of ids.filter(x => /^\d{5,}$/.test(x) || (x.length > 1 && x.length < 7 && /^[A-Za-z]*\d*[A-Za-z]*$/.test(x) && /[A-Z]|\d[a-z]|[a-z]\d/.test(x))).sort((a, b) => b.length - a.length)) {
    t = t.replace(new RegExp(`(?<![\\w-])${reEsc(id)}(?![\\w-])`, 'g'), () => (/^\d+$/.test(id) ? digits(id, ids).text : spell(id)));
  }
  // "3/8 inch" as "3 eighths of an inch"
  if (lang === 'en') t = t.replace(/\b(\d)\/(2|4|8|16)(?:\s?(?:inch(?:es)?\b|in\b|"))/g, (_, n, d) => `${n} ${{ 2: 'half', 4: 'quarter', 8: 'eighth', 16: 'sixteenth' }[d]}${n === '1' ? '' : 's'} of an inch`);
  const num = '(\\d+(?:[.,]\\d+)?)';
  t = t.replace(/[Ø⌀]\s*(?=\d)/g, ` ${W.diameter} `)
    .replace(/(\d)\s*[×x*]\s*(?=\d)/g, `$1 ${W.by} `).replace(/(\d)\s*[×x](?=\s*[^\W\d])/g, '$1').replace(/×/g, ` ${W.by} `)
    .replace(/(?<![\d–-])(\d{1,4}(?:[.,]\d+)?)\s?[–-]\s?(?=\d{1,4}(?![\d–-]))/g, `$1 ${W.to} `)
    .replace(new RegExp(`${num}\\s?(mm|cm|kg|m|g|min|°|")(?![\\w²³])\\.?(?=(\\s+\\S+)?)`, 'g'), (all, n, u, after) => {
      const [one, more] = W.units[u];
      // "a 5 millimetre bit", but "5 millimetres from the edge"
      const naming = lang === 'en' && !all.endsWith('.') && /^ [a-z]/.test(after || '') && !AFTER_UNIT.test(after);
      return `${n} ${n === '1' || naming ? one : more}${all.endsWith('.') && !/^\s+[a-zäöü(]/.test(after || '') ? '.' : ''}`;
    })
    .replace(/\be\.g\.\s*/gi, 'for example ').replace(/\bi\.e\.\s*/gi, 'that is ').replace(/\bz\.\s?B\.\s*/g, 'zum Beispiel ')
    .replace(/\b(?:approx|ca)\.\s*/gi, `${W.about} `).replace(/~\s*(?=\d)/g, `${W.about} `)
    .replace(/\bmax\b\.?/gi, W.max).replace(/\bmin\b\.(?=\s*\d)/gi, W.min).replace(/\b(?:No|Nr)\.\s*(?=\d)/g, `${W.number} `)
    .replace(/\b3D\b/g, W.threeD)
    .replace(/([^\W\d])\s?\/\s?(?=[^\W\d])/g, `$1 ${W.or} `).replace(/\s*[&+]\s*/g, ` ${W.and} `).replace(/\s*→\s*/g, `, ${W.to} `).replace(/(\w)=(?=\w)/g, '$1 ')
    .replace(/\s*[([]\s*/g, ', ').replace(/\s*[)\]]/g, ',').replace(/\s+[–—]\s+/g, ', ').replace(/["“”„»«*_#|<>{}\\]/g, '');
  return t.replace(/\s+([.,;:!?])/g, '$1').replace(/,(?=\s*[.,;:!?])/g, '').replace(/^[\s,]+/, '').replace(/\s+/g, ' ').trim();
}

// "4 wooden dowels, part 101"; the size too when the guide has another part with the same name
function sayPart(id, n, guide, lang) {
  const P = guide.parts || {}, p = P[id] || {}, W = words(lang);
  const name = lang === 'en' ? nounOf(p, n) : String(p.name || '').split(/[(,]/)[0].trim();
  if (!name || name === 'part' || name === 'parts') return `${n} ${W.part}${n === 1 ? '' : lang === 'en' ? 's' : 'e'} ${sayId(id, guide, lang).replace(/^\S+ /, '')}`;
  const twin = Object.entries(P).some(([x, q]) => x !== id && nounOf(q, 1) === nounOf(p, 1));
  const size = twin && p.kind !== PANEL ? p.d_mm && p.len_mm ? `${p.d_mm} × ${p.len_mm} mm` : (String(p.name).match(/\d+(?:[.,]\d+)?\s*[x×]\s*\d+(?:[.,]\d+)?\s*mm|\d+(?:[.,]\d+)?\s*mm/) || [''])[0] : '';
  // board 1 is "board 1" in the app, whatever its name
  return `${n === 1 && W.the ? W.the : n} ${name}${size ? `, ${size}` : ''}, ${sayId(id, guide, lang)}`;
}

// a browser stops a long utterance after about 15 seconds: each piece is one sentence, cut at a comma when it is long
const LONG = 170;
export function chunks(list) {
  return list.flatMap(s => sentences(s)).flatMap(s => {
    const out = [];
    while (s.length > LONG) {
      let i = Math.max(s.lastIndexOf(', ', LONG), s.lastIndexOf('; ', LONG), s.lastIndexOf(': ', LONG));
      if (i < 40) i = s.lastIndexOf(' ', LONG);
      if (i < 1) i = LONG;
      out.push(s.slice(0, i + 1).trim()); s = s.slice(i + 1).trim();
    }
    return s ? [...out, s] : out;
  }).filter(s => /[\p{L}\p{N}]/u.test(s));
}
const stop = s => (/[.!?:]$/.test(s) ? s : `${s}.`);

/**
 * What is said when a step or sub-step opens, as a list of short utterances.
 * o: {step: {n, title}?, action, parts: [[id, n]], tools: [names], notes: [texts], warn, doubt}
 * step is given only where a new step begins. Order: what to do, what to take, what to watch, what is dangerous.
 */
export function stepSpeech(guide, o, lang = 'en') {
  const W = words(lang), out = [];
  const same = o.step && String(o.step.title).trim() === String(o.action).trim();
  if (o.step) out.push(`${W.step} ${o.step.n}.`);
  if (o.step?.title && !same) out.push(stop(o.step.title));
  if (o.action) out.push(stop(o.action));
  const parts = o.parts || [];
  if (parts.length > 5) out.push(W.many(parts.length));
  else if (parts.length) out.push(`${W.take} ${parts.map(([id, n]) => sayPart(id, n, guide, lang)).join('; ')}.`);
  if (o.tools?.length) out.push(`${W.tools}: ${o.tools.join(', ')}.`);
  (o.notes || []).forEach(t => out.push(stop(t)));
  if (o.warn) out.push(W.careful, stop(o.warn));
  if (o.doubt) out.push(W.doubt);
  // names and texts come from the manual; what this module wrote itself passes through unchanged
  return chunks(out.map(t => sayText(t, guide, lang)));
}

/** The name of the saved recording of a spoken text (server/data/voice/<guide>/<name>.mp3). It comes from the words, so a
 *  text that changes no longer finds its old recording and the device's voice says it. */
export function clipName(lines) {
  const s = lines.join(' ');
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return [b, a].map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

/** Any other text of the app (the parts check, the finished screen) as utterances. */
export const plainSpeech = (list, guide, lang = 'en') => chunks(list.filter(Boolean).map(t => sayText(stop(t), guide, lang)));

// joke and very old robot voices that macOS lists next to the real ones
const ODD = /^(?:albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|fred|good news|hysterical|jester|junior|kathy|organ|pipe organ|princess|ralph|superstar|trinoids|whisper|wobble|zarvox)\b/i;
/**
 * The voice to use for a language: {voice, online}, or null when there is none. A voice that works on the device always
 * wins; online = only voices that send the text to their maker's servers exist, which needs the person's yes first.
 */
export function pickVoice(voices, lang, locale = '') {
  const norm = s => String(s || '').toLowerCase().replace('_', '-');
  const fit = [...(voices || [])].filter(v => norm(v.lang).split('-')[0] === lang);
  const local = fit.filter(v => v.localService === true), from = local.length ? local : fit;
  if (!from.length) return null;
  const score = v => (ODD.test(v.name) ? -20 : 0) + (v.default ? 4 : 0) + (norm(v.lang) === norm(locale) ? 3 : 0)
    + (/premium|enhanced|natural|siri/i.test(v.name) ? 2 : 0) + (/^(?:samantha|daniel|karen|moira|anna|google|microsoft)/i.test(v.name) ? 1 : 0);
  return { voice: from.reduce((a, b) => (score(b) > score(a) ? b : a)), online: !local.length };
}
