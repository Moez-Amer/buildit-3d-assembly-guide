// The longest reply a scan model may write, and what happens to a reply that is cut off (server/ai.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { scanModel } from '../server/ai.js';

const env = { SCAN_BASE_URL: 'https://openrouter.ai/api/v1', SCAN_API_KEY: 'test', SCAN_MODEL: 'maker/model' };
const reply = (text, finish) => [
  { choices: [{ delta: { content: text }, finish_reason: finish }] },
  { usage: { prompt_tokens: 10, completion_tokens: 90, completion_tokens_details: { reasoning_tokens: 60 }, cost: 0.01 }, choices: [] }
].map(e => `data: ${JSON.stringify(e)}\n\n`).join('');

async function run(settings, { models = [{ id: 'maker/model', top_provider: { max_completion_tokens: 128000 } }], finish = 'stop', options = {} } = {}) {
  const real = globalThis.fetch, sent = [], used = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith('/models')) { if (!models) throw new Error('offline'); return Response.json({ data: models }); }
    sent.push(JSON.parse(init.body));
    return new Response(reply('{"steps":[', finish));
  };
  try {
    const ai = scanModel({ ...env, ...settings });
    const out = await ai.ask([{ role: 'user', content: 'x' }], { onUsage: u => used.push(u), ...options }).catch(e => e);
    return { out, max: sent[0].max_tokens, used: used[0] };
  } finally { globalThis.fetch = real; }
}

test('a scan may use the longest reply the model can write', async () => assert.equal((await run({})).max, 128000));
test('a limit set by hand counts, but never above the model\'s own', async () => {
  assert.equal((await run({ SCAN_MAX_TOKENS: '50000' })).max, 50000);
  assert.equal((await run({ SCAN_MAX_TOKENS: '900000' })).max, 128000);
});
test('one call may ask for less', async () => assert.equal((await run({}, { options: { maxTokens: 1500 } })).max, 1500));
test('a model list that cannot be read does not stop the scan', async () => assert.equal((await run({}, { models: null })).max, 64000));
test('a reply that is cut off comes with what was written, and its thinking is counted', async () => {
  const { out, used } = await run({}, { finish: 'length' });
  assert.match(out.message, /too long/);
  assert.equal(out.partial, '{"steps":[');
  assert.equal(used.thinking, 60);
});
