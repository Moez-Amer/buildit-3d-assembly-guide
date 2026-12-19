// Tools: the ones the manual lists (guide.tools), the ones packed in the box (an Allen key listed as a part), and which
// of them each step or sub-step uses. A step's own "tools" (read from the manual's pictures) wins; without it they are
// worked out from what the step puts in and what its text says. Only tools the manual lists, or packs, are ever named.
import { PANEL, inBox } from './guide.js';

/** What kind of tool a name is: phillips, flat, screwdriver (either), allen, hammer, drill, spanner, tape, level,
 *  pencil, ladder, glue, knife, or other. */
export function toolType(name) {
  const t = String(name || '').toLowerCase();
  if (/\b(allen|hex|hexagon|inbus|torx)\b[\s-]*(keys?|wrench|driver)\b|\b(allen|inbus)\b(?![\s-]*(bolt|screw))/.test(t)) return 'allen';
  if (/\bdrill/.test(t)) return 'drill';
  if (/screw\s?driver|schraubendreher|schraubenzieher|tournevis/.test(t)) {
    if (/phillips|pozi|cross|kreuz|\bp[hz]\s?\d/.test(t)) return 'phillips';
    if (/flat|slot|straight|schlitz|plain/.test(t)) return 'flat';
    return 'screwdriver';
  }
  if (/hammer|mallet/.test(t)) return 'hammer';
  if (/spanner|wrench|schl(ü|ue|u)ssel/.test(t)) return 'spanner';
  if (/tape|measur|ruler|maßband|massband|zollstock/.test(t)) return 'tape';
  if (/\blevel\b|wasserwaage/.test(t)) return 'level';
  if (/pencil|bleistift/.test(t)) return 'pencil';
  if (/ladder|leiter/.test(t)) return 'ladder';
  if (/glue|leim/.test(t)) return 'glue';
  if (/knife|cutter|messer/.test(t)) return 'knife';
  return 'other';
}

// words in a step's text that name a tool of a kind
const MENTION = {
  allen: /\b(allen|hex|inbus)\b[\s-]*keys?\b|\ballen\b(?![\s-]*(bolt|screw))/,
  phillips: /phillips|pozidriv|cross[\s-]*head(ed)?\s+screwdriver/,
  flat: /(flat|slotted)[\s-]*(head|blade|tip)?[\s-]*screwdriver/,
  hammer: /hammer|mallet/, drill: /\bdrill(s|ing)?\b/, spanner: /spanner|wrench/, tape: /tape measure|measuring tape|\bmeasure\b/,
  level: /spirit level|\b(a|the) level\b/, pencil: /pencil/, ladder: /ladder/, glue: /\bglue/, knife: /knife|cutter/,
};
const SCREWDRIVERS = ['phillips', 'flat', 'screwdriver'];
// a note in brackets that only says the tool comes in the box, or where the manual shows it
const BOX_NOTE = /^(?:\s|,|\b(?:supplied|included|enclosed|provided|in|the|box|from|shown|on|tool|list|page|\d+|[a-z]\d*|[a-z]{1,2}\d+)\b)+$/i;

/**
 * The tools for this build, as the manual lists them, with the ones packed in the box first:
 * [{key, name, note, type, part}] (part: the part id when it comes in the box). key is unique and stable (for ticks).
 */
export function toolList(guide) {
  const P = guide?.parts || {}, out = [];
  // packed: a part that is a tool (kind "other", named like a tool)
  for (const [id, p] of Object.entries(P)) {
    if (p.kind === PANEL || !inBox(p) || (p.kind && p.kind !== 'other')) continue;
    const type = toolType(p.name);
    if (type !== 'other') out.push({ key: id, name: String(p.name), note: '', type, part: id });
  }
  const packed = new Set(out.map(e => e.type));
  const seen = new Set();
  for (const raw of guide?.tools || []) {
    const s = String(raw || '').trim(); if (!s) continue;
    const type = toolType(s);
    if (type !== 'other' && packed.has(type)) continue; // "Allen key (supplied, K)": the part itself is listed
    const m = s.match(/^(.*?)\s*\(([^)]*)\)\s*(.*)$/);
    let name = s, note = '';
    if (m) { name = `${m[1]} ${m[3]}`.trim(); note = BOX_NOTE.test(m[2]) ? '' : m[2].trim(); }
    const key = 'tool:' + name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push({ key, name: name[0].toUpperCase() + name.slice(1), note, type, part: null });
  }
  return out;
}

