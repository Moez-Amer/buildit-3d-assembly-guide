// Which colours does a stored guide's product come in? Reads them from the product's web page (server/finish-lookup.js).
//   node scripts/finishes.mjs <guide id> --url <page>     read this page (free: no model, no search)
//   node scripts/finishes.mjs <guide id> --search         find the page with one web search (costs about $0.01)
//   node scripts/finishes.mjs <guide id> --file <json>    a list of colours written by hand (format: ../web/src/finishes.js);
//                                                         it replaces the whole list the guide has
//   … --apply                                             save the colours in the guide; without it nothing is changed
//   … --clear --apply                                     take colours that came from a page out again
//   … --article "…"                                       an article number the guide does not have in its title
// Without --url, --search and --file it only shows what it would look for.
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { normalizeGuide } from '../web/src/guide.js';
import { finishKind } from '../web/src/finishes.js';
import { getGuideRecord, updateProcessedGuide } from '../server/guide-store.js';
import { lookupModel } from '../server/ai.js';
import { wanted, searchable } from '../server/product-page.js';
import { lookupFinishes, fromPages, mergeFinishes, searchPrompt } from '../server/finish-lookup.js';

const args = process.argv.slice(2), flag = k => { const i = args.indexOf(k); return i >= 0 && !!args.splice(i, 1); };
const opt = k => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : null; };
const url = opt('--url'), file = opt('--file'), articleArg = opt('--article'), search = flag('--search'), apply = flag('--apply'), clear = flag('--clear'), [id] = args;
if (!id || args.length > 1) { console.log('Usage: node scripts/finishes.mjs <guide id> [--url <page> | --search | --file <json> | --clear] [--article "…"] [--apply]'); process.exit(1); }

const row = await getGuideRecord(id);
if (!row) { console.log('Guide not found:', id); process.exit(1); }
const stored = row.payload, guide = normalizeGuide(structuredClone(stored)), article = articleArg || row.article || null, w = wanted(guide, article);
console.log(`${guide.product}\n  looks for: ${[w.maker.join(' '), w.names.join(' '), w.kind, ...Object.entries(w.counts).map(([k, n]) => `${n} ${k}s`), ...w.codes].filter(Boolean).join(', ') || 'nothing to go by'}`);
if (!finishKind(guide)) console.log('  Note: this guide has no boards or upholstery, so a colour would change nothing.');

let r = { finishes: [], tried: [] };
if (clear) { /* nothing to look up */ }
else if (file) {
  const list = JSON.parse(await readFile(file, 'utf8')), kept = normalizeGuide({ ...structuredClone(stored), finishes: list }).finishes || [];
  const bad = list.filter(f => !kept.some(k => k.name === f.name && Object.keys(k.parts || {}).length === Object.keys(f.parts || {}).length));
  if (bad.length) { console.log(`  Not used, a colour does not fit this guide or the format: ${bad.map(f => f.name).join(', ')}`); process.exit(1); }
  r.finishes = kept;
}
else if (url) r = await fromPages(guide, [url], { article });
else if (search) {
  if (!searchable(w)) { console.log('  Not searched: no article number, and no maker with a product name.'); process.exit(1); }
  const ai = lookupModel();
  if (!ai) { console.log('  No model is set up (.env).'); process.exit(1); }
  r = await lookupFinishes(guide, { article, search: async prompt => {
    let urls = [];
    const reply = await ai.ask([{ role: 'user', content: prompt }], { search: 8, signal: AbortSignal.timeout(45000), onFound: u => { urls = u; },
      onUsage: u => console.log(`  search: ${u.model}, ${u.input} in, ${u.output} out → ${u.usd == null ? 'no price' : '$' + u.usd.toFixed(4)}`) });
    return { reply, urls };
  } });
} else { console.log(`  Give --url <page> (free), --search (about $0.01) or --file <json>. The search would ask:\n\n${searchPrompt(guide, article)}`); process.exit(0); }

r.tried.forEach(t => console.log(`  ${t.url}\n    ${t.why}`));
const finishes = file ? r.finishes : mergeFinishes(guide, r.finishes);
console.log(finishes.length ? `  colours:\n${finishes.map(f => `    ${f.name}: ${JSON.stringify(f.body ?? f)} (${f.source})`).join('\n')}` : '  no colours');
if (!apply) { console.log('  Dry run: nothing saved. Add --apply to save.'); process.exit(0); }
if (!clear && !r.finishes.length) { console.log('  Nothing new to save.'); process.exit(1); }
const next = { ...stored };
if (finishes.length) next.finishes = normalizeGuide({ ...structuredClone(stored), finishes }).finishes; else delete next.finishes;
await updateProcessedGuide(next);
console.log('  Saved.');
