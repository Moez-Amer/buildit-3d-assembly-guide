// Big steps in small pieces. A manual step that puts many parts in many places is shown as sub-steps, one action
// each: turning the piece, one kind of fitting at a time, the boards, a fitting with its own screws, tightening the
// cam locks. The split and its words come from the guide alone (no AI), so a sub-step never says more than the guide.
import { PANEL, isBoard, inBox } from './guide.js';
import { FAMILIES } from './fittings.js';

// these go into a board before it is joined to the others; everything else is fitted after the boards are in place
const BEFORE = new Set(['dowel', 'cam_screw', 'cam_lock', 'shelf_pin']);
export const FASTENER = new Set(['screw', 'bolt', 'allen_bolt', 'nail']);
const KIND_NOUN = { dowel: 'dowel', cam_screw: 'cam screw', cam_lock: 'cam lock', nail: 'nail', shelf_pin: 'shelf pin', screw: 'screw',
  bolt: 'bolt', allen_bolt: 'Allen bolt', washer: 'washer', nut: 'nut', bracket: 'bracket', knob: 'knob', foot: 'foot', cap: 'cap',
  ...Object.fromEntries(Object.entries(FAMILIES).map(([kind, f]) => [kind, f.noun || f.label])) };
// what you do with one kind of part, and the word before the place it goes
const VERB = { dowel: ['Tap', 'into'], cam_screw: ['Screw', 'into'], cam_lock: ['Press', 'into'], shelf_pin: ['Push', 'into'],
  nail: ['Hammer', 'into'], screw: ['Screw', 'into'], bolt: ['Screw', 'into'], allen_bolt: ['Screw', 'into'],
  cap: ['Press', 'onto'], knob: ['Screw', 'onto'], washer: ['Put', 'onto'], nut: ['Put', 'onto'],
  ...Object.fromEntries(Object.keys(FAMILIES).map(kind => [kind, ['Screw', 'onto']])) };
const KEEP_CAPS = /^(Allen|Euro|Phillips|Torx|Pozidriv|Confirmat)\b/;
const SIDE = { '+z': 'front', '-z': 'back', '+x': 'right', '-x': 'left' };
// a step is split when it has at least this many separate actions, or two actions with this many pieces between them
const MIN_UNITS = 3, MIN_PIECES = 8;

const byId = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
const list = xs => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
function plural(s) {
  return s.replace(/(\w+)$/, w => /foot$/i.test(w) ? w.replace(/foot$/i, 'feet') : /(half|shelf|leaf)$/i.test(w) ? w.slice(0, -1) + 'ves' : /(s|x|z|ch|sh)$/i.test(w) ? w + 'es'
    : /[^aeiou]y$/i.test(w) ? w.slice(0, -1) + 'ies' : w + 's');
}
/** "cam locks", "drawer runners", "block feet": from the part's own name when it is short and plain (sizes and notes
 *  left out), else from its kind, else the part's number ("parts 104"). */
