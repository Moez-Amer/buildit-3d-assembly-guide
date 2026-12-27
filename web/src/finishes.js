// Finishes: the colour or wood decor a piece comes in. Data and rules only (no DOM, no 3D), shared by the server, the
// guide format (guide.js normalizeGuide), the viewer and the colour choice in the parts check.
//
// guide.finishes (optional; left out when nothing is known):
//   [{ name, source: "manual" | "page", url?, shown?, body?, front?, top?, parts? }]
//     name    the variant as printed or listed ("White stain", "Black-brown")
//     source  manual = the manual says or shows it; page = read from the product's web page (url = that page)
//     shown   true = the manual itself pictures the piece in this colour: used until the person picks their own.
//             One manual serves every colour of a product, so it is only a starting point. At most one, never from a page.
//             A finish that is the only one in the list is used the same way: the piece is sold in no other colour.
//     body    the boards; front = doors and drawer fronts, top = the top board or worktop (each left out: like body);
//     parts   { "<part id>": look } for single parts that differ. At least one of body/front/top/parts is needed.
//     a look  = a tone id from TONES ("white", "oak"), or
//               { color: "#rrggbb", grain?: one of GRAINS, relief?: one of GRAINS (or true: the grain itself), gloss?: true }
//               grain = the drawn pattern; relief = the surface can be felt (embossed foil, sawn oak, woven cloth)
// Not coloured by body/front/top: hardware, metal and plastic parts, drawer boxes, the raw side of thin back panels, parts
// from another box. "parts" can name a metal or upholstered part (black frames under oak boards, a grey cushion). On a
// piece that is mostly upholstery the finish colours that instead, on one made of sheet metal the metal (finishKind).

// sawn = saw-cut oak (Sonoma), wild = oak with knots and cracks, concrete = cloudy, weave = cloth
export const GRAINS = ['oak', 'pine', 'walnut', 'fine', 'sawn', 'wild', 'concrete', 'weave'];
// our own colour values for the usual furniture finishes, matched by eye to how they look in daylight; every grain is
// drawn in code, no maker's picture or pattern is used
export const TONES = {
  white: { name: 'White', color: '#E9E7E1' },
  white_gloss: { name: 'White, glossy', color: '#EDECE8', gloss: true },
  white_stain: { name: 'White stain', color: '#E7E3D9', grain: 'fine' },
  cream: { name: 'Cream', color: '#E6DDC6' },
  beige: { name: 'Beige', color: '#CDBB9F' },
  light_grey: { name: 'Light grey', color: '#BFC0BD' },
  grey: { name: 'Grey', color: '#8D8F8F' },
  dark_grey: { name: 'Dark grey', color: '#4B4E51' },
  black: { name: 'Black', color: '#242425' },
  light_oak: { name: 'Light oak', color: '#D9C09A', grain: 'oak' },
  oak: { name: 'Oak', color: '#C0965E', grain: 'oak' },
  sonoma_oak: { name: 'Sonoma oak', color: '#B79D87', grain: 'sawn', relief: 'sawn' },
  artisan_oak: { name: 'Artisan oak', color: '#C2A376', grain: 'wild' },
  wotan_oak: { name: 'Wotan oak', color: '#BB8B59', grain: 'wild' },
  wild_oak: { name: 'Wild oak', color: '#A8866D', grain: 'wild' },
  dark_wild_oak: { name: 'Dark wild oak', color: '#A07D5D', grain: 'wild' },
  black_oak: { name: 'Black oak', color: '#3F3F3D', grain: 'oak', relief: 'oak' },
  dark_oak: { name: 'Dark oak', color: '#7A5433', grain: 'oak' },
  walnut: { name: 'Walnut', color: '#7F5B40', grain: 'walnut' },
  black_brown: { name: 'Black-brown', color: '#46362C', grain: 'fine' },
  pine: { name: 'Pine', color: '#E0B878', grain: 'pine' },
  birch: { name: 'Birch', color: '#E2CDA3', grain: 'fine' },
  beech: { name: 'Beech', color: '#D3A273', grain: 'fine' },
  ash: { name: 'Ash', color: '#D5C6AB', grain: 'oak' },
  brown: { name: 'Brown', color: '#7B573E' },
  dark_brown: { name: 'Dark brown', color: '#4A3529' },
  blue: { name: 'Blue', color: '#4A6A8C' },
  green: { name: 'Green', color: '#5F7A60' },
  red: { name: 'Red', color: '#9E3B34' },
  grey_beige: { name: 'Grey-beige', color: '#C4BCA9' },
  cashmere: { name: 'Cashmere', color: '#CFC4B6' },
  concrete: { name: 'Concrete', color: '#A2A2A0', grain: 'concrete' },
  grey_green: { name: 'Grey-green', color: '#7C9187' },
  sage: { name: 'Sage green', color: '#87978B' },
  terracotta: { name: 'Terracotta', color: '#D48A76' },
};
/** The short list everyone can pick from, for boards, for upholstery and for sheet metal. */
export const COMMON = {
  wood: ['white', 'white_gloss', 'cream', 'grey', 'dark_grey', 'black', 'light_oak', 'oak', 'sonoma_oak', 'wild_oak', 'walnut', 'black_brown', 'pine', 'beech', 'cashmere', 'concrete'],
  fabric: ['white', 'beige', 'light_grey', 'grey', 'dark_grey', 'black', 'brown', 'blue', 'green'],
  metal: ['white', 'cream', 'light_grey', 'grey', 'dark_grey', 'black', 'blue', 'green', 'red', 'terracotta'],
};

