import test from 'node:test';
import assert from 'node:assert/strict';
import { createLibraryCards } from '../server/library-cards.js';

function fixture(ids) {
    const db = new Map(ids.map(id => [id, { id, public: 1, title: id, updated: 't1', payload: { product: id } }]));
    const seen = { reads: [], open: 0, most: 0 };
    const library = createLibraryCards({
        listGuideRows: async () => [...db.values()].filter(r => r.public).map(({ payload, ...row }) => row),
        getGuideRecord: async id => {
            seen.reads.push(id); seen.most = Math.max(seen.most, ++seen.open);
            await new Promise(r => setTimeout(r, 5));
            seen.open--;
            return db.get(id) ?? null;
        },
        makeCard: (id, g) => ({ id, product: g.product })
    });
    return { db, seen, list: () => library(ids.map(id => ({ id }))) };
}

test('guides are read together the first time and not again while they stay the same', async () => {
    const { seen, list } = fixture(['a', 'b', 'c']);
    assert.deepEqual((await list()).map(x => x.card.id), ['a', 'b', 'c']);
    assert.equal(seen.most, 3);
    await list();
    assert.equal(seen.reads.length, 3);
});

test('only a changed guide is read again', async () => {
    const { db, seen, list } = fixture(['a', 'b']);
    await list();
    db.set('b', { ...db.get('b'), title: 'New title', updated: 't2', payload: { product: 'edited' } });
    const cards = await list();
    assert.deepEqual(seen.reads, ['a', 'b', 'b']);
    assert.equal(cards[1].card.product, 'edited');
    assert.equal(cards[1].row.title, 'New title');
});

test('a guide made private or deleted is gone from the next answer', async () => {
    const { db, list } = fixture(['a', 'b', 'c']);
    await list();
    db.get('a').public = 0;
    db.delete('b');
    assert.deepEqual((await list()).map(x => x.card.id), ['c']);
});

test('a guide made private while the list is being read is left out', async () => {
    const library = createLibraryCards({ listGuideRows: async () => [{ id: 'a', public: 1, updated: 't1' }],
        getGuideRecord: async () => ({ id: 'a', public: 0, updated: 't2', payload: {} }), makeCard: id => ({ id }) });
    assert.deepEqual(await library([{ id: 'a' }]), []);
});
