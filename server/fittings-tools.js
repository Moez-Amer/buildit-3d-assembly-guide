// Growing the fitting models from scanned manuals (scripts/fittings.mjs uses these; see docs/fitting-models.md):
// find the fittings a guide still draws as a traced shape or a stand-in, describe one to the model that writes Blender
// code, check that code before it runs, run it in a sandbox, and put a picked model into a guide.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { PANEL, familyAxes, inBox, isFamily, rotate, shapeBoxes, styleOf, STYLES } from '../web/src/guide.js';
import { FAMILIES, SIZE_KEYS } from '../web/src/fittings.js';

const FASTENERS = ['screw', 'nail', 'bolt', 'allen_bolt'];
// a bracket the built-in angle model really fits (the same words as check.js "plain-fitting")
const PLAIN_ANGLE = /\b(wall|angle|corner|anti[- ]?tip|tip[- ]?over|l[- ]?shaped)\b/i;
const TOOL = /\b(allen|hex|torx)\s*key\b|wrench|spanner|screwdriver|hammer|\btool\b/i;

/** A name without sides, sizes and numbers, to group the same fitting across manuals ("Drawer runner, left 450 mm" →
 *  "drawer runner"). */
export const nameKey = name => String(name || '').toLowerCase().replace(/\([^)]*\)/g, ' ')
  .replace(/\b(left|right|l|r|upper|lower|top|bottom|front|back|rear|small|large|long|short)\b/g, ' ')
  .replace(/\d+([.,]\d+)?\s*(mm|cm)?|[x×]\s*\d+/g, ' ').replace(/[^a-z]+/g, ' ').trim();

const stepsOf = (g, id) => [...new Set([
  ...g.steps.map((s, i) => (s.need.some(([n]) => n === id) ? i + 1 : 0)),
  ...g.hardware.filter(h => h.part === id).map(h => h.step),
  ...g.panels.filter(p => p.part === id).map(p => p.step),
].filter(Boolean))].sort((a, b) => a - b);

/**
 * The fittings in one guide that have no model of their own yet: hardware drawn from a traced "shape", a bracket drawn
 * with the stand-in angle, hardware of kind "other" drawn as a plain block, and fittings drawn as placed parts (panels
 * with fitting: true). Tools, furniture from another box and parts not shown in the 3D view are left out.
 * Returns [{id, name, key, how, n, steps, pages}].
 */
export function missingFittings(g) {
  const out = [];
  for (const [id, part] of Object.entries(g.parts || {})) {
    if (!inBox(part) || isFamily(part.kind)) continue;
    let how = null, n = 0;
    if (part.kind === PANEL) {
      if (part.fitting) { how = 'placed part'; n = g.panels.filter(p => p.part === id).length; }
    } else {
      n = g.hardware.filter(h => h.part === id).length;
      if (part.shape) how = 'traced shape';
      else if (part.kind === 'bracket' && !PLAIN_ANGLE.test(`${part.name} ${part.look || ''}`)) how = 'stand-in angle';
      else if (part.kind === 'other' && !TOOL.test(`${part.name} ${part.look || ''}`)) how = 'plain block';
    }
    if (!how || !n) continue;
    const steps = stepsOf(g, id);
    out.push({ id, name: part.name, key: nameKey(part.name), how, n, steps,
      pages: [...new Set(steps.map(s => g.steps[s - 1]?.page).filter(p => p != null))] });
  }
  return out;
}

const WORDS = [['right', 'left'], ['up', 'down'], ['towards the front', 'towards the back']];
const word = v => { const i = [0, 1, 2].reduce((b, k) => (Math.abs(v[k]) > Math.abs(v[b]) ? k : b), 0); return WORDS[i][v[i] >= 0 ? 0 : 1]; };
const FACE_WORDS = { '+x': 'right-hand face', '-x': 'left-hand face', '+y': 'top face', '-y': 'underside', '+z': 'front face', '-z': 'back face' };