// ---- colour words → tone (English and German, some French, Spanish, Italian, Dutch and Scandinavian words)
const BASES = {
  white: 'white weiss weisse weisser weisses blanc blanche blanco bianco wit hvid vit',
  cream: 'cream creme ivory elfenbein offwhite', beige: 'beige',
  grey: 'grey gray grau graue gris grigio grijs gra', anthracite: 'anthracite anthrazit graphite graphit',
  black: 'black schwarz schwarze noir negro nero zwart sort svart', brown: 'brown braun braune brun marron bruin',
  oak: 'oak eiche eichen chene roble rovere eik eg ek', walnut: 'walnut nussbaum noyer nogal noce valnod',
  pine: 'pine kiefer pin pino grenen', birch: 'birch birke bjork', beech: 'beech buche hetre', ash: 'ash esche frene',
  blue: 'blue blau blaue bleu azul blau', green: 'green grun grune gruen vert verde', red: 'red rot rote rouge rojo rosso',
  sonoma: 'sonoma', artisan: 'artisan', wotan: 'wotan votan', concrete: 'concrete beton',
  cashmere: 'cashmere cashmiere kaschmir champagner champagne', sage: 'sage salbei', terracotta: 'terracotta terrakotta',
};
const MODS = {
  light: 'light hell helle heller helles pale clair', dark: 'dark dunkel dunkle dunkler dunkles fonce',
  stain: 'stain stained gebeizt lasiert gewachst waxed', gloss: 'gloss glossy hochglanz glanz glanzend brillant', wild: 'wild wilde wilder',
};
// words that say how the colour is made, not which one it is
const FILLERS = 'effect effekt veneer furnier look optik dekor decor nachbildung foil folie laminate laminat lacquered lacquer lackiert painted finish high matt matte colour color coloured farbe farben farbig natural natur nature solid massiv wood holz wooden'.split(' ');
const WORD = new Map([
  ...Object.entries(BASES).flatMap(([k, v]) => v.split(' ').map(w => [w, ['base', k]])),
  ...Object.entries(MODS).flatMap(([k, v]) => v.split(' ').map(w => [w, ['mod', k]])),
  ...FILLERS.map(w => [w, ['fill']]),
]);
const plain = s => String(s ?? '').toLowerCase().replace(/ß/g, 'ss').replace(/ø/g, 'o').normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
// one word, taking German compounds apart: hellgrau, eichefarben, schwarzbraun, eichenachbildung
function wordOf(w) {
  if (WORD.has(w)) return [WORD.get(w)];
  const pre = w.match(/^(hell|dunkel|schwarz|wild|natur|grau)(.{3,})$/);
  if (pre) { const rest = wordOf(pre[2]); if (rest) return [WORD.get(pre[1]), ...rest]; }
  const suf = w.match(/^(.{3,}?)n?(farben|farbig|nachbildung|optik|dekor|effekt|furnier|gebeizt)$/);
  if (suf && WORD.has(suf[1])) return [WORD.get(suf[1]), WORD.get(suf[2])];
  return null;
}
function toneOfSegment(text) {
  const t = plain(text).replace(/\b(off|broken|gebrochen(es)?|woll|alt)[\s-]?(white|weiss)\b/g, 'offwhite');
  const words = t.split(/[^a-z]+/).filter(Boolean).map(wordOf);
  if (!words.length || words.some(w => !w)) return null; // a word we do not know: no guess
  const all = words.flat(), B = new Set(all.filter(w => w[0] === 'base').map(w => w[1])), M = new Set(all.filter(w => w[0] === 'mod').map(w => w[1]));
  const only = (...b) => B.size === b.length && b.every(x => B.has(x)), light = M.has('light'), dark = M.has('dark');
  if (light && dark) return null;
  let id = null;
  const decor = ['sonoma', 'artisan', 'wotan'].find(d => only(d) || only(d, 'oak')); // oak decors sold by name
  if (M.has('wild') && !only('oak')) return null;
  if (decor) id = dark ? null : `${decor}_oak`;
  else if (only('oak') && M.has('wild')) id = light ? null : dark ? 'dark_wild_oak' : 'wild_oak';
  else if (only('black', 'oak') && !light) id = 'black_oak';
  else if (only('grey', 'beige') && !light && !dark) id = 'grey_beige';
  else if (only('grey', 'green') && !light && !dark) id = 'grey_green';
  else if (only('cashmere', 'beige') && !light && !dark) id = 'cashmere';
  else if (only('black', 'brown')) id = light || dark ? null : 'black_brown';
  else if (only('white', 'oak') && M.has('stain')) id = 'light_oak';
  else if (only('brown', 'oak') && dark) id = 'dark_oak';
  else if (only('brown', 'walnut') && !light) id = 'walnut';
  else if (B.size === 1) {
    const b = [...B][0];
    if (b === 'grey' || b === 'oak') id = light ? `light_${b}` : dark ? `dark_${b}` : b;
    else if (b === 'brown') id = light ? null : dark ? 'dark_brown' : 'brown';
    else if (b === 'anthracite') id = light ? null : 'dark_grey';
    else if (light || dark) id = null; // "light blue" is not our blue
    else if (b === 'white') id = M.has('stain') ? 'white_stain' : M.has('gloss') ? 'white_gloss' : 'white';
    else id = b;
  }
  if (!id) return null;
  return M.has('gloss') && !TONES[id].gloss ? { color: TONES[id].color, ...(TONES[id].grain ? { grain: TONES[id].grain } : {}), gloss: true } : id;
}
/** The look a colour name stands for, or null when a word is unknown or it names two different colours ("white/oak"
 *  does not say which boards are which). Never a guess. */
