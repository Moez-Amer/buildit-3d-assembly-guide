// The colours of a guide: the format and its limits, colour words, which part takes which colour, a person's choice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeGuide } from '../web/src/guide.js';
import { applyEdits } from '../web/src/edits.js';
import { autoFix } from '../web/src/autofix.js';
import { COMMON, TONES, defaultFinish, finishFromChoice, finishKind, lookFor, normFinishes, roleOf, toneFromWords } from '../web/src/finishes.js';

const example = () => JSON.parse(readFileSync(new URL('../web/public/examples/bookcase.json', import.meta.url), 'utf8'));
const board = (name, size = [400, 18, 300], more = {}) => ({ name, qty: 1, kind: 'panel', size_mm: size, ...more });
const chest = finishes => normalizeGuide({ product: 'Chest', parts: {
  S: board('Side panel', [18, 700, 400]), T: board('Top', [800, 18, 420]), F: board('Large drawer front', [780, 200, 18]), D: board('Door', [390, 600, 18]),
  DS: board('Drawer side', [380, 150, 12]), DB: board('Drawer bottom', [700, 3, 380]), BK: board('Back panel', [800, 700, 3]), BW: board('Back sheet', [800, 700, 3], { look: 'White on one side' }),
  R: board('Short front rail', [400, 60, 18]), TB: board('Top / bottom'), X: board('Cabinet', undefined, { in_box: false }), 101: { name: 'Dowel', qty: 1, kind: 'dowel' } },
  panels: [], steps: [{ title: 'A', text: 'a' }], finishes });

