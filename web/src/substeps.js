// Big steps in small pieces. A manual step is shown as sub-steps, each one action a person can do in one go, in one
// place: turning the piece, one board, one kind of fitting on one board, a fitting with its own screws, tightening the
// cam locks. The split and its words come from the guide alone (no AI), so a sub-step never says more than the guide.
//
// The order: turn the piece; per board the fittings that go in before joining; the boards one at a time, each piece
// (each drawer) with the screws and cam locks that close it before the next one; every other fitting.
// The size: about 8 pieces on up to 4 like boards in one go. A step that would still need more than MAX_SUBS of them is
// cut more coarsely (LEVELS), because forty clicks for one step are worse than one full one.
import { PANEL, isBoard, inBox } from './guide.js';
import { FAMILIES } from './fittings.js';
import { toolType } from './tools.js';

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
const NTH = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
// parts that come fixed to their board: they arrive with it and are nobody's action
const FACTORY = /factory|pre-?\s?(fitted|mounted|assembled|installed)/i;

// pieces: fittings in one go; boards: like boards done in one go, with at most per pieces each; same: identical boards put
// on in one go (REPEAT for four or more that go against the same boards: the rods of a rack, the castors of a chair);
// reach: how far apart (mm) the pieces of one go may be on a built piece; floor: how much floor the loose boards of one go may take up (mm); apart: go over several pieces (drawers) at once
const MAX_SUBS = 10;
const LEVELS = [
  { pieces: 8, boards: 4, per: 3, same: 1, reach: 700, floor: 1600 },
  { pieces: 8, boards: 4, per: 3, same: 2, reach: 1500, floor: 3000 },
  { pieces: 16, boards: 8, per: 8, same: 4, reach: Infinity, apart: true },
  { pieces: Infinity, boards: Infinity, per: Infinity, same: Infinity, reach: Infinity, apart: true },
];
const REPEAT = 3, MAX_TITLE = 60, MAX_SHORT = 26;

const byId = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
const list = xs => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const sum = (xs, f) => xs.reduce((n, x) => n + f(x), 0);
const uniq = xs => [...new Set(xs)];
function plural(s) {
  return s.replace(/(\w+)$/, w => /foot$/i.test(w) ? w.replace(/foot$/i, 'feet') : /(half|shelf|leaf)$/i.test(w) ? w.slice(0, -1) + 'ves' : /(s|x|z|ch|sh)$/i.test(w) ? w + 'es'
    : /[^aeiou]y$/i.test(w) ? w.slice(0, -1) + 'ies' : w + 's');
}
/** "cam locks", "drawer runners", "block feet": from the part's own name when it is short and plain (sizes and notes
 *  left out), else from its kind, else the part's number ("parts 104"). */
