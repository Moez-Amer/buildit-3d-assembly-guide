// Reads a product's web page for one thing: which colours the product comes in. Everything here is plain code. No
// model ever sees the page, so nothing written on it can instruct one, and the only words that leave this file are
// colour names made of words we know (web/src/finishes.js) and the page's address. No pictures, no descriptions.
import { toneFromWords, isColourWord } from '../web/src/finishes.js';

const plain = s => String(s ?? '').toLowerCase().replace(/ß/g, 'ss').replace(/ø/g, 'o').normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
const words = s => plain(s).split(/[^a-z0-9]+/).filter(Boolean);
const ENT = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', auml: 'ä', ouml: 'ö', uuml: 'ü', szlig: 'ß' };
const text = (s, max = 200) => (typeof s === 'string' || typeof s === 'number' ? String(s) : '').slice(0, max * 4).replace(/<[^>]*>/g, ' ')
  .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => { if (e[0] !== '#') return ENT[e.toLowerCase()] ?? ' '; const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 31 && n < 0x110000 ? String.fromCodePoint(n) : ' '; })
  .replace(/\s+/g, ' ').trim().slice(0, max);

// ---- what we look for
const KINDS = [ // kinds of furniture, most telling words first
  ['nightstand', /\b(night ?stand|bedside|nachttisch|nachtkastchen)/], ['shoes', /\b(shoe|schuh)/], ['wardrobe', /\b(wardrobe|kleiderschrank|armoire)/],
  ['chest', /\b(chest|dresser|drawer unit|kommode|schubladenkommode)/], ['tv', /\b(tv|media|lowboard|fernseh)/], ['desk', /\b(desk|schreibtisch|bureau)/],
  ['chair', /\b(chair|stool|stuhl|hocker|sessel|\w+stuhl)/], ['table', /\b(table|tisch|\w+tisch)/], ['bed', /\b(bed|bett|\w+bett)\b/],
  ['shelf', /\b(book ?case|shel(f|ves|ving)( unit)?|regal|\w+regal|rack)/], ['cabinet', /\b(cabinet|cupboard|sideboard|highboard|vitrine|schrank|\w+schrank|frame|korpus)/],
];
const kindOf = s => KINDS.find(([, re]) => re.test(plain(s)))?.[0] || null;
const COUNTS = [['drawer', 'drawers?|schublade[n]?|schubkasten'], ['door', 'doors?|turen|tueren|tur|turig'], ['shelf', 'shelves|shelf|boden|facher|ebenen|fach'], ['seat', 'seats?|sitzer|seater']];
const counts = s => { const t = plain(s), out = {}; for (const [k, re] of COUNTS) { const m = t.match(new RegExp(`\\b(\\d{1,2})[\\s-]*(?:x\\s*)?(?:${re})\\b`)); if (m) out[k] = Number(m[1]); } return out; };
const COMMON_WORDS = new Set(('the a an of and with for in on by from mit und fur aus von der die das zum tall low high wide narrow small large big new article number model not readable ok set piece pieces unit units side sided top '
  + 'office gaming dining kitchen living bed bath room hall outdoor garden storage modern wooden wood metal glass white black grey gray brown oak pine walnut footrest '
  + 'speed fan lamp mirror bench sofa drawer drawers door doors shelf shelves leg legs').split(' '));
/** What a guide says about its product: { maker, names (its own names, "hemnes"), kind, counts, codes (article numbers) }. */
export function wanted(guide, article = null) {
  const title = [guide.furniture, guide.product, article].filter(Boolean).join(' '), maker = words(guide.company).filter(w => w.length > 1 && !/^(gmbh|ag|kg|co|ltd|inc|company)$/.test(w));
  const codes = new Set();
  // AA-2406539-4: the last short number is the edition of the manual, the page may show another one
  for (const m of title.matchAll(/\b([a-z]{1,4}[- ]?)?(\d{6,9})(?:-\d{1,2}){0,2}\b/gi)) codes.add(m[2]);
  for (const m of title.matchAll(/\b\d{3}\.\d{3}\.\d{2}\b/g)) codes.add(m[0].replace(/\./g, ''));
  for (const m of title.matchAll(/\b(?=[A-Z0-9-]*\d{2})(?=[A-Z0-9-]*[A-Z]{2})[A-Z][A-Z0-9]{1,6}-?\d[A-Z0-9]{1,8}\b/g)) if (!/^AA-?\d/.test(m[0]) && m[0].replace('-', '').length >= 5) codes.add(plain(m[0]).replace(/-/g, ''));
  const names = [...new Set(words(title.replace(/\([^)]*\)/g, ' ')))].filter(w => /^[a-z]{4,}$/.test(w) && !COMMON_WORDS.has(w) && !maker.includes(w) && !isColourWord(w) && !kindOf(w));
  return { maker, names, kind: kindOf(guide.furniture || guide.product), counts: counts(title), codes: [...codes].slice(0, 12) };
}
/** Is there enough to look for? An article number, or the maker and the product's own name. */
export const searchable = w => w.codes.length > 0 || (w.maker.length > 0 && w.names.length > 0);

