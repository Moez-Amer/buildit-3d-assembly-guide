import test from 'node:test';
import assert from 'node:assert/strict';
import { createSupabaseRatingStore, RatingStorageError } from '../server/rating-repository.js';
import { memorySupabase } from './helpers/memory-supabase.mjs';

const A = '0b3a2f0e-1111-4c1d-9a51-000000000001', B = '0b3a2f0e-2222-4c1d-9a51-000000000002';
function fixture() {
    const memory = memorySupabase();
    return { memory, store: createSupabaseRatingStore(() => memory.client) };
}

test('a rating is saved once per person and guide; saving again changes it and keeps its first time', async () => {
    const { memory, store } = fixture();
    const first = await store.saveRating({ guideId: 'g1', userId: A, stars: 4, comment: 'Good', product: 'Shelf' });
    assert.equal(first.stars, 4);
    const created = [...memory.tables.guide_ratings.values()][0].created_at;
    await new Promise(r => setTimeout(r, 5));
    const second = await store.saveRating({ guideId: 'g1', userId: A, stars: 2, comment: '' });
    assert.deepEqual({ stars: second.stars, comment: second.comment }, { stars: 2, comment: '' });
    assert.equal(memory.tables.guide_ratings.size, 1);
    assert.equal([...memory.tables.guide_ratings.values()][0].created_at, created);
    assert.deepEqual(await store.ratingOf('g1', A), second);
    assert.equal(await store.ratingOf('g1', B), null);
});

test('summaries give count and average per guide, and zero for guides nobody rated', async () => {
    const { store } = fixture();
    await store.saveRating({ guideId: 'g1', userId: A, stars: 5 });
    await store.saveRating({ guideId: 'g1', userId: B, stars: 4 });
    await store.saveRating({ guideId: 'g2', userId: A, stars: 1 });
    const sums = await store.ratingSummaries(['g1', 'g2', 'g3', 'g1', '../bad']);
    assert.deepEqual(Object.fromEntries(sums), {
        g1: { ratings: 2, average: 4.5 }, g2: { ratings: 1, average: 1 }, g3: { ratings: 0, average: null } });
    const all = await store.allRatingSummaries();
    assert.equal(all[0].guide_id, 'g1');
    assert.equal(all[0].five, 1);
});

test('comments never include who wrote them, and empty comments are left out', async () => {
    const { store } = fixture();
    await store.saveRating({ guideId: 'g1', userId: A, stars: 5, comment: 'Clear steps' });
    await store.saveRating({ guideId: 'g1', userId: B, stars: 3 });
    const comments = await store.ratingComments();
    assert.equal(comments.length, 1);
    assert.equal(comments[0].comment, 'Clear steps');
    assert.equal('user_id' in comments[0], false);
});

test('ratings of one guide or one person are deleted, nothing else', async () => {
    const { memory, store } = fixture();
    await store.saveRating({ guideId: 'g1', userId: A, stars: 5 });
    await store.saveRating({ guideId: 'g1', userId: B, stars: 4 });
    await store.saveRating({ guideId: 'g2', userId: A, stars: 3 });
    await store.deleteRatings({ guideId: 'g1' });
    assert.deepEqual([...memory.tables.guide_ratings.values()].map(r => r.guide_id), ['g2']);
    await store.deleteRatings({ userId: A });
    assert.equal(memory.tables.guide_ratings.size, 0);
    await assert.rejects(store.deleteRatings({}), /Name a guide or a person/);
    await assert.rejects(store.deleteRatings({ guideId: 'g1', userId: A }), /Name a guide or a person/);
});

test('bad input is refused before any request', async () => {
    const { memory, store } = fixture();
    await assert.rejects(store.saveRating({ guideId: 'g1', userId: A, stars: 6 }), /Stars/);
    await assert.rejects(store.saveRating({ guideId: 'g1', userId: A, stars: 3, comment: 'x'.repeat(501) }), /comment/);
    await assert.rejects(store.ratingOf('../x', A), /Invalid guide ID/);
    await assert.rejects(store.ratingOf('g1', 'a b'), /Invalid user ID/);
    assert.equal(memory.requests, 0);
});

test('a storage failure becomes one clear 503 error', async () => {
    const { memory, store } = fixture();
    memory.fault = new Error('network down');
    await assert.rejects(store.ratingOf('g1', A), e => e instanceof RatingStorageError && e.status === 503 && e.code === 'rating_storage');
});

test('the one-time import keeps the original times', async () => {
    const { memory, store } = fixture();
    await store.importRating({ guide_id: 'g1', user_id: A, stars: 3, comment: 'old', product: null, company: null,
        created: '2026-11-28T10:00:00.000Z', updated: '2026-11-29T10:00:00.000Z' });
    const row = [...memory.tables.guide_ratings.values()][0];
    assert.equal(row.created_at, '2026-11-28T10:00:00.000Z');
    assert.equal(row.updated_at, '2026-11-29T10:00:00.000Z');
});