/** Where a hardware piece's model axes point in the finished piece, in words: {board, face, x, y, z}. */
export function placementWords(g, h) {
  const panel = g.panels.find(p => p.key === h.panel), part = panel && g.parts[panel.part];
  const [X, Y, Z] = familyAxes(h.dir, h.roll || 0).map(v => rotate(v, panel?.rot || [0, 0, 0]));
  return { board: part ? `${part.name} (${panel.key})` : h.panel, face: FACE_WORDS[h.dir] || h.dir, x: word(X), y: word(Y), z: word(Z) };
}

/** A board-frame vector (relative to the fitting's "at") in the model's frame. */
const toModel = (dir, roll) => { const [X, Y, Z] = familyAxes(dir, roll); const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; return v => [dot(v, X), dot(v, Y), dot(v, Z)]; };

/** The size of a fitting's traced shape in the model's frame [x out of the board, y, z], or null. */
export function expectedSize(part) {
  if (!part?.shape) return null;
  const bx = shapeBoxes(part.shape), ext = i => Math.max(...bx.map(b => b.max[i])) - Math.min(...bx.map(b => b.min[i]));
  if (part.kind === PANEL) return [ext(0), ext(1), ext(2)].map(v => Math.round(v * 10) / 10);
  return [ext(1), ext(0), ext(2)].map(v => Math.round(v * 10) / 10); // model x = the shape's y (out of the surface)
}

/** The screws that hold the first placed piece of a hardware fitting: their spots in the model's frame [y, z]. */
export function screwSpots(g, id) {
  const h = g.hardware.find(x => x.part === id);
  if (!h) return [];
  const m = toModel(h.dir, h.roll || 0), reach = Math.max(60, ...(expectedSize(g.parts[id]) || [0]).map(v => v * 0.6));
  return g.hardware.filter(o => o !== h && o.panel === h.panel && o.dir === h.dir && FASTENERS.includes(g.parts[o.part]?.kind))
    .map(o => m(o.at.map((v, i) => v - h.at[i]))).filter(([, y, z]) => Math.hypot(y, z) < reach)
    .map(([, y, z]) => [Math.round(y * 10) / 10, Math.round(z * 10) / 10]);
}

/** The axis a long fitting's length runs along in the model's frame ('y' or 'z'), or null for a compact one. */
export function lengthAxis(size) {
  if (!size) return null;
  const [, y, z] = size, [a, b] = y >= z ? ['y', y] : ['z', z], other = Math.min(y, z);
  return b >= 100 && b >= 2.5 * Math.max(other, size[0]) ? a : null;
}

/** A model name made from a part's name ("Drawer runner" → "drawer_runner"). */
export const kindFromName = name => nameKey(name).replace(/ /g, '_').slice(0, 30);
export const KIND_RE = /^[a-z][a-z0-9_]{2,30}$/;

/**
 * The words for the model that writes the Blender code. o = {kind, id, part, guide, pictures (descriptions),
 * helpers (lib.py source), forms ({choice: [values]} to build, the drawn form first), extend (current code of the
 * family, to add forms to)}. Returns {text, spec} (spec = what fitting_try.py checks).
 */