export function toneFromWords(text) {
  const t = String(text ?? '').trim();
  if (!t || t.length > 60) return null;
  const tones = t.split(/[/,+&]|\b(?:and|und|with|mit)\b/i).filter(s => s.trim()).map(toneOfSegment);
  return tones.length && tones.every(x => x && JSON.stringify(x) === JSON.stringify(tones[0])) ? tones[0] : null;
}
/** Is this one word part of a colour name? (used to cut the colour off the end of a page address) */
export const isColourWord = w => !!wordOf(plain(w));

// ---- validation (normalizeGuide)
const HEX = /^#[0-9a-f]{6}$/i;
export function normLook(v) {
  if (typeof v === 'string') {
    const t = v.trim(), id = t.toLowerCase().replace(/[\s-]+/g, '_');
    return Object.hasOwn(TONES, id) ? id : HEX.test(t) ? { color: t } : toneFromWords(t);
  }
  if (!v || typeof v !== 'object' || !HEX.test(v.color)) return null;
  const grain = GRAINS.includes(v.grain) ? v.grain : null, relief = v.relief === true ? grain || 'fine' : GRAINS.includes(v.relief) ? v.relief : null;
  return { color: v.color, ...(grain ? { grain } : {}), ...(relief ? { relief } : {}), ...(v.gloss === true ? { gloss: true } : {}) };
}
const cleanUrl = v => { try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password && u.href.length <= 300 ? u.href : null; } catch { return null; } };
/** guide.finishes, checked: a list with at least one entry, or null. partIds = the ids a "parts" entry may name. */
export function normFinishes(list, partIds) {
  if (!Array.isArray(list)) return null;
  const out = [], ids = new Set(partIds);
  let shown = false;
  for (const f of list.slice(0, 24)) {
    if (!f || typeof f !== 'object') continue;
    const name = typeof f.name === 'string' ? f.name.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) : '';
    if (!name || out.some(o => o.name.toLowerCase() === name.toLowerCase())) continue;
    const e = { name, source: f.source === 'page' ? 'page' : 'manual' };
    if (e.source === 'page') { const url = cleanUrl(f.url); if (!url) continue; e.url = url; }
    else if (f.shown === true && !shown) e.shown = true;
    for (const role of ['body', 'front', 'top']) { const l = normLook(f[role]); if (l) e[role] = l; }
    const parts = Object.fromEntries(Object.entries(f.parts && typeof f.parts === 'object' && !Array.isArray(f.parts) ? f.parts : {})
      .filter(([id]) => ids.has(id)).map(([id, l]) => [id, normLook(l)]).filter(([, l]) => l));
    if (Object.keys(parts).length) e.parts = parts;
    if (!e.body && !e.front && !e.top && !e.parts) continue;
    if (e.shown) shown = true;
    out.push(e);
    if (out.length === 12) break;
  }
  return out.length ? out : null;
}

