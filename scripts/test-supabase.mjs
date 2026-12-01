import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
    saveProcessedGuide, getGuideRecord, getProcessedGuide, updateProcessedGuide,
    setProcessedGuidePublic, deleteProcessedGuide
} from '../server/guide-store.js';

const source = JSON.parse(await readFile(process.argv[2] ?? new URL('../web/public/examples/bookcase.json', import.meta.url), 'utf8'));
const id = 'storage-test-' + randomUUID();
const guide = { ...source, id, created: new Date().toISOString() };
delete guide.example;
delete guide.public;
const metadata = { ownerId: null, isPublic: false };
console.log('Temporary test guide:', id);
try {
    await saveProcessedGuide(guide, metadata);
    assert.deepStrictEqual(await getProcessedGuide(id), guide);
    await setProcessedGuidePublic(id, true, { title: 'Storage test', article: 'TEST' });
    await saveProcessedGuide(guide, metadata); // a retry must not unpublish an existing row
    const changed = { ...guide, product: 'Updated storage test' };
    await updateProcessedGuide(changed);
    const record = await getGuideRecord(id);
    assert.equal(record.public, 1);
    assert.equal(record.owner, null);
    assert.equal(record.title, 'Storage test');
    assert.equal(record.article, 'TEST');
    assert.deepStrictEqual(record.payload, changed);
    await setProcessedGuidePublic(id, false);
    await deleteProcessedGuide(id);
    assert.equal(await getGuideRecord(id), null);
    console.log('Supabase create, complete JSON read, metadata preservation, update and delete succeeded.');
} finally {
    // Unique ID: the included example or a real guide can never be overwritten.
    await deleteProcessedGuide(id);
}