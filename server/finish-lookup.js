// Finds the colours a guide's product comes in: a web search proposes pages, code reads and judges them.
//   1. search    the small model runs one web search with the maker, the name and the article number. Only the addresses
//                of the search results are used, never what the model writes about them.
//   2. fetch     server/safe-fetch.js: public pages only, robots.txt, limits.
//   3. judge     server/product-page.js: is it this product (matchPage), and which colours are listed (finishesOf).
// Off unless FINISH_LOOKUP=1 for scans; scripts/finishes.mjs runs it by hand for one guide. Whatever goes wrong, the
// guide is simply left without a colour list.
import { pageGetter, checkUrl } from './safe-fetch.js';
import { wanted, searchable, pageFacts, matchPage, finishesOf } from './product-page.js';

export const lookupOn = (env = process.env) => env.FINISH_LOOKUP === '1';
const MAX_PAGES = 4;
const clean = s => String(s ?? '').replace(/[^\p{L}\p{N}\s./-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

/** The question for the search. Only what the manual prints about the product goes out. */
export function searchPrompt(guide, article) {
  const lines = [['Maker', guide.company], ['Product', guide.furniture || guide.product], ...(guide.furniture ? [['Title', guide.product]] : []), ['Article number', article]].map(([k, v]) => [k, clean(v)]).filter(([, v]) => v);
  return `Search the web once for the product page of this piece of furniture: the maker's or a shop's own page where it is sold, showing its colours. Not a review, a video, a marketplace listing or a manual archive.
${lines.map(([k, v]) => `${k}: ${v}`).join('\n')}
Reply with only the addresses of the pages that fit, best first, one per line, at most 5. No other text.`;
}
/** Pages to try, from a search: the results first in the order the model ranked them, the maker's own site before shops. */
export function candidates(found, reply, w) {
  const urls = [], add = u => { try { const c = checkUrl(u).href; if (!urls.includes(c) && !/\.pdf($|\?)/i.test(c)) urls.push(c); } catch { /* not a usable address */ } };
  const results = new Set(found.map(u => { try { return checkUrl(u).href; } catch { return ''; } }));
  // the model may only choose among real search results; an address it made up is not one
  for (const m of String(reply).matchAll(/https?:\/\/[^\s<>()"'\]]+/g)) { const u = m[0].replace(/[.,;]+$/, ''); try { if (results.has(checkUrl(u).href)) add(u); } catch { /* skip */ } }
  found.forEach(add);
  const makers = u => w.maker.some(m => new URL(u).hostname.replace(/^www\./, '').split('.').includes(m));
  return [...urls.filter(makers), ...urls.filter(u => !makers(u))].slice(0, MAX_PAGES);
}

/** Tries pages one after another until one is surely this product. → { finishes, url, tried: [{ url, why }] } */
export async function fromPages(guide, urls, { article, get = pageGetter() } = {}) {
  const w = wanted(guide, article), tried = [];
  for (const url of urls) {
    try {
      const page = await get(url), facts = pageFacts(page.html, page.url), m = matchPage(w, facts);
      if (!m.ok) { tried.push({ url, why: m.why }); continue; }
      const finishes = finishesOf(w, facts);
      tried.push({ url, why: finishes.length ? m.why : `${m.why}, but no colour name we know` });
      if (finishes.length) return { finishes, url: page.url, tried };
    } catch (e) { tried.push({ url, why: e.message }); }
  }
  return { finishes: [], url: null, tried };
}

/** search(prompt) → { reply, urls } is the paid part (server/ai.js, ask with { search }). */
export async function lookupFinishes(guide, { article, search, get } = {}) {
  const w = wanted(guide, article);
  if (!searchable(w)) return { finishes: [], url: null, tried: [], why: 'the manual names neither an article number nor a maker and product name' };
  const { reply, urls } = await search(searchPrompt(guide, article));
  return fromPages(guide, candidates(urls, reply, w), { article, get });
}
/** The manual's own colours stay and come first; the page adds what is missing. */
export function mergeFinishes(guide, fromPage) {
  const own = (guide.finishes || []).filter(f => f.source !== 'page');
  const has = f => own.some(o => o.name.toLowerCase() === f.name.toLowerCase() || (!o.front && !o.top && !o.parts && JSON.stringify(o.body) === JSON.stringify(f.body)));
  return [...own, ...fromPage.filter(f => !has(f))];
}