export function nounOf(part, n, id = '') {
  let base = String(part?.name || '').split(/[(,]| for | with /i)[0].replace(/\s+\S*\d.*$/, '').trim();
  if (!/^[A-Za-z][A-Za-z-]*( [A-Za-z][A-Za-z-]*){0,3}$/.test(base)) base = KIND_NOUN[part?.kind] || '';
  if (!base) return `${n === 1 ? 'part' : 'parts'}${id ? ` ${id}` : ''}`;
  if (/^[A-Z][a-z]/.test(base) && !KEEP_CAPS.test(base)) base = base[0].toLowerCase() + base.slice(1);
  return n === 1 ? base : plural(base);
}

/**
 * Split one step. items says what happens in it, as the 3D view shows it:
 *   boards:   [{key, part, rigid?: group key, angle?: degrees turned, down?/from?: side facing the floor after/before
 *              ("-y" = standing, "-z" = on its back), slide?: side it slides in from ("+z" = front)}]
 *   hardware: [{key, part, parent (board key), parentPart, dir, on?: key of the fitting or screw it belongs to}]
 *   turning:  [{key, part}] (cam locks tightened in this step)
 * Returns the sub-steps in order: [{boards, hardware, turning (keys), title, short, need: [[id, n]]}]. A small step
 * comes back whole, as one entry with title null.
 */
export function splitStep(guide, step, items) {
  const P = guide.parts, boards = items.boards || [], hardware = items.hardware || [], turning = items.turning || [];
  const whole = [{ boards: boards.map(b => b.key), hardware: hardware.map(h => h.key), turning: turning.map(t => t.key), title: null, short: null, need: null }];
  const needAt = id => { const i = (step?.need || []).findIndex(([n]) => n === id); return i < 0 ? 999 : i; };
  const units = new Map();
  const unit = (id, phase, rank, make) => {
    if (!units.has(id)) units.set(id, { id, phase, rank, seq: units.size, boards: [], hardware: [], turning: [], ...make });
    return units.get(id);
  };
  // fittings that are drawn as boards (a runner, a foot block) come in with their own screws
  const fitBoard = new Map(boards.filter(b => !b.rigid && P[b.part]?.kind === PANEL && P[b.part].fitting).map(b => [b.key, b]));
  for (const b of boards) {
    if (b.rigid) unit('rigid', 0, 0, { type: 'rigid' }).boards.push(b);
    else if (fitBoard.has(b.key)) unit(`fit ${b.part}`, 3, needAt(b.part), { type: 'fit', part: b.part }).boards.push(b);
    else unit('boards', 2, 0, { type: 'boards' }).boards.push(b);
  }
  // a washer goes with its screw, a screw with the fitting it holds, if that comes in this step too
  const hwBy = new Map(hardware.map(h => [h.key, h]));
  const rootOf = h => { let x = h; for (let i = 0; i < 5 && x.on && hwBy.has(x.on); i++) x = hwBy.get(x.on); return x; };
  for (const h of hardware) {
    const r = rootOf(h), fb = fitBoard.get(r.parent);
    const u = fb ? units.get(`fit ${fb.part}`)
      : unit(`hw ${r.part}`, BEFORE.has(P[r.part]?.kind) ? 1 : 3, needAt(r.part), { type: 'hw', part: r.part });
    u.hardware.push(h);
  }
  if (turning.length) unit('turn', 4, 0, { type: 'turn' }).turning.push(...turning);

  const all = [...units.values()].sort((a, b) => a.phase - b.phase || a.rank - b.rank || a.seq - b.seq);
  const pieces = new Set(boards.filter(b => b.rigid).map(b => b.rigid)).size + boards.filter(b => !b.rigid).length + hardware.length + turning.length;
  if (all.length < 2 || (all.length < MIN_UNITS && pieces < MIN_PIECES)) return whole;

  const out = all.map(u => ({ boards: u.boards.map(b => b.key), hardware: u.hardware.map(h => h.key), turning: u.turning.map(t => t.key),
    ...words(guide, u, step), need: needOf(P, u, needAt) }));
  // parts the step asks for that no sub-step places (the board being worked on, a tool): shown with the first one
  const shown = new Set(out.flatMap(u => u.need.map(([id]) => id)));
  const rest = (step?.need || []).filter(([id, n]) => !shown.has(id) && n > 0 && P[id] && inBox(P[id]));
  out[0].need = [...rest, ...out[0].need];
  return out;
}

// the parts one sub-step takes: boards first, then its main fitting, then the rest in the order the step lists them
function needOf(P, u, needAt) {
  const count = new Map();
  const add = id => P[id] && inBox(P[id]) && count.set(id, (count.get(id) || 0) + 1);
  if (u.type !== 'rigid') u.boards.forEach(b => add(b.part)); // turning the piece takes no new parts
  u.hardware.forEach(h => add(h.part));
  const rank = id => (isBoard(P[id]) ? 0 : id === u.part ? 1 : 2);
  return [...count].sort(([a], [b]) => rank(a) - rank(b) || (rank(a) ? needAt(a) - needAt(b) : 0) || byId(a, b));
}

// "board 1", "both boards 9", "boards 5, 6 and 7", "the cabinet": the boards by the numbers the manual gives them
function placesOf(P, keyed) {
  const byPart = new Map();
  for (const { key, part } of keyed) { if (!byPart.has(part)) byPart.set(part, new Set()); byPart.get(part).add(key); }
  const boards = [...byPart.keys()].filter(id => P[id]?.kind === PANEL && inBox(P[id]) && !P[id].fitting).sort(byId);
  const others = [...byPart.keys()].filter(id => !boards.includes(id));
  const out = [];
  if (boards.length === 1) { const n = byPart.get(boards[0]).size; out.push(n === 1 ? `board ${boards[0]}` : n === 2 ? `both boards ${boards[0]}` : `all ${n} boards ${boards[0]}`); }
  else if (boards.length > 1 && boards.length <= 4) out.push(`boards ${list(boards)}`);
  else if (boards.length) out.push(`${boards.reduce((n, id) => n + byPart.get(id).size, 0)} boards`);
  for (const id of others) { const n = byPart.get(id).size; out.push(n === 1 ? `the ${nounOf(P[id], 1, id)}` : `the ${n} ${nounOf(P[id], n, id)}`); }
  return { text: list(out), count: [...byPart.values()].reduce((n, s) => n + s.size, 0), plain: !others.length };
}

// face or edge of a plain board, from the way the hole faces and the board's thinnest side
function faceOf(P, h) {
  const p = P[h.parentPart];
  if (!p || p.kind !== PANEL || p.shape || !p.size_mm || !/^[+-][xyz]$/.test(h.dir || '')) return null;
  const s = p.size_mm, thin = s.indexOf(Math.min(...s));
  return 'xyz'.indexOf(h.dir[1]) === thin ? 'face' : 'edge';
}

function words(guide, u, step) {
  const P = guide.parts;
  if (u.type === 'turn') {
    const id = u.turning[0].part, n = u.turning.length;
    return { title: `Tighten ${n} ${nounOf(P[id], n, id)}: half a turn clockwise`, short: `tighten the ${nounOf(P[id], 2, id)}` };
  }
  if (u.type === 'rigid') {
    const groups = new Set(u.boards.map(b => b.rigid)).size, b = u.boards[0];
    const it = groups > 1 ? 'them' : 'it', its = groups > 1 ? 'their' : 'its';
    let title;
    if (b.angle < 20) title = b.slide === '+y' ? `Lower ${it} into place from above` : b.slide ? `Slide ${it} in from the ${SIDE[b.slide]}` : `Move ${it} into place`;
    else if (b.angle >= 150) title = `Turn ${it} over`;
    else title = { '-y': `Stand ${it} up`, '+y': `Turn ${it} upside down`, '-z': `Lay ${it} on ${its} back`, '+z': `Lay ${it} on ${its} front` }[b.down] || `Lay ${it} on ${its} side`;
    return { title, short: title[0].toLowerCase() + title.slice(1) };
  }
  if (u.type === 'boards') {
    const where = placesOf(P, u.boards), slides = new Set(u.boards.map(b => b.slide || ''));
    const sl = slides.size === 1 ? [...slides][0] : '';
    const title = sl === '+y' ? `Lower ${where.text} into place from above` : sl ? `Slide ${where.text} in from the ${SIDE[sl]}` : `Put ${where.text} in place`;
    return { title, short: where.text };
  }
  // fittings: the main part, and what comes with it (screws on a fitting, washers under screws)
  const main = u.type === 'fit' ? u.boards : u.hardware.filter(h => h.part === u.part);
  const extra = u.hardware.filter(h => !main.includes(h));
  const n = main.length, part = P[u.part] || {}, noun = nounOf(part, n, u.part);
  const withs = [...new Set(extra.map(h => h.part))].map(id => { const m = extra.filter(h => h.part === id).length; return `${m} ${nounOf(P[id], m, id)}`; });
  const withText = withs.length ? ` with ${list(withs)}` : '';
  if (u.type === 'fit') return { title: `Fit ${n} ${noun}${withText}`, short: nounOf(part, 2, u.part) };
  let [verb, prep] = VERB[part.kind] || ['Fit', 'to'];
  // dowels are tapped in where the manual says so (with a hammer), else pushed in by hand
  if (part.kind === 'dowel' && !/\btap(s|ped|ping)?\b|hammer/i.test(`${step?.title || ''} ${step?.text || ''} ${step?.tip || ''}`)) verb = 'Push';
  const where = placesOf(P, main.map(h => ({ key: h.parent, part: h.parentPart })));
  let place = where.text;
  if (prep === 'into' && where.plain) {
    const sides = new Set(main.map(h => faceOf(P, h)));
    if (sides.size === 1 && !sides.has(null)) {
      const side = [...sides][0], dirs = new Set(main.map(h => `${h.parent}${h.dir}`)).size;
      place = side === 'face' && where.count === 1 && dirs === 2 ? `both faces of ${where.text}`
        : `the ${side}${where.count > 1 || dirs > 1 ? 's' : ''} of ${where.text}`;
    }
  }
  return { title: `${verb} ${n} ${noun} ${prep} ${place}${withText}`, short: nounOf(part, 2, u.part) };
}