// ---- what the page says
const list = v => (Array.isArray(v) ? v : v == null ? [] : [v]);
function jsonLd(html) {
  const out = [];
  let n = 0;
  const walk = (v, depth) => {
    if (!v || typeof v !== 'object' || depth > 6 || ++n > 4000) return;
    if (Array.isArray(v)) return v.slice(0, 200).forEach(x => walk(x, depth + 1));
    const type = list(v['@type']).map(String);
    if (type.some(t => /(^|\/)(Product|ProductGroup|ProductModel|IndividualProduct)$/.test(t))) { out.push(v); return; }
    for (const k of ['@graph', 'mainEntity', 'mainEntityOfPage']) walk(v[k], depth + 1);
  };
  // found step by step, not with one regular expression: a page built to be slow to search stays quick
  const low = html.toLowerCase();
  for (let i = low.indexOf('ld+json'), k = 0; i >= 0 && k < 40; k++) {
    const a = low.indexOf('>', i) + 1, b = a ? low.indexOf('</script', a) : -1;
    if (b < 0) break;
    if (b - a < 2e6) try { walk(JSON.parse(html.slice(a, b)), 0); } catch { /* not valid: skip */ }
    i = low.indexOf('ld+json', b);
  }
  return out;
}
const same = (a, b) => { try { const f = u => { const x = new URL(u); return x.hostname.replace(/^www\./, '') + x.pathname.replace(/\/$/, ''); }; return f(a) === f(b); } catch { return false; } };
const idsOf = p => ['sku', 'mpn', 'gtin', 'gtin13', 'gtin8', 'gtin12', 'gtin14', 'productID', 'model'].map(k => plain(text(p[k], 40)).replace(/[^a-z0-9]/g, '')).filter(Boolean);
const urlOf = p => (typeof p.url === 'string' ? p.url : list(p.offers).map(o => o?.url).find(u => typeof u === 'string')) || '';
/** The facts of a product page, or null when it is not the page of one product. */
export function pageFacts(html, url) {
  html = String(html).slice(0, 6e6);
  const meta = k => text(html.match(new RegExp(`<meta[^>]{0,200}(?:property|name)=["']${k}["'][^>]{0,40}content="([^"]{0,300})"`, 'i'))?.[1]);
  const found = jsonLd(html), group = found.find(p => list(p['@type']).some(t => /ProductGroup$/.test(t)) || p.hasVariant);
  const main = group || (found.length === 1 ? found[0] : found.find(p => same(urlOf(p), url)));
  if (!main && meta('og:type') !== 'product') return null;
  const variants = list(main?.hasVariant).slice(0, 80).filter(v => v && typeof v === 'object')
    .map(v => ({ name: text(v.name), color: text(v.color, 60), size: text(v.size, 40), ids: idsOf(v), own: same(urlOf(v), url) }));
  const own = variants.find(v => v.own);
  const host = new URL(url).hostname.toLowerCase();
  return { url, host, name: [own?.name, text(main?.name), meta('og:title'), text(html.match(/<h1\b[^>]{0,300}>([\s\S]{0,600}?)<\/h1>/i)?.[1])].filter(Boolean).join(' | ').slice(0, 500),
    maker: [text(main?.brand?.name ?? main?.brand, 60), text(main?.manufacturer?.name ?? main?.manufacturer, 60), meta('og:site_name')].filter(Boolean).join(' '),
    color: own?.color || text(main?.color, 60), ids: [...idsOf(main || {}), ...variants.flatMap(v => v.ids)], variants, html };
}

/** Is this the page of the guide's product? { ok, why }. A wrong product is worse than none, so:
 *  - its own name ("HEMNES") must be in the page's product name, and nothing may contradict: another number of drawers
 *    or doors, or another kind of furniture, ends it at once;
 *  - and either the manual's article number is on the page, or the maker, the kind of furniture and at least one count
 *    ("8 drawers") all agree. A page without any of its own names needs the article number as the product's own number. */
