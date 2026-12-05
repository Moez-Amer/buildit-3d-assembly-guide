import test from 'node:test';
import assert from 'node:assert/strict';
import { createSupabaseGuideStore, GuideStorageError } from '../server/guide-repository.js';
import { canViewGuide, ownsGuide, teamLook, guideForResponse, asyncRoute, withAccountLock } from '../server/guide-access.js';
import { memorySupabase } from './helpers/memory-supabase.mjs';

const guide = () => ({ id: 'sample-guide', product: 'Cabinet', created: '2026-11-01T12:00:00.000Z',
    steps: [{ title: 'Fit board', need: [['A', 1]], text: 'Fit A.' }], parts: { A: { qty: 1, size_mm: [1, 2, 3] } },
    panels: [], hardware: [], nested: { number: 2, flag: true, empty: null } });
const metadata = { ownerId: 'owner-a', isPublic: false };
function fixture() {
    const memory = memorySupabase();
    const store = createSupabaseGuideStore(() => memory.client);
    return { memory, store };
}

test('full JSON survives a new store instance without any local guide file or SQLite row', async () => {
    const { memory, store } = fixture();
    const original = guide();
    await store.saveProcessedGuide(original, metadata);
    const restarted = createSupabaseGuideStore(() => memory.client);
    assert.deepStrictEqual(await restarted.getProcessedGuide(original.id), original);
    assert.equal((await restarted.getGuideRecord(original.id)).owner, metadata.ownerId);
    assert.equal(memory.rows.size, 1);
});

test('guide creation requires explicit trusted metadata and a stable creation timestamp', async () => {
    const { memory, store } = fixture();
    await assert.rejects(store.saveProcessedGuide(guide()), /trusted ownerId/);
    await assert.rejects(store.saveProcessedGuide({ ...guide(), created: undefined }, metadata), /timestamp/);
    await assert.rejects(store.getGuideRecord('../escape'), /Invalid guide ID/);
    assert.equal(memory.requests, 0);
});

test('retrying an insert cannot reset publication, catalogue labels or ownership', async () => {
    const { store } = fixture();
    await store.saveProcessedGuide(guide(), metadata);
    await store.setProcessedGuidePublic(guide().id, true, { title: 'Published title', article: 'A-1' });
    const replay = await store.saveProcessedGuide(guide(), metadata);
    assert.equal(replay.public, 1);
    assert.equal(replay.title, 'Published title');
    assert.equal(replay.article, 'A-1');
    assert.equal(replay.owner, 'owner-a');
});

test('a different payload or owner cannot reuse an existing guide ID', async () => {
    const { store } = fixture();
    await store.saveProcessedGuide(guide(), metadata);
    await assert.rejects(store.saveProcessedGuide({ ...guide(), product: 'Different' }, metadata), { status: 409 });
    await assert.rejects(store.saveProcessedGuide(guide(), { ...metadata, ownerId: 'owner-b' }), { status: 409 });
    assert.equal((await store.getGuideRecord(guide().id)).product, 'Cabinet');
});

test('editing JSON preserves creation time, owner, publication and catalogue labels', async () => {
    const { store } = fixture();
    await store.saveProcessedGuide(guide(), { ...metadata, isPublic: true, title: 'Title', article: 'Article' });
    const changed = await store.updateProcessedGuide({ ...guide(), created: '2026-11-29T00:00:00Z', product: 'Edited' });
    assert.equal(changed.created, guide().created);
    assert.equal(changed.payload.created, guide().created);
    assert.equal(changed.owner, metadata.ownerId);
    assert.equal(changed.public, 1);
    assert.equal(changed.title, 'Title');
    assert.equal(changed.article, 'Article');
    assert.equal(changed.product, 'Edited');
});

test('missing guides differ from a storage outage, and failed deletes retain the row', async () => {
    const { memory, store } = fixture();
    assert.equal(await store.getGuideRecord('missing'), null);
    await assert.rejects(store.setProcessedGuidePublic('missing', true), { status: 404 });
    await store.saveProcessedGuide(guide(), metadata);
    memory.fault = new Error('private provider diagnostic');
    for (const operation of [() => store.getGuideRecord(guide().id), () => store.deleteProcessedGuide(guide().id)]) {
        await assert.rejects(operation(), e => e instanceof GuideStorageError && e.status === 503 && !e.message.includes('private'));
    }
    assert.equal(memory.rows.size, 1);
    memory.fault = null;
    await store.deleteProcessedGuide(guide().id);
    assert.equal(await store.getGuideRecord(guide().id), null);
    await store.deleteProcessedGuide(guide().id);
});