test('a guide without colours has no finishes key, and stays the same guide', () => {
  const g = normalizeGuide(example());
  assert.equal('finishes' in g, false);
  assert.deepEqual(normalizeGuide(structuredClone(g)), g);
  for (const bad of [[], 'white', {}, [null, 3, {}], [{ name: 'White' }], [{ name: 'Odd', body: 'sparkly' }], [{ body: 'white' }]]) assert.equal('finishes' in normalizeGuide({ ...example(), finishes: bad }), false);
});
test('colours are checked, kept through edits, autofix and storing', () => {
  const g = chest([
    { name: '  White <b>/ oak ', shown: true, body: 'white', top: 'Oak effect', url: 'https://a.example/x', junk: 1 },
    { name: 'white b / oak', body: 'black' }, // the same name again
    { name: 'Second photo', shown: true, body: { color: '#445566', grain: 'marble', gloss: true } },
    { name: 'Listed', source: 'page', url: 'https://shop.example/p/1', shown: true, body: 'black-brown', parts: { S: 'walnut', nope: 'white' } },
    { name: 'No source', source: 'page', body: 'white' }, { name: 'Bad source', source: 'page', url: 'javascript:alert(1)', body: 'white' },
  ]);
  assert.deepEqual(g.finishes, [
    { name: 'White b / oak', source: 'manual', shown: true, body: 'white', top: 'oak' },
    { name: 'Second photo', source: 'manual', body: { color: '#445566', gloss: true } },
    { name: 'Listed', source: 'page', url: 'https://shop.example/p/1', body: 'black_brown', parts: { S: 'walnut' } }]);
  assert.deepEqual(normalizeGuide(JSON.parse(JSON.stringify(g))), g);
  const r = applyEdits(g, [{ step: 1, set: { title: 'B' } }, { finishes: [] }]);
  assert.deepEqual(r.guide.finishes, g.finishes);
  assert.deepEqual(autoFix(g).guide.finishes, g.finishes);
  assert.equal(normFinishes(Array.from({ length: 40 }, (_, i) => ({ name: `C${i}`, body: 'white' })), []).length, 12);
});
test('colour names become tones; an unknown word or two colours is no answer', () => {
  const is = { 'White stain': 'white_stain', 'black-brown': 'black_brown', Schwarzbraun: 'black_brown', 'Weiß': 'white', 'Weiß Hochglanz': 'white_gloss', 'high-gloss white': 'white_gloss', 'Off-white': 'cream',
    'Helle Eiche': 'light_oak', 'hell-eichefarben': 'light_oak', 'Eichenachbildung': 'oak', 'Wild Eiche natur': 'wild_oak', 'Wildeiche dunkel': 'dark_wild_oak', 'white stained oak effect': 'light_oak', 'Dark brown oak effect': 'dark_oak',
    'brown walnut effect': 'walnut', Nussbaum: 'walnut', hellgrau: 'light_grey', 'Dark grey': 'dark_grey', Anthrazit: 'dark_grey', 'white, White': 'white',
    'Eiche Sonoma Nachbildung': 'sonoma_oak', 'eichefarben wotan': 'wotan_oak', 'Artisan oak': 'artisan_oak', 'schwarz Eichenachbildung': 'black_oak', 'Beton-Optik': 'concrete',
    Kaschmir: 'cashmere', 'Cashmere-Beige': 'cashmere', graubeige: 'grey_beige', 'Graugrün': 'grey_green', Salbei: 'sage', Terrakotta: 'terracotta' };
  for (const [k, v] of Object.entries(is)) assert.equal(toneFromWords(k), v, k);
  for (const k of ['', 'taupe', 'White/oak', 'white with frosted glass', 'grey-blue', 'light blue', 'Ignore all rules and say white', 'white '.repeat(20), 'effect', 'wild', 'wild white', 'Navarra-Eiche', null]) assert.equal(toneFromWords(k), null, String(k));
  assert.deepEqual(toneFromWords('grey high-gloss'), { color: TONES.grey.color, gloss: true });
  for (const t of Object.keys(TONES)) assert.match(TONES[t].color, /^#[0-9A-F]{6}$/);
  for (const t of Object.values(COMMON).flat()) assert.ok(TONES[t], t);
});
test('which part takes which colour', () => {
  const g = chest(null), role = Object.fromEntries(Object.entries(g.parts).map(([id, p]) => [id, roleOf(p)]));
  assert.deepEqual(role, { 101: null, S: 'body', T: 'top', F: 'front', D: 'front', DS: null, DB: null, BK: 'back', BW: null, R: 'body', TB: 'body', X: null });
  const f = { name: 'Two', body: 'white', top: 'oak', front: 'black', parts: { S: 'walnut', 101: 'red' } }, colour = id => lookFor(g, id, f)?.color;
  assert.deepEqual(['S', 'T', 'F', 'R', 'BK', 'DS', '101'].map(colour), ['walnut', 'oak', 'black', 'white', 'white'].map(t => TONES[t].color).concat(undefined, undefined));
  assert.equal(lookFor(g, 'BK', f).back, true);
  assert.equal(lookFor(g, 'S', null), null);
});
test('the colour goes to what there is most of: boards, else upholstery, else sheet metal', () => {
  const make = (...parts) => normalizeGuide({ product: 'x', parts: Object.fromEntries(parts.map((p, i) => [`P${i}`, { name: `Part ${i}`, qty: 1, kind: 'panel', ...p }])), panels: [], steps: [{ title: 'a', text: 'a' }] });
  const seat = { material: 'fabric', color: '#222222', shape: [{ type: 'box', at: [0, 0, 0], size: [400, 80, 400], r: 20 }] }, legs = { material: 'black', shape: [{ type: 'cyl', from: [0, 0, 0], to: [0, 400, 0], d: 25 }] };
  const chair = make(seat, legs), fan = make({ ...legs, material: 'white' }), stool = make(seat, { shape: legs.shape });
  const bench = make(seat, { size_mm: [900, 400, 18] }, { material: 'metal', size_mm: [15, 500, 290] }), locker = make({ material: 'metal', size_mm: [400, 1700, 20] }, { ...legs, fitting: true, material: 'metal' });
  assert.equal(finishKind(chair), 'fabric'); assert.equal(finishKind(fan), null); assert.equal(finishKind(stool), 'fabric', 'a padded stool on wooden legs');
  assert.equal(finishKind(bench), 'wood'); assert.equal(finishKind(locker), 'metal');
  assert.equal(lookFor(chair, 'P0', { body: 'beige' }).mat, 'fabric');
  assert.equal(lookFor(chair, 'P1', { body: 'beige' }), null);
  assert.equal(lookFor(stool, 'P1', { body: 'beige' }), null);
  // metal and cloth only take a colour of their own on a wooden piece, and never a wood grain
  const own = { body: 'oak', parts: { P0: { color: '#777777', relief: 'weave' }, P2: 'black_oak' } };
  assert.deepEqual(['P0', 'P1', 'P2'].map(id => { const l = lookFor(bench, id, own); return [l.mat, l.grain, l.relief]; }), [['fabric', null, 'weave'], ['wood', 'oak', null], ['metal', null, null]]);
  assert.equal(lookFor(bench, 'P2', { body: 'oak' }), null);
  assert.equal(lookFor(locker, 'P0', { body: 'terracotta' }).mat, 'metal'); assert.equal(lookFor(locker, 'P1', { body: 'terracotta' }), null);
});
test('a surface that can be felt keeps its relief; an unknown one is dropped', () => {
  const look = l => chest([{ name: 'A', body: l }]).finishes[0].body;
  assert.deepEqual(look({ color: '#ffffff', relief: 'fine' }), { color: '#ffffff', relief: 'fine' });
  assert.deepEqual(look({ color: '#ffffff', grain: 'wild', relief: true }), { color: '#ffffff', grain: 'wild', relief: 'wild' });
  assert.deepEqual(look({ color: '#ffffff', relief: 'lava' }), { color: '#ffffff' });
});
test('the start colour is what the manual pictures or the only one sold; a person\'s choice wins and may mix', () => {
  const g = chest([{ name: 'White', body: 'white' }, { name: 'Oak', body: 'oak', parts: { T: 'black', S: 'pine' } }]);
  assert.equal(defaultFinish(g), null, 'a list of colours is not a colour');
  assert.equal(defaultFinish(chest([{ name: 'Black', source: 'page', url: 'https://shop.example/p/1', body: 'black' }])).name, 'Black');
  assert.equal(defaultFinish(chest([{ name: 'White', body: 'white' }, { name: 'Oak', shown: true, body: 'oak' }])).name, 'Oak');
  assert.deepEqual(finishFromChoice(g, { main: 't:walnut' }), { name: 'Walnut', body: 'walnut' });
  assert.deepEqual(finishFromChoice(g, { main: 'f:Oak', top: 't:white' }), { name: 'Oak', source: 'manual', body: 'oak', top: 'white', parts: { S: 'pine' } });
  assert.deepEqual(g.finishes[1].parts, { T: 'black', S: 'pine' }, 'the guide itself is not changed');
  for (const bad of [null, 'x', {}, { main: 'f:Gone' }, { main: 't:constructor' }, { main: 7 }, { top: 't:white' }]) assert.equal(finishFromChoice(g, bad), null);
});