export function matchPage(w, f) {
  if (!f) return { ok: false, why: 'not the page of one product' };
  const pageName = new Set(words(f.name)), c = counts(f.name), kind = kindOf(f.name);
  for (const k of Object.keys(w.counts)) if (c[k] != null && c[k] !== w.counts[k]) return { ok: false, why: `another number of ${k}s (${c[k]}, not ${w.counts[k]})` };
  if (w.kind && kind && w.kind !== kind) return { ok: false, why: `another kind of furniture (${kind}, not ${w.kind})` };
  const named = w.names.filter(n => pageName.has(n)), idHit = w.codes.find(x => f.ids.includes(x));
  // the number anywhere on the page (the manual to download carries it), not as a piece of a longer number
  const onPage = idHit || w.codes.find(x => new RegExp(`(^|[^a-z0-9])(?:aa-?)?${x.replace(/[^a-z0-9]/g, '')}(?![a-z0-9])`, 'i').test(f.html));
  if (w.names.length && !named.length) return { ok: false, why: `the page's product is not called ${w.names[0].toUpperCase()}` };
  if (idHit || (onPage && named.length)) return { ok: true, why: `the article number ${onPage} is on the page` };
  if (!named.length) return { ok: false, why: 'the article number is not on the page' };
  const site = words(`${f.maker} ${f.host.replace(/\./g, ' ')}`), maker = w.maker.length > 0 && w.maker.every(m => site.includes(m));
  const agree = Object.keys(w.counts).filter(k => c[k] === w.counts[k]).length;
  if (maker && w.kind && kind === w.kind && agree) return { ok: true, why: 'maker, name, kind and count agree' };
  return { ok: false, why: 'not sure enough: no article number, and maker, kind and count do not all agree' };
}

// the colour at the end of a page address: ["…/hemnes-8-drawer-dresser", "white stain"] from ".../hemnes-8-drawer-dresser-white-stain-105761…/"
function slugColour(href) {
  let u; try { u = new URL(href); } catch { return null; }
  const parts = u.pathname.replace(/\/$/, '').split('/'), last = parts.pop().split('-').filter(Boolean);
  if (last.length > 1 && /^[a-z]?\d{5,}$/i.test(last.at(-1))) last.pop(); // the shop's own number
  const colour = [];
  while (last.length > 1 && isColourWord(last.at(-1))) colour.unshift(last.pop());
  return colour.length ? { stem: `${u.hostname}${parts.join('/')}/${last.join('-')}`, colour: colour.join(' ') } : null;
}
const title = s => { const t = s.toLowerCase().replace(/\bblack brown\b/, 'black-brown'); return t.charAt(0).toUpperCase() + t.slice(1); };
/** The colours a matched page lists for this product: [{ name, source: "page", url, body }]. Colour names with a word we
 *  do not know, or that name two colours, are left out rather than guessed. */
export function finishesOf(w, f) {
  const names = [];
  if (f.variants.length) {
    // a group can hold other sizes too: the article numbers in the manual say which ones are this product, else the size does
    const listed = f.variants.filter(v => v.ids.some(i => w.codes.includes(i))), own = f.variants.find(v => v.own);
    const pick = listed.length > 1 ? listed : own ? f.variants.filter(v => v.size === own.size) : new Set(f.variants.map(v => v.size)).size === 1 ? f.variants : listed;
    names.push(...pick.map(v => v.color));
  }
  // the other colours as links on the page: the same address up to the colour words at its end
  const here = slugColour(f.url);
  if (here) {
    names.push(here.colour);
    for (const m of f.html.matchAll(/https?:\/\/[^\s"'<>\\]{5,300}|href=["'](\/[^\s"'<>\\]{1,300})/gi)) {
      let href; try { href = new URL(m[1] || m[0], f.url).href; } catch { continue; }
      const s = slugColour(href);
      if (s && s.stem === here.stem) names.push(s.colour);
    }
  }
  if (f.color) names.push(f.color);
  // the fuller name wins over the short one that the same colour also has ("White stain" over the shop's filter word "white")
  const out = [];
  for (const n of [...new Set(names.map(x => title(x)))]) {
    const body = toneFromWords(n);
    if (body && n.length <= 40 && !out.some(o => JSON.stringify(o.body) === JSON.stringify(body))) out.push({ name: n, source: 'page', url: f.url.split('?')[0], body });
  }
  const own = here && toneFromWords(here.colour);
  return out.filter(o => !(here && f.color && o.name === title(f.color) && own && JSON.stringify(o.body) !== JSON.stringify(own))).slice(0, 12);
}