export function fittingBrief(template, o) {
  const { kind, id, part, guide: g } = o, h = g.hardware.find(x => x.part === id);
  const size = expectedSize(part), along = lengthAxis(size), screws = h ? screwSpots(g, id) : [];
  const where = h ? placementWords(g, h) : null;
  const forms = o.forms && Object.keys(o.forms).length ? o.forms : null;
  const fill = {
    KIND: kind, ID: id, NAME: part.name,
    LOOK: part.look ? ` (the guide describes it as: ${part.look})` : '',
    PICTURES: o.pictures.map((p, i) => `${i + 1}. ${p}`).join('\n'),
    SIZE: size ? `Its outline in the guide is about ${size[0]} mm out of the board, ${size[1]} mm along y and ${size[2]} mm along z (traced roughly from the drawing; the drawing wins).`
      : part.len_mm ? `The manual gives its length as ${part.len_mm} mm.` : 'Take its size from the drawing (screws and boards nearby give the scale).',
    AXES: where ? `In this manual it sits on the ${where.face} of ${where.board}: in the finished piece +x points ${where.x}, +y points ${where.y} and +z points ${where.z}.`
      : 'In this manual it is drawn as a placed part; build it as it sits on the board it is fixed to.',
    SCREWS: screws.length ? `In this guide its screws go in at these spots (y, z in mm, in the model's frame): ${screws.map(s => `(${s.join(', ')})`).join(', ')}. Put its holes there if the drawing agrees.` : '',
    SIZES: along ? `It is long, so its length must stretch: the origin is the middle of its length, its length runs along ${along}; put the long middle in role 'mid' and the two ends (end caps, brackets, stops) in roles 'end_a' (the low end) and 'end_b' (the high end), and pass l0=<the length you draw> and along='${along}' to kind(). The app stretches it to each manual's length.`
      : 'Its size does not change between manuals: no length setting; use role \'body\' for everything.',
    FORMS: forms ? `Build these forms: ${Object.entries(forms).map(([c, vals]) => `choice "${c}" with the values ${vals.map(v => `"${v}"`).join(', ')}`).join('; ')}. The first value of each choice is the form this manual draws; draw the others the way that form is usually made.`
      : 'Build only the form this manual draws: no choices.',
    EXTEND: o.extend ? `This fitting already has a model (its code follows). Keep every piece it has exactly as it is and add the pieces for the new form(s); answer with the whole updated code.\n\n\`\`\`python\n${o.extend.trim()}\n\`\`\`\n` : '',
    HELPERS: o.helpers.trim(),
  };
  const text = template.replace(/\{\{(\w+)\}\}/g, (_, k) => (k in fill ? fill[k] : `{{${k}}}`));
  return { text, spec: { kind, size, along, screws, forms: forms || {} } };
}