export function nounOf(part, n, id = '') {
  let base = String(part?.name || '').replace(/^[A-Z]+\d+\s+/, '').split(/[(,]| for | with | [—–] /i)[0].replace(/\s+\S*\d.*$/, '').replace(/\s+(left|right)$/i, '').trim();
  if (!/^[A-Za-z][A-Za-z-]*( [A-Za-z][A-Za-z-]*){0,3}$/.test(base)) base = KIND_NOUN[part?.kind] || '';
  if (!base) return `${n === 1 ? 'part' : 'parts'}${id ? ` ${id}` : ''}`;
  if (/^[A-Z][a-z]/.test(base) && !KEEP_CAPS.test(base)) base = base[0].toLowerCase() + base.slice(1);
  if (part?.qty > 1 && /[^s]s$/.test(base)) base = base.slice(0, -1); // "Armrests": the name of the pair
  return n === 1 ? base : plural(base);
}
// the same in one or two words, for a title that would be too long: "cam locks", "screws", "roller runners"
function shortNoun(part, n, id) {
  const long = nounOf(part, 1, id), kind = KIND_NOUN[part?.kind];
  const one = kind && long.toLowerCase().endsWith(kind.toLowerCase()) ? kind : long.split(' ').slice(FASTENER.has(part?.kind) ? -1 : -2).join(' ');
  return n === 1 || /\d$/.test(one) ? (n === 1 ? one : nounOf(part, n, id)) : plural(one);
}
const some1 = noun => `${/^[aeiou]/i.test(noun) ? 'an' : 'a'} ${noun}`; // "a cam lock", "an Allen bolt"

/**
 * Split one step. items says what happens in it, as the 3D view shows it:
 *   boards:   [{key, part, rigid?: group key, angle?: degrees turned, down?/from?: side facing the floor after/before
 *              ("-y" = standing, "-z" = on its back), slide?: side it slides in from ("+z" = front), whole?: the group is
 *              everything built so far, joins?: the group ends up against boards that already stand, onto?: [board keys its pegs or holes join], piece?: number of the piece it
 *              belongs to when the step builds several (two drawers), against?: [keys of the boards it touches],
 *              lone?: only laid out, touching nothing}] in the order they go on (order.js)
 *   hardware: [{key, part, parent (board key), parentPart, dir, on?: key of the fitting, fitting board or screw it
 *              belongs to, at?: [x, y, z] on its board, pos?: [x, y, z] in the room, joins?: [other boards it goes into],
 *              face?: where it faces now, "+y" = up}]
 *   turning:  the same for the cam locks tightened in this step
 *   where:    {board key: {part, pose: "" in its final place | group key | null still loose, c: [x, y, z] centre}}
 *             at the end of the step
 *   names:    {group key: part names of its boards}
 *   missing:  [[part id, n]] fittings on the step's parts list that the 3D view does not place anywhere
 * Returns the sub-steps in order: [{boards, hardware, turning (keys), title, short, need: [[id, n]], unseen, turned}]. turned:
 * what is already built is only turned, nothing in it is new. unseen: the
 * 3D view cannot show it. title is null only for a step in which the guide neither moves, fits nor turns anything (marking
 * the wall, drilling): there the manual's own words are all there is.
 */
export function splitStep(guide, step, items) {
  const it = { boards: [], hardware: [], turning: [], where: {}, names: {}, missing: [], ...items };
  let units = null;
  for (const level of LEVELS) {
    const next = cut(guide, step, it, level);
    if (!units || next.length < units.length) units = next;
    if (units.length <= MAX_SUBS) break;
  }
  const P = guide.parts, needAt = needRank(step);
  const listed = (step?.need || []).filter(([id, n]) => n > 0 && P[id] && inBox(P[id]));
  if (!units.length) return [{ boards: [], hardware: [], turning: [], title: null, short: null, need: listed, unseen: false, turned: false }];

  const titles = titlesOf(guide, step, it, units);
  const out = units.map((u, i) => ({ boards: u.boards.map(b => b.key), hardware: u.hardware.map(h => h.key), turning: u.turning.map(t => t.key),
    ...titles[i], need: needOf(P, u, needAt), unseen: u.type === 'unseen',
    turned: u.type === 'rigid' && u.boards.every(b => !b.joins && (b.whole || b.angle >= 20)) }));
  if (out.length === 1) { out[0].need = listed.length ? listed : out[0].need; return out; }
  // parts the step asks for that no sub-step places (the board being worked on, a tool): shown with the first one; cam
  // locks that are already in, with the sub-step that turns them
  const shown = new Set(out.flatMap(u => u.need.map(([id]) => id)));
  for (const [id, n] of listed.filter(([id]) => !shown.has(id)).reverse()) {
    const ts = units.map((u, i) => (u.type === 'turn' && u.turning[0].part === id ? i : -1)).filter(i => i >= 0);
    if (ts.length && sum(ts, i => units[i].turning.length) === n) ts.forEach(i => out[i].need.push([id, units[i].turning.length]));
    else out[Math.max(0, ts[0] ?? 0)].need.unshift([id, n]);
  }
  return out;
}

const needRank = step => id => { const i = (step?.need || []).findIndex(([n]) => n === id); return i < 0 ? 999 : i; };

/* ---------- cutting ---------- */
function cut(guide, step, { boards, hardware, turning, where, missing }, level) {
  const P = guide.parts, needAt = needRank(step);
  const kindOf = id => P[id]?.kind;
  const make = (type, x) => ({ type, boards: [], hardware: [], turning: [], ...x });
  const isFit = b => P[b.part]?.kind === PANEL && P[b.part].fitting;
  const rigid = boards.filter(b => b.rigid), arriving = boards.filter(b => !b.rigid);
  const other = arriving.filter(b => P[b.part] && !inBox(P[b.part]));   // furniture from another box: comes as it is
  const plain = arriving.filter(b => !other.includes(b) && !isFit(b)), fits = arriving.filter(b => !other.includes(b) && isFit(b));

  // 1. the piece is turned, or a finished part of it (a drawer) goes in
  const first = [];
  const groups = uniq(rigid.map(b => b.rigid)).map(k => rigid.filter(b => b.rigid === k));
  const turned = groups.filter(g => g[0].angle >= 20), moved = groups.filter(g => !(g[0].angle >= 20));
  if (turned.length) first.push(make('rigid', { boards: turned.flat() }));
  if (level.apart) { if (moved.length) first.push(make('rigid', { boards: moved.flat() })); }
  else moved.forEach(g => first.push(make('rigid', { boards: g })));
  if (other.length) first.push(make('other', { boards: other }));

  // 2. what belongs together: a washer with its screw, a screw with the fitting it holds, a factory-fitted part with its board
  const hwBy = new Map(hardware.map(h => [h.key, h])), fitBy = new Map(fits.map(b => [b.key, b])), plainBy = new Map(plain.map(b => [b.key, b]));
  const rootOf = h => { let x = h; for (let i = 0; i < 5 && x.on && hwBy.has(x.on); i++) x = hwBy.get(x.on); return x; };
  const withBoard = new Map(), rootMembers = new Map(), fitMembers = new Map(fits.map(b => [b.key, []]));
  for (const h of hardware) {
    const r = rootOf(h), f = fitBy.get(r.on) || fitBy.get(r.parent);
    if (f) fitMembers.get(f.key).push(h);
    else if (plainBy.has(r.parent) && FACTORY.test(`${P[r.part]?.name || ''}`)) withBoard.set(r.parent, [...(withBoard.get(r.parent) || []), h]);
    else { if (!rootMembers.has(r)) rootMembers.set(r, []); if (r !== h) rootMembers.get(r).push(h); }
  }
  const roots = [...rootMembers].map(([h, extra]) => ({ h, all: [h, ...extra], n: 1 + extra.length }));

  // 3. the boards, one at a time (identical ones in pairs or more when the step would get too long)
  const laid = arriving.filter(b => b.lone && (plainBy.has(b.key) || !fitMembers.get(b.key)?.length)), batches = [];
  for (const run of runs(plain.filter(b => !b.lone), b => `${b.part}|${b.piece ?? 0}`)) {
    // each run of identical boards; four or more against the same boards are one repeated action
    for (const r of runs(run, b => String(b.against || b.key))) {
      const free = !r.some(b => (b.onto || []).some(k => r.some(x => x.key === k)));
      const most = !free ? 1 : Math.max(level.same, r.length > 3 && r[0].against ? REPEAT : 1), n = Math.max(1, Math.ceil(r.length / most));
      for (let i = 0; i < n; i++) batches.push(make('board', { boards: r.slice(Math.round((i * r.length) / n), Math.round(((i + 1) * r.length) / n)), piece: r[0].piece ?? 0 }));
    }
  }
  // boards only laid out to work on: in one go, before their fittings
  if (laid.length) first.push(make('board', { boards: laid, laid: true, hardware: laid.flatMap(b => withBoard.get(b.key) || []) }));
  batches.forEach(u => (u.hardware = u.boards.flatMap(b => withBoard.get(b.key) || [])));
  const batchOf = new Map(batches.flatMap((u, i) => u.boards.map(b => [b.key, i])));
  const pieceOf = new Map(plain.map(b => [b.key, b.piece ?? 0])), pieces = uniq(batches.map(u => u.piece));
  // the piece a board belongs to that was there before this step: the group it lies in
  for (const b of plain) for (const [k, w] of Object.entries(where)) if (!pieceOf.has(k) && w.pose && w.pose === where[b.key]?.pose) pieceOf.set(k, pieceOf.get(b.key));

  // 4. fittings: those that go in before joining; screws that join a board of this step; the rest; cam locks turned
  // a cap or knob on a finished part that goes in now (a drawer) is put on first, while the part can be reached
  const before = [], after = [], joining = [], early = [], ahead = [];
  const goesIn = new Set(rigid.filter(b => b.joins).map(b => b.key));
  for (const r of roots) {
    if (goesIn.has(r.h.parent) && ['cap', 'knob'].includes(kindOf(r.h.part))) { ahead.push(r); continue; }
    if (BEFORE.has(kindOf(r.h.part))) { before.push(r); continue; }
    const touches = FASTENER.has(kindOf(r.h.part)) && !r.all.some(x => x !== r.h && !['washer', 'nut', 'cap'].includes(kindOf(x.part)))
      ? [r.h.parent, ...(r.h.joins || [])].filter(k => batchOf.has(k)) : [];
    if (touches.length) joining.push({ ...r, batch: Math.max(...touches.map(k => batchOf.get(k))) });
    else (firstInText(guide, step, r.h, batches) ? early : after).push(r);
  }
  const turns = turning.map(t => ({ h: t, all: [t], n: 1, turn: true }));
  // with no board coming in, everything on one board is done before moving on to the next one, tightening included
  const out = [...stations(ahead, 'before'), ...first, ...(batches.length ? [...stations(before, 'before'), ...stations(early, 'after')] : stations([...before, ...after, ...turns], 'before'))];
  if (missing.length) { const m = unseen(missing.filter(([id]) => ['dowel', 'cam_screw', 'shelf_pin'].includes(kindOf(id)))); if (m) out.push(m); }

  // cam locks that hold the new boards are tightened as soon as those are on; a fitting put in only now is adjusted after
  const added = new Set(after.flatMap(r => r.all.map(h => h.key))), closing = turns.filter(t => !added.has(t.h.key));
  const perPiece = pieces.length > 1 && !level.apart;
  if (batches.length) batches.forEach((u, i) => {
    out.push(u);
    const ends = i === batches.length - 1 || batches[i + 1].piece !== u.piece;
    const now = joining.filter(j => !j.done && (atOnce(guide, step, u, batches.slice(i + 1), j.h) ? j.batch <= i : (perPiece ? ends : i === batches.length - 1) && j.batch <= i));
    now.forEach(j => (j.done = true));
    out.push(...stations(now, 'after'));
    if (perPiece && ends) {
      const mine = closing.filter(t => !t.done && pieceOf.get(t.h.parent) === u.piece);
      mine.forEach(t => (t.done = true));
      out.push(...stations(mine, 'after'));
    }
  });
  if (batches.length) out.push(...stations(closing.filter(t => !t.done), 'after'));
  // fittings drawn as boards (a runner, a foot), each with its own screws
  for (const id of uniq(fits.filter(b => !laid.includes(b)).map(b => b.part)).sort((a, b) => needAt(a) - needAt(b))) {
    const mine = fits.filter(b => b.part === id && !laid.includes(b)).map(b => ({ board: b, all: fitMembers.get(b.key), n: 1 + fitMembers.get(b.key).length, at: b.c }));
    for (const c of chunks(mine, level.pieces)) out.push(make('fit', { part: id, boards: c.map(x => x.board), hardware: c.flatMap(x => x.all) }));
  }
  if (batches.length) out.push(...stations([...after, ...turns.filter(t => added.has(t.h.key))], 'after'));
  if (missing.length) { const m = unseen(missing.filter(([id]) => !['dowel', 'cam_screw', 'shelf_pin'].includes(kindOf(id)))); if (m) out.push(m); }
  return out;

  function unseen(parts) { return parts.length ? make('unseen', { parts }) : null; }

  // Fittings by place. Everything that goes into one board comes together, kind by kind, before the next board. Like
  // boards with the same few fittings (a dowel in each of four rails) are one go, as far as they lie close together.
  function stations(rs, phase) {
    if (!rs.length) return [];
    const kindKey = r => (r.turn ? 'turn ' : '') + r.h.part;
    const byBoard = new Map();
    for (const r of rs) { if (!byBoard.has(r.h.parent)) byBoard.set(r.h.parent, []); byBoard.get(r.h.parent).push(r); }
    const sign = xs => { const c = {}; xs.forEach(r => (c[kindKey(r)] = (c[kindKey(r)] || 0) + r.n)); return c; };
    const pose = k => (phase === 'before' && plainBy.has(k) && !plainBy.get(k).lone ? null : where[k]?.pose ?? null);
    // like boards of one part first, then what is left over from several parts
    let spots = [...byBoard].map(([key, xs]) => { const s = sign(xs); return { id: JSON.stringify(Object.entries(s).sort()), most: Math.max(...Object.values(s)), part: xs[0].h.parentPart, keys: [key], xs: [...xs] }; });
    for (const same of [true, false]) {
      const next = [];
      for (const t of spots) {
        const st = next.find(n => n.id === t.id && (!same || n.part === t.part) && t.most <= level.per && fitsIn(n, t));
        if (st) { st.keys.push(...t.keys); st.xs.push(...t.xs); } else next.push(t);
      }
      spots = next;
    }
    function fitsIn(t, { keys: [key], keys, xs, most }) {
      const n = t.keys.length + keys.length;
      if (n > (most === 1 ? level.boards * 1.5 : level.boards) || n * most > level.pieces) return false;
      if (pose(t.keys[0]) !== pose(key)) return !!level.apart && pose(key) !== null && pose(t.keys[0]) !== null;
      if (pose(key) === null) { // loose boards: only those lying next to each other
        const fs = [...t.keys, ...keys].map(k => where[k]?.floor).filter(Boolean), wide = (a, b) => Math.max(...fs.map(f => f[b])) - Math.min(...fs.map(f => f[a]));
        return !!level.apart || !fs.length || Math.max(wide(0, 1), wide(2, 3)) <= level.floor;
      }
      const ps = [...t.xs, ...xs].map(r => r.h.pos).filter(Boolean);
      return [0, 1, 2].every(i => Math.max(...ps.map(p => p[i])) - Math.min(...ps.map(p => p[i])) <= level.reach * (most === 1 ? 2 : 1));
    }
    return spots.flatMap(t => {
      const ids = uniq(t.xs.map(kindKey)).map((k, i) => ({ k, i, r: t.xs.find(x => kindKey(x) === k) }));
      // tightening comes after every kind it follows, a cover after the screw or lock it hides; else the order of the
      // step's parts list
      const late = x => (x.r.turn ? 1 : kindOf(x.r.h.part) === 'cap' ? 2 : 0);
      const early = x => (BEFORE.has(kindOf(x.r.h.part)) ? 0 : 1);
      ids.sort((a, b) => late(a) - late(b) || early(a) - early(b) || needAt(a.r.h.part) - needAt(b.r.h.part) || a.i - b.i);
      return ids.flatMap(({ k, r }) => {
        const xs = t.xs.filter(x => kindKey(x) === k);
        return cutPlace(xs, t.keys.length).map(c => make(r.turn ? 'turn' : 'hw', { part: r.h.part, phase, keys: uniq(c.map(x => x.h.parent)),
          ...(r.turn ? { turning: c.map(x => x.h) } : { hardware: c.flatMap(x => x.all) }) }));
      });
    });
  }

  // one kind on one board: in one go up to the limit; more of it face by face. Plain pieces in one face stay together
  // however many they are (the nails round a back panel are one job); fittings with their own screws go a few at a time
  function cutPlace(xs, nBoards) {
    if (nBoards > 1 || sum(xs, r => r.n) <= level.pieces) return [xs];
    const sides = uniq(xs.map(r => r.h.dir)).map(d => xs.filter(r => r.h.dir === d));
    return sides.flatMap(side => (side.every(r => r.n === 1) ? [side] : chunks(side.map(r => ({ ...r, at: r.h.at })), level.pieces)));
  }
}

// neighbours in a list with the same key
function runs(xs, key) {
  const out = [];
  xs.forEach((x, i) => { if (i && key(x) === key(xs[i - 1])) out[out.length - 1].push(x); else out.push([x]); });
  return out;
}

// evenly filled groups of neighbours, each with at most max pieces, along the line they are spread on
function chunks(xs, max) {
  const total = sum(xs, x => x.n);
  if (total <= max || xs.length < 2) return [xs];
  const each = Math.max(1, Math.floor(max / Math.max(...xs.map(x => x.n)))), k = Math.ceil(xs.length / each);
  if (xs.every(x => x.at)) {
    const span = i => Math.max(...xs.map(x => x.at[i])) - Math.min(...xs.map(x => x.at[i])), ax = [0, 1, 2].sort((a, b) => span(b) - span(a));
    xs = xs.slice().sort((a, b) => (Math.abs(a.at[ax[0]] - b.at[ax[0]]) > 5 ? a.at[ax[0]] - b.at[ax[0]] : a.at[ax[1]] - b.at[ax[1]]));
  }
  return Array.from({ length: k }, (_, i) => xs.slice(Math.round((i * xs.length) / k), Math.round(((i + 1) * xs.length) / k)));
}

// Do the screws go in right after this board, or once all boards are on? As the text has it: "fix each one with a bolt",
// or the screws are named before a board that comes later ("fasten plinth 11 with six screws, then join sides 4 and 7").
const DRIVE = /\b(screws?|bolts?|nails?|pins?|fix|fasten|secure|hammer)\b/i;
function atOnce(guide, step, u, later, h) {
  if (!later.length) return true;
  const text = String(step?.text || ''), P = guide.parts;
  if (text.split(/(?<=[.;])\s+/).some(s => /\b(each|every)\b/i.test(s) && DRIVE.test(s) && !/\b(each|every) (drawer|side|corner|end|leg|hole)\b/i.test(s))) return true;
  const at = text.search(DRIVE);
  if (at < 0) return false;
  const named = id => { const m = [...text.matchAll(new RegExp(`(?<![\\w-])${String(id).replace(/[^\w]/g, '\\$&')}(?![\\w-])`, 'g'))]; return m.length ? m[0].index : -1; };
  const mine = Math.max(...u.boards.map(b => named(b.part)));
  return mine >= 0 && mine < text.length && later.every(l => l.boards.every(b => named(b.part) > at));
}

// Where a part comes up in the step's text: its number, or the last word of its name ("shelf", "shelves"); -1 = nowhere
function mention(guide, step, id) {
  const text = String(step?.text || ''), at = re => { const m = text.match(re); return m ? m.index : Infinity; };
  const word = nounOf(guide.parts[id], 1, '').split(' ').pop().replace(/(f|fe|s)$/i, '');
  const i = Math.min(String(id).length > 1 ? at(new RegExp(`(?<![\\w-])${String(id).replace(/[^\w]/g, '\\$&')}(?![\\w-])`)) : Infinity, word.length > 2 && word !== 'part' ? at(new RegExp(`\\b${word}`, 'i')) : Infinity);
  return i === Infinity ? -1 : i;
}
// a fitting on a board that is in already, which the text puts on before it comes to the new boards: the shelf supports
// before the shelves that rest on them
function firstInText(guide, step, h, batches) {
  if (!batches.length || batches.some(u => u.boards.some(b => b.key === h.parent))) return false;
  const mine = mention(guide, step, h.part);
  return mine >= 0 && batches.every(u => u.boards.every(b => mention(guide, step, b.part) > mine));
}

// the parts one sub-step takes: boards first, then its main fitting, then the rest in the order the step lists them
function needOf(P, u, needAt) {
  if (u.type === 'unseen') return u.parts.map(x => [...x]);
  const count = new Map();
  const add = id => P[id] && inBox(P[id]) && count.set(id, (count.get(id) || 0) + 1);
  if (u.type !== 'rigid') u.boards.forEach(b => add(b.part)); // turning the piece takes no new parts
  u.hardware.forEach(h => add(h.part));
  const rank = id => (isBoard(P[id]) ? 0 : id === u.part ? 1 : 2);
  return [...count].sort(([a], [b]) => rank(a) - rank(b) || (rank(a) ? needAt(a) - needAt(b) : 0) || byId(a, b));
}

/* ---------- words ---------- */
// A title names a place only by what the guide says for certain: the board's number, a face or an edge, and where the
// board is in the piece. "Left", "right", "front" and "back" are said only of a piece that stands as finished, seen from
// its front; in a turned pose only "upper" and "lower"; for loose boards, that lie wherever the person put them, only
// "the first", "the second".
function titlesOf(guide, step, items, units) {
  const P = guide.parts, { where } = items;
  const arriving = new Set(items.boards.filter(b => !b.rigid && !b.lone).map(b => b.key));
  const qty = {}; // how many boards of a part there are in the whole guide
  Object.values(where).forEach(w => (qty[w.part] = (qty[w.part] || 0) + 1));
  // the boards of each part this step has to do with, in the order they come up
  const pool = {};
  for (const u of units) {
    if (u.type === 'rigid' || u.type === 'other') continue;
    const ks = [...(u.type === 'board' || u.type === 'fit' ? u.boards.map(b => [b.key, b.part]) : []),
      ...(u.type === 'hw' || u.type === 'turn' ? [...u.hardware, ...u.turning].map(h => [h.parent, h.parentPart]) : [])];
    for (const [k, p] of ks) { (pool[p] ||= []); if (!pool[p].includes(k)) pool[p].push(k); }
  }
  const drawerOf = k => { const g = where[k]?.pose, n = g && items.names[g]; return n?.length > 1 && n.every(x => /drawer/i.test(x)) ? g : null; };
  const drawers = uniq(units.flatMap(u => [...u.boards, ...u.hardware, ...u.turning].map(x => drawerOf(x.parent || x.key))).filter(Boolean));

  // left, right, upper …: which of exactly two like boards in one pose
  const spot = (key, loose) => {
    const w = where[key];
    if (!w || loose || w.pose == null || !w.c) return null;
    const twins = Object.entries(where).filter(([k, x]) => k !== key && x.part === w.part && x.pose === w.pose && x.c);
    if (twins.length !== 1) return null;
    const d = w.c.map((v, i) => v - twins[0][1].c[i]), a = d.map(Math.abs), i = a.indexOf(Math.max(...a));
    if (a[i] < 60 || a.some((v, j) => j !== i && v > a[i] * 0.5)) return null;
    return i === 1 ? (d[1] > 0 ? 'upper' : 'lower') : w.pose !== '' ? null : i === 0 ? (d[0] > 0 ? 'right' : 'left') : d[2] > 0 ? 'front' : 'back';
  };
  // A board by its own name and number, "the drawer back (7)"; by its number alone, "board 7", where the name is long
  // or says little ("Top", "Top / bottom"), several parts are named together, or the title would be too long (terse 1);
  // a shaped part (a leg, a seat) is no board: it keeps its name, cut to the last word at terse 2, "the leg (R1)".
  let terse = 0;
  const flat = id => P[id]?.kind === PANEL && inBox(P[id]) && !P[id].fitting && !P[id].shape;
  const nameOf = (id, n) => { const w = nounOf(P[id], n, id); return /^parts?( |$)/.test(w) ? null : w; };
  const bare = id => { const w = flat(id) && nameOf(id, 1)?.split(' '); return !!w && (terse > 0 || w.length > 3 || (w.length === 1 && /^(top|bottom|base|back|side|front|panel|board)$/.test(w[0]))) || (flat(id) && !w); };
  const callIt = (id, n) => {
    if (bare(id)) return `${n === 1 ? 'board' : 'boards'} ${id}`;
    const w = nameOf(id, n);
    if (!w) return nounOf(P[id], n, id);
    return `${terse > 1 ? w.split(' ').pop() : w}${P[id].kind === PANEL && inBox(P[id]) && !P[id].fitting && String(id).length <= 4 ? ` (${flat(id) ? `board${n > 1 ? 's' : ''} ` : ''}${id})` : ''}`;
  };
  // some boards of one part: "board 1", "both boards 9", "the left board A", "the first 4 boards S"
  const some = (id, keys, loose, into = false) => {
    loose ||= keys.some(k => where[k] && where[k].pose === null);
    // the boards of this part there are: in the piece, those that are in it by now; loose, all of them
    const n = keys.length, mine = pool[id] || keys;
    const all = Math.max(n, Object.values(where).filter(w => w.part === id && (loose || w.pose !== null)).length, loose || into ? 0 : qty[id] || 0);
    if (n === all) return n === 1 ? (bare(id) ? callIt(id, 1) : `the ${callIt(id, 1)}`) : n === 2 ? `both ${callIt(id, 2)}` : `all ${n} ${callIt(id, n)}`;
    if (n === 1) {
      const s = spot(keys[0], loose);
      if (s) return `the ${s} ${callIt(id, 1)}`;
    }
    if (n === mine.length) return n === 1 ? `one ${callIt(id, 1)}` : `${n} ${callIt(id, n)}`;
    const ix = keys.map(k => mine.indexOf(k)), lo = Math.min(...ix), hi = Math.max(...ix);
    if (n === 1) return `the ${lo < NTH.length ? NTH[lo] : 'next'} ${callIt(id, 1)}`;
    if (hi - lo + 1 !== n) return `${n} ${callIt(id, n)}`;
    const at = lo === 0 ? 'first' : hi === mine.length - 1 ? 'last' : 'next';
    return `the ${at} ${n} ${callIt(id, n)}${at === 'next' && mine.length > n * 3 ? ` (${lo + 1} ${n === 2 ? 'and' : 'to'} ${hi + 1} of ${mine.length})` : ''}`;
  };
  const places = (keyed, loose, into = false) => {
    const by = new Map();
    for (const { key, part } of keyed) { if (!by.has(part)) by.set(part, new Set()); by.get(part).add(key); }
    const ids = [...by.keys()].sort((a, b) => (flat(b) ? 1 : 0) - (flat(a) ? 1 : 0) || byId(a, b)), count = sum(ids, id => by.get(id).size);
    const ds = uniq(keyed.map(k => drawerOf(k.key)));
    // several boards of one drawer: the drawer is the place
    if (into && count > 1 && ds.length === 1 && ds[0]) return { text: drawers.length > 1 ? `the ${NTH[drawers.indexOf(ds[0])] || 'next'} drawer` : 'the drawer', count, plain: false };
    const full = id => by.get(id).size === (qty[id] || 1);
    if (ids.length > (terse > 1 ? 3 : 4)) return { text: `${count} ${ids.every(flat) ? 'boards' : 'parts'}`, count, plain: true };
    if (ids.length > 1 && ids.every(id => flat(id) && full(id))) return { text: `${count > ids.length ? `the ${count} ` : ''}boards ${list(ids)}`, count, plain: true };
    // several parts of one kind, cut short: "the legs (R1 and R2)"
    const last = uniq(ids.map(id => nameOf(id, 2)?.split(' ').pop()));
    if (terse > 1 && ids.length > 1 && last.length === 1 && last[0] && ids.every(full)) return { text: `the ${last[0]} (${ids.every(flat) ? 'boards ' : ''}${list(ids)})`, count, plain: true };
    if (ids.length > 1 && !terse) { terse = 1; try { return places(keyed, loose, into); } finally { terse = 0; } }
    return { text: list(ids.map(id => some(id, [...by.get(id)], loose, into))), count, plain: true };
  };

  // face or edge of a plain board, from the way the hole faces and the board's thinnest side
  const faceOf = h => {
    const p = P[h.parentPart];
    if (!p || p.kind !== PANEL || p.shape || !p.size_mm || !/^[+-][xyz]$/.test(h.dir || '')) return null;
    return 'xyz'.indexOf(h.dir[1]) === p.size_mm.indexOf(Math.min(...p.size_mm)) ? 'face' : 'edge';
  };
  const FACE = { '+y': 'top', '-y': 'bottom', '+x': 'right', '-x': 'left', '+z': 'front', '-z': 'back' };
  // "the edges of board 1", "both faces of board 5"; when the same fitting goes into another side of the same board in
  // another sub-step, which side this one is
  const placed = (u, hs) => {
    const loose = u.phase === 'before' && hs.every(h => arriving.has(h.parent)), at = places(hs.map(h => ({ key: h.parent, part: h.parentPart })), loose, true);
    const sides = uniq(hs.map(faceOf));
    if (!at.plain || sides.length !== 1 || !sides[0]) return at.text;
    const side = sides[0], dirs = uniq(hs.map(h => `${h.parent}${h.dir}`)).length;
    if (side === 'face' && at.count === 1 && dirs === 2) return `both faces of ${at.text}`;
    if (at.count === 1 && dirs === 1) {
      const kin = units.filter(x => x.type === u.type && x.part === u.part && x !== u && (x.keys || []).length === 1 && x.keys[0] === hs[0].parent);
      const its = x => (x.turning.length ? x.turning : x.hardware.filter(h => h.part === x.part))[0];
      const mine = uniq([u, ...kin].sort((a, b) => units.indexOf(a) - units.indexOf(b)).map(x => its(x).dir));
      if (mine.length > 1) {
        const f = hs[0].face, pose = loose ? null : where[hs[0].parent]?.pose, word = pose === '' ? FACE[f] : { '+y': 'upper', '-y': 'lower' }[f];
        const i = mine.indexOf(hs[0].dir);
        return `${word ? `the ${word}` : i === 0 ? 'one' : mine.length === 2 ? 'the other' : `the ${NTH[i]}`} ${side} of ${at.text}`;
      }
    }
    return `the ${side}${at.count > 1 || dirs > 1 ? 's' : ''} of ${at.text}`;
  };

  // one of several goes with the same fitting at the same place: "the first 2 runners"
  const countOf = (u, n) => {
    const same = units.filter(x => x.type === u.type && x.part === u.part && x.phase === u.phase && String(x.keys) === String(u.keys)
      && (u.type === 'fit' || String(uniq(x.hardware.filter(h => h.part === x.part).map(h => h.dir))) === String(uniq(u.hardware.filter(h => h.part === u.part).map(h => h.dir)))));
    const i = same.indexOf(u);
    if (same.length < 2) return n === 1 ? '' : `${n}`;
    const sizes = same.map(x => (x.type === 'fit' ? x.boards.length : x.hardware.filter(h => h.part === x.part).length));
    if (n === 1 && sizes.every(s => s === 1)) return `the ${NTH[i] || 'next'}`;
    return `the ${i === 0 ? 'first' : i === same.length - 1 ? 'last' : 'next'}${n === 1 ? '' : ` ${n}`}`;
  };

  // the longest wording that fits; what is left out first are the names of screws, then of the fitting, then the face
  const fitText = make => {
    try { for (let s = 0; ; s++) { terse = s; const t = make(s); if (t.length <= MAX_TITLE || s === 3) return t; } } finally { terse = 0; }
  };
  const text = `${step?.title || ''} ${step?.text || ''}`;
  // the way in is worked out by the 3D view, not read from the manual: a title gives it only where the text has it too
  const WAY = { '+z': /\b(from|at|through|into) the front\b/i, '-z': /\bfrom (the )?(back|rear|behind)\b/i, '+x': /\bfrom the right\b/i, '-x': /\bfrom the left\b/i, '+y': /\b(lower|down|drop|from above)\b/i };
  const wayIn = (slide, upright) => (slide && WAY[slide]?.test(text) && (upright || slide === '+y') ? slide : /\bslid(e|ing)\b/i.test(text) ? 'slide' : '');
  const word = u => {
    if (u.type === 'turn') {
      const id = u.turning[0].part, n = u.turning.length, kind = P[id]?.kind, lock = kind === 'cam_lock';
      const alone = units.filter(x => x.type === 'turn').length === 1;
      // which way and how far is known for cam locks only; what turns a catch or a hinge plate is an adjustment
      const verb = lock || FASTENER.has(kind) ? 'Tighten' : 'Adjust';
      const title = fitText(s => {
        const at = placed({ ...u, phase: 'after' }, u.turning).replace(/^(the|both) (face|edge)s? of /, ''), noun = (s ? shortNoun : nounOf)(P[id], n, id);
        return `${verb} ${n === 1 ? some1(noun) : `${n} ${noun}`}${alone || s > 2 ? '' : ` in ${at}`}${lock && (alone || s < 1) ? ', half a turn clockwise' : ''}`;
      });
      return { title, short: `${verb.toLowerCase()} the ${nounOf(P[id], 2, id)}` };
    }
    if (u.type === 'rigid') {
      const keys = uniq(u.boards.map(b => b.rigid)), b = u.boards[0], many = keys.length > 1;
      const allDrawers = keys.every(k => items.names[k]?.length > 1 && items.names[k].every(x => /drawer/i.test(x)));
      const kin = units.filter(x => x.type === 'rigid' && uniq(x.boards.map(b => b.rigid)).length === 1), nth = kin.length > 1 ? NTH[kin.indexOf(u)] : null;
      const parts = uniq(u.boards.map(x => x.part)).sort(byId);
      const named = many || parts.length > 2 ? '' : parts.length > 1 && parts.every(flat) ? (parts.length === u.boards.length ? `boards ${list(parts)}` : '') : list(parts.map(id => { const w = callIt(id, u.boards.filter(x => x.part === id).length); return /^boards? /.test(w) ? w : `the ${w}`; }));
      const it = allDrawers ? (many ? `the ${keys.length} drawers` : nth ? `the ${nth} drawer` : 'the drawer') : many ? `the ${keys.length} parts` : b.whole ? 'the piece' : named && named.length <= 45 ? named : `the ${u.boards.length} joined ${parts.every(flat) ? 'boards' : 'parts'}`;
      const its = many || /^boards| joined \w+$/.test(it) ? 'their' : 'its', s = its === 'their' ? 's' : '';
      const way = wayIn(b.slide, (b.down || '-y') === '-y');
      let title;
      if (b.angle < 20 || b.angle == null) title = way === '+y' ? `Lower ${it} into place` : SIDE[way] ? `Slide ${it} in from the ${SIDE[way]}` : way ? `Slide ${it} into place` : `Move ${it} into place`;
      else if (b.joins) title = `Put ${it} in place`; // how far it turns on the way is not the point
      else if (b.angle >= 150) title = `Turn ${it} over`;
      else title = { '-y': `Stand ${it} up`, '+y': `Turn ${it} upside down`, '-z': `Lay ${it} on ${its} back${s}`, '+z': `Lay ${it} on ${its} front${s}` }[b.down] || `Lay ${it} on ${its} side${s}`;
      return { title, short: title[0].toLowerCase() + title.slice(1) };
    }
    if (u.type === 'other') {
      const ids = uniq(u.boards.map(b => b.part)), names = ids.map(id => { const n = u.boards.filter(b => b.part === id).length; return n === 1 ? `the ${nounOf(P[id], 1, id)}` : `${n} ${nounOf(P[id], n, id)}`; });
      const what = ids.length <= 2 && list(names).length < 40 ? list(names) : 'the other furniture';
      return { title: `Bring ${what} into place`, short: what };
    }
    if (u.type === 'unseen') {
      const what = names => list(names.map(([id, n]) => `${n} ${nounOf(P[id], n, id)}`));
      const title = fitText(short => `Fit ${short > 1 ? `${sum(u.parts, x => x[1])} small parts` : short ? list(u.parts.map(([id, n]) => `${n} ${shortNoun(P[id], n, id)}`)) : what(u.parts)} (not shown in 3D)`);
      return { title, short: nounOf(P[u.parts[0][0]], 2, u.parts[0][0]) };
    }
    if (u.type === 'board') {
      if (u.laid) { const title = fitText(() => `Lay out ${places(u.boards, false).text}`.replace('the part ', 'part ')); return { title, short: places(u.boards, false).text }; }
      const slides = uniq(u.boards.map(b => b.slide || '')), up = u.boards.every(b => where[b.key]?.pose === ''), way = slides.length === 1 ? wayIn(slides[0], up) : '';
      // the boards its pegs join it to, when they are there already and few
      const on = uniq(u.boards.flatMap(b => b.onto || [])).filter(k => where[k]).map(k => ({ key: k, part: where[k].part }));
      const title = fitText(s => {
        const what = places(u.boards, false).text, to = on.length && s < 3 ? places(on, false, true).text : '';
        if (to && uniq(on.map(o => o.part)).length <= 2 && !/^\d/.test(to)) return `${slides[0] !== '+y' ? 'Push' : /^the lower/.test(what) ? 'Set' : 'Lower'} ${what} onto ${to}`;
        return way === '+y' && !/^the lower/.test(what) ? `Lower ${what} into place` : SIDE[way] ? `Slide ${what} in from the ${SIDE[way]}` : way && way !== '+y' ? `Slide ${what} into place` : `Put ${what} in place`;
      });
      return { title, short: places(u.boards, false).text };
    }
    // fittings: the main part, and what comes with it (screws on a fitting, washers under screws)
    const main = u.type === 'fit' ? u.boards : u.hardware.filter(h => h.part === u.part);
    const extra = u.hardware.filter(h => !main.includes(h)), n = main.length, part = P[u.part] || {}, count = countOf(u, n);
    // two parts of one name in the step: the number tells them apart
    const twin = units.some(x => x.part && x.part !== u.part && x.type === u.type && nounOf(P[x.part], 2, '') === nounOf(part, 2, ''));
    const noun = short => { const w = (short > 1 ? shortNoun : nounOf)(part, n, u.part) + (twin ? ` (${u.part})` : ''); return count ? `${count} ${w}` : /^part /.test(w) ? w : some1(w); };
    const withs = short => {
      const xs = uniq(extra.map(h => h.part)).map(id => { const m = extra.filter(h => h.part === id).length; const w = (short ? shortNoun : nounOf)(P[id], m, id); return m === 1 ? some1(w) : `${m} ${w}`; });
      return xs.length ? ` with ${list(xs)}` : '';
    };
    const short = nounOf(part, 2, u.part);
    if (u.type === 'fit') return { title: fitText(s => `Fit ${noun(s)}${withs(s)}`), short };
    let [verb, prep] = VERB[part.kind] || ['Fit', 'to'];
    // a fitting that comes with the screws that hold it is not itself screwed in
    if (extra.some(h => FASTENER.has(P[h.part]?.kind))) [verb, prep] = ['Fit', 'to'];
    // dowels are tapped in where the manual says so (with a hammer), else pushed in by hand
    if (part.kind === 'dowel' && !/\btap(s|ped|ping)?\b|hammer/i.test(`${step?.title || ''} ${step?.text || ''} ${step?.tip || ''}`)) verb = 'Push';
    return { title: fitText(s => {
      const at = prep === 'into' ? placed(u, main) : places(main.map(h => ({ key: h.parent, part: h.parentPart })), false, true).text;
      const what = noun(s);
      return `${verb === 'Screw' && /\bscrews?$/.test(what) && part.kind !== 'cam_screw' ? 'Drive' : verb} ${what} ${prep} ${s > 2 ? at.replace(/^(the|both) (face|edge)s? of /, '') : at}${withs(s)}`;
    }), short };
  };
  const out = units.map(word);
  // the short name goes on the button to the next sub-step, also on a phone: no part numbers in brackets, else the
  // board's number, else no name at all
  out.forEach((o, i) => {
    o.short = o.short?.replace(/ \([^)]*\)/g, '');
    if (o.short?.length <= MAX_SHORT) return;
    const u = units[i], ids = uniq(u.boards.map(b => b.part));
    o.short = u.type === 'rigid' ? 'turn it over' : ids.length === 1 && flat(ids[0]) ? `board${u.boards.length > 1 ? 's' : ''} ${ids[0]}` : ids.length ? 'the next parts' : nounOf(P[(u.part ?? u.hardware[0]?.part)], 2).split(' ').slice(-2).join(' ');
  });
  // never the same words twice in one step
  out.forEach(o => (o.title = o.title.replace(/( \(\d+ (?:and|to) \d+ of \d+\))(.+)$/, '$2$1')));
  for (const t of uniq(out.map(o => o.title))) {
    const same = out.filter(o => o.title === t);
    if (same.length > 1) same.forEach((o, i) => (o.title = `${t} (${i + 1} of ${same.length})`));
  }
  return out;
}