test('a response lost after commit leaves a recoverable record and can be retried safely', async () => {
    const { memory, store } = fixture();
    memory.commitThenFail = true;
    await assert.rejects(store.saveProcessedGuide(guide(), metadata), { code: 'guide_storage' });
    assert.equal(memory.rows.size, 1);
    await store.saveProcessedGuide(guide(), metadata);
    assert.deepStrictEqual(await store.getProcessedGuide(guide().id), guide());
});

test('listing fetches all pages and applies the owner filter', async () => {
    const { memory, store } = fixture();
    for (let i = 0; i < 1205; i++) memory.rows.set(`g-${i}`, { id: `g-${i}`, owner_id: 'owner-a',
        product: 'Cabinet', step_count: 1, created_at: guide().created, is_public: false, title: null, article: null,
        updated_at: guide().created });
    memory.rows.set('other', { ...memory.rows.get('g-0'), id: 'other', owner_id: 'owner-b' });
    const rows = await store.listGuideRows({ ownerId: 'owner-a' });
    assert.equal(rows.length, 1205);
    assert.ok(rows.every(r => r.owner === 'owner-a'));
    assert.equal(memory.requests, 3);
});

test('private/public guide and original-manual permissions retain the existing behavior', () => {
    const owner = { id: 'owner-a' }, outsider = { id: 'outsider' }, admin = { id: 'admin' };
    const privateRow = { id: 'g', owner: 'owner-a', public: 0 }, publicRow = { ...privateRow, public: 1 };
    assert.equal(canViewGuide(null, privateRow, false), false);
    assert.equal(canViewGuide(outsider, privateRow, false), false);
    assert.equal(canViewGuide(owner, privateRow, false), true);
    assert.equal(canViewGuide(admin, privateRow, true), true);
    assert.equal(canViewGuide(null, publicRow, false), true);
    assert.equal(ownsGuide(null, publicRow, false), false);
    assert.equal(ownsGuide(outsider, publicRow, false), false);
    assert.equal(ownsGuide(owner, publicRow, false), true);
    assert.equal(teamLook(admin, privateRow, true), true);
    assert.equal(teamLook(admin, publicRow, true), false);
});

test('ordinary and public responses omit private diagnostics and do not mutate saved JSON', () => {
    const original = { ...guide(), cost: {}, model: 'internal', check: {}, billing: {}, manual: { pdf: true } };
    const publicCopy = guideForResponse(original);
    for (const key of ['cost', 'model', 'check', 'billing', 'manual']) assert.ok(!Object.hasOwn(publicCopy, key));
    assert.ok(guideForResponse(original, { manual: true }).manual);
    assert.deepStrictEqual(guideForResponse(original, { manual: true, admin: true }), original);
    assert.ok(original.billing);
});

test('Express 4 async failures are forwarded to the error handler', async () => {
    const expected = new GuideStorageError(new Error('offline'));
    let forwarded;
    await asyncRoute(async () => { throw expected; })({}, {}, e => { forwarded = e; });
    assert.equal(forwarded, expected);
});

test('account deletion waits for an in-flight save and the lock recovers after rejection', async () => {
    const order = [];
    let release;
    const blocked = new Promise(resolve => { release = resolve; });
    const save = withAccountLock('account', async () => { order.push('save started'); await blocked; order.push('save acknowledged'); });
    const deletion = withAccountLock('account', async () => { order.push('account deleted'); });
    await Promise.resolve(); await Promise.resolve();
    assert.deepStrictEqual(order, ['save started']);
    release();
    await Promise.all([save, deletion]);
    assert.deepStrictEqual(order, ['save started', 'save acknowledged', 'account deleted']);
    await assert.rejects(withAccountLock('account', async () => { throw new Error('failed'); }), /failed/);
    assert.equal(await withAccountLock('account', async () => 'available'), 'available');
});