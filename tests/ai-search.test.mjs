// The web search option of server/ai.js, against a stand-in for the provider: what is asked, and what comes back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scanModel, lookupModel } from '../server/ai.js';

const env = base => ({ SCAN_BASE_URL: base, SCAN_API_KEY: 'k', SCAN_MODEL: 'm/x' });
test('one search with a fixed engine; the addresses of the results and the price come back', async t => {
  let body;
  t.mock.method(globalThis, 'fetch', async (_u, o) => {
    body = JSON.parse(o.body);
    const ev = [{ choices: [{ delta: { content: 'https://a.com/1' } }] }, { choices: [{ delta: { annotations: [{ type: 'url_citation', url_citation: { url: 'https://a.com/1', title: 't' } }, { url_citation: { url: 'https://a.com/1' } }, { url_citation: { url: 'https://b.com/2' } }] } }] },
      { choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 10, cost: 0.0081 } }];
    return new Response(ev.map(e => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n');
  });
  let urls, usage;
  const text = await scanModel(env('https://openrouter.ai/api/v1')).ask([{ role: 'user', content: 'q' }], { search: 8, onFound: u => { urls = u; }, onUsage: u => { usage = u; } });
  assert.equal(text, 'https://a.com/1');
  assert.deepEqual(urls, ['https://a.com/1', 'https://b.com/2']);
  assert.equal(usage.usd, 0.0081);
  assert.deepEqual(body.plugins, [{ id: 'web', engine: 'exa', max_results: 8 }]);
  await scanModel(env('https://openrouter.ai/api/v1')).ask([{ role: 'user', content: 'q' }]);
  assert.equal('plugins' in body, false, 'every other call is as before');
  await assert.rejects(scanModel(env('https://api.moonshot.ai/v1')).ask([{ role: 'user', content: 'q' }], { search: 8 }), /no web search/);
});

test('the colour look-up is not held to a small fixed reply limit', async t => {
  const real = globalThis.fetch; t.after(() => { globalThis.fetch = real; });
  let sent = null;
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith('/models')) return new Response(JSON.stringify({ data: [{ id: 'small/model', top_provider: { max_completion_tokens: 32000 } }] }));
    sent = JSON.parse(init.body);
    return new Response('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
  };
  await lookupModel({ SCAN_BASE_URL: 'https://openrouter.ai/api/v1', SCAN_API_KEY: 'k', SCAN_ASK_MODEL: 'small/model' }).ask([{ role: 'user', content: 'x' }], { search: 8 });
  assert.equal(sent.max_tokens, 32000);
});