// ---- which part gets which look
/** A look in full: { color, grain, relief, gloss }. */
export function lookValues(look) {
  const l = typeof look === 'string' ? TONES[look] : look;
  return l ? { color: l.color, grain: l.grain || null, relief: l.relief || null, gloss: !!l.gloss } : null;
}
/** Relative luminance (0 black – 1 white) of "#rrggbb". */
export function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const thin = p => !p.shape && Array.isArray(p.size_mm) && Math.min(...p.size_mm) <= 4;
const DRAWER_BOX = /\bdrawers?\b.*\b(side|back|bottom|base|box|end)s?\b|\b(side|back|bottom|base)s?\b.*\bof\b.*\bdrawer/i;
const FRONT = /\bdoors?\b|\bdrawer fronts?\b|\bfront panels?\b|^fronts?$/i, TOP = /^(table|desk|work|counter|cabinet)?[\s-]*tops?\b/i;
const NOT_FACE = /\b(rail|strip|post|frame|row|bottom|support|stop|divider|back|shelf|batten|leg)s?\b/i;
const COLOUR_SAID = /\b(white|black|gr[ae]y|brown|beige)\b/i;
/** What a part is for a finish: "body" | "front" | "top" | "back" (thin back panel, its printed side) | null (keeps its own). */
export function roleOf(p) {
  if (!p || p.kind !== 'panel' || p.fitting || p.in_box === false) return null;
  const def = p.material || (p.finish === 'hardboard' ? 'hardboard' : 'wood');
  if (p.shape ? !p.shape.some(q => (q.mat || def) === 'wood') : !['wood', 'white', 'hardboard'].includes(def)) return null;
  const name = p.name || '';
  if (DRAWER_BOX.test(name) && !/\bfront/i.test(name)) return null;
  // a back panel's printed side follows the boards, unless the guide says what colour that sheet is
  if (def === 'hardboard' || thin(p)) return p.shape || COLOUR_SAID.test(`${name} ${p.look || ''}`) ? null : 'back';
  if (FRONT.test(name) && !NOT_FACE.test(name)) return 'front';
  if (TOP.test(name) && !NOT_FACE.test(name)) return 'top';
  return 'body';
}
const inHand = p => p?.kind === 'panel' && !p.fitting && p.in_box !== false;
const madeOf = (p, mat) => (p.shape ? p.shape.some(q => (q.mat || p.material || 'wood') === mat) : (p.material || 'wood') === mat);
const upholstered = p => inHand(p) && madeOf(p, 'fabric');
const sheetMetal = p => inHand(p) && madeOf(p, 'metal');
const skin = p => { const [a, b, c] = p.size_mm || [0, 0, 0]; return 2 * (a * b + b * c + a * c) * (p.qty || 1); };
/** What a finish colours in this guide: "wood" (boards), "fabric" (upholstery, when there is more of it than board: a bed
 *  with a slatted base), "metal" (a piece of sheet metal only) or null (nothing). */
