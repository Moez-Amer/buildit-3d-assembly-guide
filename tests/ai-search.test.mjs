// The web search option of server/ai.js, against a stand-in for the provider: what is asked, and what comes back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scanModel } from '../server/ai.js';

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