/** Problems with model-written Blender code before it runs (the sandbox is the real guard; this catches the obvious). */
export function checkCode(code) {
  const problems = [];
  if (!/^def build\(\s*\)\s*:/m.test(code)) problems.push('it does not define build()');
  for (const line of code.split('\n')) {
    const t = line.trim();
    if (/^(import|from)\s/.test(t) && !/^(import\s+(bpy|bmesh|math|mathutils)(\s*,\s*(bpy|bmesh|math|mathutils))*\s*$|from\s+(mathutils|math)\s+import\s)/.test(t)) problems.push(`it imports something else: ${t.slice(0, 80)}`);
  }
  const banned = [/__(?!init__)\w+__/, /\b(exec|eval|compile|open|input|breakpoint|globals|locals|vars|getattr|setattr|delattr)\s*\(/,
    /\b(os|sys|subprocess|socket|shutil|pathlib|importlib|ctypes|pickle|marshal|urllib|http|requests)\b\s*\./,
    /\bbpy\.(app|utils|ops\.(wm|export_scene|import_scene|script|preferences|file)|data\.(libraries|texts|images))\b/];
  for (const re of banned) { const m = code.match(re); if (m) problems.push(`it uses ${m[0].trim()}`); }
  return [...new Set(problems)];
}

/** The two code blocks of a reply: {code, entry}. */
export function replyBlocks(reply) {
  const code = reply.match(/```python\s*\n([\s\S]*?)```/)?.[1] ?? null;
  let entry = null;
  const json = reply.match(/```json\s*\n([\s\S]*?)```/)?.[1];
  if (json) try { entry = JSON.parse(json); } catch { entry = null; }
  return { code, entry };
}

/** A catalogue entry as fittings-data.js keeps it, from the reply's JSON and what we know. Throws on a bad one. */
export function familyEntry(raw, { source, forms, size } = {}) {
  const s = (v, max = 400) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const label = s(raw?.label, 80), looks = s(raw?.looks), place = s(raw?.place, 600);
  if (!label || !looks || !place) throw new Error('the description needs "label", "looks" and "place"');
  const out = { label, noun: s(raw.noun, 40) || label, looks, forms: {}, sizes: {}, place, source: s(source, 120) };
  for (const [c, vals] of Object.entries(raw.forms || {})) {
    if (!/^[a-z][a-z_-]{0,20}$/.test(c) || !vals || typeof vals !== 'object') continue;
    const v = Object.fromEntries(Object.entries(vals).filter(([k]) => /^[a-z0-9][a-z0-9_-]{0,20}$/.test(k)).map(([k, d]) => [k, s(d, 160)]));
    if (Object.keys(v).length >= 2) out.forms[c] = v;
  }
  // the forms the person asked for keep their order (the drawn form first)
  for (const [c, vals] of Object.entries(forms || {})) if (out.forms[c]) out.forms[c] = Object.fromEntries(vals.map(v => [v, out.forms[c][v] || v]));
  for (const [k, d] of Object.entries(raw.sizes || {})) if (SIZE_KEYS.includes(k)) out.sizes[k] = s(d, 160);
  // the size it is drawn at [x out of the board, y, z] (the check needs it to know which screws hold it)
  if (Array.isArray(size) && size.length === 3 && size.every(v => Number.isFinite(v) && v > 0)) out.size = size.map(v => Math.round(v * 10) / 10);
  return out;
}

/** The source of web/src/fittings-data.js for these families. */
export function dataFile(families) {
  return `// The fitting models: one entry per family (see fittings.js). Written by \`node scripts/fittings.mjs approve\`, which
// rewrites this whole file, so keep it plain data. Hand edits are fine.
export default ${JSON.stringify(families, null, 2)};
`;
}

/**
 * The guide with one of its parts drawn from a fitting model: its kind becomes the model's, its form and size are set,
 * its traced shape and material go (the model has its own). Hardware entries keep their place, dir and roll.
 */
export function useFamily(g, id, kind, { style, len, d } = {}) {
  const part = g.parts[id];
  if (!part) throw new Error(`no part "${id}" in this guide`);
  if (!FAMILIES[kind]) throw new Error(`no fitting model "${kind}"`);
  if (part.kind === PANEL) throw new Error(`part ${id} is drawn as a placed part (a panel); a fitting model needs hardware entries (panel, at, dir): change it by hand`);
  const out = structuredClone(g), p = out.parts[id];
  p.kind = kind; delete p.shape; p.material = null; p.color = null;
  if (STYLES[kind]) p.style = styleOf(kind, { ...(part.style || {}), ...(style || {}) }); else delete p.style;
  if (len != null) p.len_mm = len;
  if (d != null) p.d_mm = d;
  return out;
}

/** The command that runs a program in a sandbox: no network, writes only in writeDirs, the home folder unreadable except
 *  readDirs and writeDirs. macOS: sandbox-exec; Linux: bubblewrap. Throws when neither is there. */
export function sandboxed(cmd, args, { readDirs = [], writeDirs = [], home = process.env.HOME }) {
  const q = p => JSON.stringify(p);
  if (process.platform === 'darwin' && existsSync('/usr/bin/sandbox-exec')) {
    const profile = ['(version 1)', '(allow default)', '(deny network*)', '(deny file-write*)',
      `(allow file-write* ${writeDirs.map(d => `(subpath ${q(d)})`).join(' ')} (subpath "/private/var/folders") (literal "/dev/null"))`,
      ...(home ? [`(deny file-read* (subpath ${q(home)}))`] : []),
      `(allow file-read* ${[...readDirs, ...writeDirs].map(d => `(subpath ${q(d)})`).join(' ')})`].join('');
    return ['/usr/bin/sandbox-exec', ['-p', profile, cmd, ...args]];
  }
  if (process.platform === 'linux' && spawnSync('bwrap', ['--version']).status === 0) {
    const binds = [...readDirs.flatMap(d => ['--ro-bind', d, d]), ...writeDirs.flatMap(d => ['--bind', d, d])];
    return ['bwrap', ['--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp', ...(home ? ['--tmpfs', home] : []),
      ...binds, '--unshare-all', '--die-with-parent', cmd, ...args]];
  }
  throw new Error('no sandbox here (macOS sandbox-exec or Linux bwrap): model-written code is never run without one');
}