export function finishKind(guide) {
  const all = Object.values(guide.parts || {}), sum = l => l.reduce((n, p) => n + skin(p), 0);
  const wood = all.filter(p => roleOf(p) && roleOf(p) !== 'back'), soft = all.filter(upholstered);
  if (wood.length && !(soft.length && sum(soft) > sum(wood))) return 'wood';
  return soft.length ? 'fabric' : all.some(sheetMetal) ? 'metal' : null;
}
/** Which roles this guide has, so the choice only asks about boards that exist. */
export const rolesIn = guide => new Set(Object.values(guide.parts || {}).map(roleOf).filter(Boolean));
/** The look part `id` gets: { color, grain, relief, gloss, mat: "wood" | "fabric" | "metal", back } or null (drawn as
 *  without finishes). mat = which of the part's materials takes it. */
export function lookFor(guide, id, finish) {
  const p = guide.parts?.[id];
  if (!finish || !p) return null;
  const kind = finishKind(guide), role = roleOf(p), own = p.kind === 'panel' && p.in_box !== false ? finish.parts?.[id] : null;
  const mat = own ? [kind, 'wood', 'fabric', 'metal'].find(m => m && madeOf(p, m)) || 'wood' : kind;
  if (kind !== 'wood' && !own && !(kind === 'fabric' ? upholstered(p) : sheetMetal(p))) return null;
  const look = own || (kind !== 'wood' || role === 'back' ? finish.body : role && (finish[role] || finish.body));
  const l = look && lookValues(look);
  if (!l) return null;
  // cloth and metal have no wood grain
  if (mat !== 'wood') { if (l.grain !== 'weave') l.grain = null; if (l.relief !== 'weave') l.relief = null; }
  return { ...l, mat, back: mat === 'wood' && (role === 'back' || (!!own && thin(p))) };
}
/** The finish used before anyone picks one: what the manual itself pictures, or the only colour the piece is sold in. */
export const defaultFinish = guide => guide.finishes?.find(f => f.shown) || (guide.finishes?.length === 1 ? guide.finishes[0] : null);
/** A person's choice ({ main: "t:<tone>" | "f:<finish name>" | "", front?, top? }) as a finish, or null for "not chosen". */
export function finishFromChoice(guide, c) {
  if (!c || typeof c !== 'object') return null;
  const tone = v => (typeof v === 'string' && v.startsWith('t:') && Object.hasOwn(TONES, v.slice(2)) ? v.slice(2) : null);
  const listed = typeof c.main === 'string' && c.main.startsWith('f:') ? guide.finishes?.find(f => f.name === c.main.slice(2)) : null;
  const base = listed ? structuredClone(listed) : tone(c.main) ? { name: TONES[tone(c.main)].name, body: tone(c.main) } : null;
  if (!base) return null;
  for (const role of ['front', 'top']) {
    const own = tone(c[role]);
    if (!own) continue;
    base[role] = own;
    if (base.parts) for (const id of Object.keys(base.parts)) if (roleOf(guide.parts[id]) === role) delete base.parts[id];
  }
  return base;
}
