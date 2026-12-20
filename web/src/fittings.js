// Ready-made fitting models, as the scan, the check and the viewer see them. Each entry in fittings-data.js is a family:
// one model (assets/blender/hardware.py and assets/blender/fittings/<kind>.py → web/public/models/hardware.glb) with settings.
// - forms: the visible differences a person checks to match the part in their hand (rounded or cut corners, a lever or a
//   screw). The model swaps one piece per value; the first value is the default. A part picks its forms with "style".
// - sizes: numbers the manual prints. "len" = the length the model stretches to (the part's len_mm), "d" = its diameter.
// Fine detail (rivets, pressings, exact curves) is never a reason for another family or form: it does not help a person
// tell the parts apart.
// turns: "self" = the viewer turns it from where it sits (fittingQuat in viewer/parts3d.js). Otherwise it lies like a
// traced shape (guide.js familyAxes): the model's +x out of the surface, +z along the shape's z, +y along the shape's -x.
// New families come from `node scripts/fittings.mjs` (missing → build → approve), see docs/fitting-models.md.
import DATA from './fittings-data.js';

export const FAMILIES = DATA;
export const FAMILY_KINDS = Object.keys(FAMILIES);
export const SIZE_KEYS = ['len', 'd'];

// the forms of each family as {choice: [values]}, first value = default
export const STYLES = Object.fromEntries(Object.entries(FAMILIES).filter(([, f]) => Object.keys(f.forms || {}).length)
  .map(([kind, f]) => [kind, Object.fromEntries(Object.entries(f.forms).map(([c, vals]) => [c, Object.keys(vals)]))]));

/** A part's style with every choice filled in (the default for a missing or unknown value); null for kinds without forms. */
export function styleOf(kind, style) {
  const opts = STYLES[kind];
  return opts ? Object.fromEntries(Object.entries(opts).map(([k, vals]) => [k, vals.includes(style?.[k]) ? style[k] : vals[0]])) : null;
}

/** A family the viewer turns itself (cup hinges and their plates). */
export const turnsItself = kind => FAMILIES[kind]?.turns === 'self';

/** Does a model piece made for one form ("mount=clip-on", or several joined by "&") belong to this style? */
export function formMatches(pieceStyle, style) {
  if (!pieceStyle) return true;
  return pieceStyle.split('&').every(s => { const [k, v] = s.split('='); return style?.[k] === v; });
}

/**
 * How one piece of a model follows the part's size (len_mm, d_mm). extras = the model's own drawn sizes:
 * d0, l0, m0 (the drawn length of its "mid" pieces) and "along", the axis its length runs along (x, y or z; default x,
 * out of the board).
 * "head" scales evenly with the diameter; "shaft" stretches along x with the length and across with the diameter;
 * "mid" grows along "along" by as many millimetres as the length changes, so it meets the ends (the model's origin is
 * the middle of its length; without m0 it stretches by len / l0);
 * "end_a" / "end_b" keep their size and move with the low / high end of that length; any other role keeps its size.
 * Returns {scale: [x, y, z], shift: [x, y, z]} in the model's axes.
 */
export function pieceFit(role, extras = {}, size = {}) {
  const { d0, l0, m0, along = 'x' } = extras, i = Math.max(0, 'xyz'.indexOf(along));
  const ds = size.d && d0 ? size.d / d0 : 1, ls = size.len && l0 ? size.len / l0 : 1, grow = size.len && l0 ? size.len - l0 : 0;
  const scale = [1, 1, 1], shift = [0, 0, 0];
  if (role === 'head') scale.fill(ds);
  else if (role === 'shaft') scale.splice(0, 3, ls, ds, ds);
  else if (role === 'mid') scale[i] = m0 ? Math.max(0.05, (m0 + grow) / m0) : ls;
  else if (role === 'end_a') shift[i] = -grow / 2;
  else if (role === 'end_b') shift[i] = grow / 2;
  return { scale, shift };
}

/** The scan's list of fitting models with their forms, sizes and placing rules (server/prompt.js). */
export function familyLines() {
  return Object.entries(FAMILIES).map(([kind, f]) => {
    const forms = Object.entries(f.forms || {}).map(([c, vals]) => `"${c}": ${Object.entries(vals).map(([v, d]) => `"${v}" (${d})`).join(' or ')}`);
    const sizes = Object.entries(f.sizes || {}).filter(([s]) => SIZE_KEYS.includes(s)).map(([s, d]) => `"${s}_mm" = ${d}`);
    return `  - kind "${kind}", ${f.label}: ${f.looks}.` +
      (forms.length ? ` Give the form the manual draws with "style": {${forms.join(', ')}}.` : '') +
      (sizes.length ? ` Sizes: ${sizes.join('; ')}.` : '') + (f.place ? ` ${f.place}` : '');
  }).join('\n');
}