/**
 * The tools each piece of a step uses. units: the step as the build screen shows it, whole ([one unit]) or in
 * sub-steps: [{parts: [part ids put in], turns: cam locks tightened}]. Returns one list of toolList entries per unit.
 * n counts from 1.
 */
export function stepTools(guide, n, units) {
  const list = toolList(guide), step = guide?.steps?.[n - 1] || {}, P = guide?.parts || {};
  if (!list.length && !Array.isArray(step.tools)) return units.map(() => []);
  const text = [step.title, step.text, step.tip, step.warn].filter(Boolean).join(' ').toLowerCase();
  // named, and not in "do not use a power drill"
  const said = type => {
    if (!MENTION[type]) return false;
    const re = new RegExp(MENTION[type].source, 'g');
    for (let m; (m = re.exec(text));) if (!/\b(not|never|no|without|don't|instead of)\b[^.;]*$/.test(text.slice(Math.max(0, m.index - 40), m.index))) return true;
    return false;
  };
  const byHand = /\bby hand\b|hand[\s-]tight|with your fingers/.test(text);
  const ofType = t => list.filter(e => e.type === t);
  // the first kind on the list that the manual has; two of a kind (a straight and a cranked Allen key) both show
  const pick = prefs => { for (const t of prefs) { const m = ofType(t); if (m.length) return m; } return []; };
  // a screwdriver the text names ("with the flat screwdriver") is the one for this step's screws and cam locks
  const driver = said('phillips') ? ['phillips'] : said('flat') ? ['flat'] : ['phillips', 'screwdriver', 'flat'];
  // dowels the manual taps in ("tap 4 dowels"), in this step or another one ("do the same on side 2")
  const TAP = /\btap(s|ped|ping)?\b/, stepText = s => [s.title, s.text, s.tip].filter(Boolean).join(' ').toLowerCase();
  const tapped = new Set((guide.steps || []).flatMap((s, i) => TAP.test(stepText(s))
    ? [...(s.need || []).map(([id]) => id), ...(guide.hardware || []).filter(h => h.step === i + 1).map(h => h.part)] : []));
  const hexStep = said('allen');
  // only where the fitting itself says which tool: a guess the manual does not back up is left out
  const want = id => {
    const p = P[id] || {}, nm = `${p.name || ''} ${p.look || ''}`.toLowerCase();
    const hex = /allen|hex(agon)?[\s-]*(socket|key|head)|torx/.test(nm), cross = /cross|phillips|pozi/.test(nm);
    switch (p.kind) {
      case 'nail': return ['hammer'];
      // dowels are pushed in by hand, unless the manual taps them in
      case 'dowel': return tapped.has(id) ? ['hammer'] : [];
      case 'allen_bolt': return ['allen'];
      case 'bolt': case 'nut': return ['spanner'];
      case 'screw': return hex ? ['allen'] : /slot/.test(nm) && !cross ? ['flat', 'screwdriver'] : driver;
      // cam screws have a cross head, a hex socket or a plain knob that goes in by hand: only the first two get a tool
      case 'cam_screw': return byHand ? [] : hex || (hexStep && !cross) ? ['allen'] : cross ? driver.filter(t => t !== 'flat') : [];
      default: return [];
    }
  };
  // screws, bolts and nails cannot go in by hand: their tool stays even where the manual draws none for the step
  const SURE = new Set(['screw', 'allen_bolt', 'bolt', 'nut', 'nail']);
  const sure = units.map(() => new Set());
  const res = units.map((u, i) => {
    const m = new Map(), add = es => es.forEach(e => m.set(e.key, e));
    new Set(u.parts || []).forEach(id => {
      const es = pick(want(id));
      add(es);
      if (SURE.has(P[id]?.kind)) es.forEach(e => sure[i].add(e.key));
    });
    if (u.turns) add(pick(driver));
    return m;
  });
  // tools that belong to the whole step: packed tools it takes, tools its text names, the drill for a wall fixing
  const extra = new Map();
  for (const [id] of step.need || []) list.filter(e => e.part === id).forEach(e => extra.set(e.key, e));
  for (const e of list) {
    if (SCREWDRIVERS.includes(e.type) ? (said(e.type) || (/screwdriver/.test(text) && list.filter(x => SCREWDRIVERS.includes(x.type)).length === 1)) : said(e.type)) extra.set(e.key, e);
  }
  if (guide?.scene?.wall_step === n) ofType('drill').forEach(e => extra.set(e.key, e));

  if (Array.isArray(step.tools)) {
    // read from the manual's own pictures: these are the step's tools; a guess the manual does not show is dropped
    const named = new Map();
    for (const raw of step.tools) {
      const s = String(raw || '').trim(); if (!s) continue;
      const t = toolType(s), low = s.toLowerCase();
      const e = list.find(x => x.name.toLowerCase() === low || x.key === raw) || (t !== 'other' && list.find(x => x.type === t))
        || { key: 'tool:' + low, name: s, note: '', type: t, part: null };
      named.set(e.key, e);
    }
    // a screwdriver the manual draws replaces the guessed one
    const namedDriver = [...named.values()].some(e => SCREWDRIVERS.includes(e.type));
    const keep = res.map((m, i) => [...m.values()].filter(e => named.has(e.key)
      || (sure[i].has(e.key) && !(namedDriver && SCREWDRIVERS.includes(e.type)))));
    const used = new Set(keep.flat().map(e => e.key));
    keep[keep.length - 1].push(...[...named.values()].filter(e => !used.has(e.key)));
    return keep;
  }
  const used = new Set(res.flatMap(m => [...m.keys()]));
  const out = res.map(m => [...m.values()]);
  // a step-wide tool that no piece explains (a spirit level, a tape measure): with the last piece, when it is checked
  out[out.length - 1].push(...[...extra.values()].filter(e => !used.has(e.key)));
  return out;
}

/* ---------- pictures: plain line drawings, 24 × 24, in the colour of the text ---------- */
const P_ = {
  phillips: '<path d="M2.6 18.4l3 3 4.5-4.5-3-3z"/><path d="M8.6 15.4l7.6-7.6"/><path d="M16.9 5.2h4.2M19 3.1v4.2"/>',
  flat: '<path d="M2.6 18.4l3 3 4.5-4.5-3-3z"/><path d="M8.6 15.4l8.5-8.5"/><path d="M15.6 5.4l3 3"/>',
  screwdriver: '<path d="M2.6 18.4l3 3 4.5-4.5-3-3z"/><path d="M8.6 15.4l9.4-9.4"/>',
  allen: '<path d="M5 3h3v12.5A2.5 2.5 0 0 0 10.5 18H20v3h-9.5A5.5 5.5 0 0 1 5 15.5z"/>',
  hammer: '<path d="M8 3.5h9.5a3 3 0 0 1 3 3V8H8z"/><path d="M12.5 8h3v12a1.5 1.5 0 0 1-3 0z"/>',
  drill: '<path d="M3 8.5a2.5 2.5 0 0 1 2.5-2.5H14v6.5H5.5A2.5 2.5 0 0 1 3 10z"/><path d="M14 7.5h2.5v4H14M16.5 9.5h5"/><path d="M6.5 12.5l-1 7h4l1-7"/>',
  spanner: '<path d="M15.5 3a5 5 0 0 0-4.8 6.4L3.6 16.5a2.1 2.1 0 0 0 3 3l7.1-7.1A5 5 0 0 0 20.6 8l-3.1 3.1-2.6-.5-.5-2.6L17.5 4.9A5 5 0 0 0 15.5 3z"/>',
  tape: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H14a5 5 0 0 1 5 5v8H5.5A2.5 2.5 0 0 1 3 15.5z"/><circle cx="11" cy="11.5" r="3"/><path d="M19 18h2.5v-2"/>',
  level: '<rect x="2" y="8.5" width="20" height="7" rx="1.5"/><rect x="9" y="10.5" width="6" height="3" rx="1.5"/><path d="M12 10.5v3"/>',
  pencil: '<path d="M4 20l1.2-4.4L16 4.8l3.2 3.2L8.4 18.8z"/><path d="M13.8 7l3.2 3.2"/>',
  ladder: '<path d="M7 3v18M17 3v18M7 7.5h10M7 12h10M7 16.5h10"/>',
  glue: '<path d="M9 9h6v11a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1z"/><path d="M10.5 9V6l1.5-3 1.5 3v3"/>',
  knife: '<path d="M3 17l11-11 3 3-8.5 8.5z"/><path d="M17 9l3.5-3.5"/>',
  other: '<rect x="3" y="8" width="18" height="12" rx="1.5"/><path d="M8.5 8V5.5h7V8M3 13h18"/>',
};
/** The picture of a tool type as an inline svg. */
export const toolIcon = (type, size = 20) =>
  `<svg class="ticon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P_[type] || P_.other}</svg>`;
