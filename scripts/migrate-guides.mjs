// Run on the canonical old server, with scanning stopped. Dry-run unless --apply is present.
import 'dotenv/config';
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getGuideRecord, listGuideRows, saveProcessedGuide, importProcessedGuide } from '../server/guide-store.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = path.join(root, 'server', 'data', 'guides'), library = path.join(root, 'library');
const flags = new Set(process.argv.slice(2));
for (const flag of flags) if (!['--apply', '--reconcile', '--verify', '--keep-cloud-only'].includes(flag)) throw new Error(`Unknown flag: ${flag}`);
if (flags.has('--apply') && flags.has('--verify')) throw new Error('Choose --apply or --verify.');
const databaseFile = process.env.DB_FILE || path.join(root, 'server', 'data', 'buildit.db');
const legacy = existsSync(databaseFile) ? new DatabaseSync(databaseFile, { readOnly: true }) : null;
const oldRows = legacy ? legacy.prepare('SELECT * FROM guides').all() : [];
legacy?.close();
if (!legacy) console.warn('No legacy account database found: this source can seed repository guides, not recover private ownership.');
const manifest = JSON.parse(await readFile(path.join(library, 'manuals.json'), 'utf8'));
const index = new Map(manifest.map(m => [m.id, m]));
const rows = new Map(oldRows.map(r => [r.id, r]));
let files = [];
try { files = await readdir(data); } catch (e) { if (e.code !== 'ENOENT') throw e; }
if (!legacy && files.some(f => f.endsWith('.json'))) {
    throw new Error('Local guide files exist but the legacy account database is missing. Restore it before importing.');
}
const ids = new Set([...rows.keys(), ...index.keys(), ...files.filter(f => f.endsWith('.json')).map(f => f.slice(0, -5))]);
const plan = [];
const comparable = r => ({ ownerId: r.owner, isPublic: r.public === 1, title: r.title ?? null,
    article: r.article ?? null, created: new Date(r.created).toISOString(), payload: r.payload });

for (const id of [...ids].sort()) {
    if (!/^[\w-]{1,64}$/.test(id)) throw new Error(`Invalid legacy ID: ${id}`);
    const local = path.join(data, `${id}.json`), seeded = path.join(library, 'guides', `${id}.json`);
    const file = existsSync(local) ? local : existsSync(seeded) ? seeded : null;
    if (!file) throw new Error(`No guide JSON for ${id}; resolve it before importing anything.`);
    const guide = JSON.parse(await readFile(file, 'utf8')), row = rows.get(id), listed = index.get(id);
    if (guide.id != null && guide.id !== id) throw new Error(`Filename and guide.id disagree: ${id}`);
    guide.id = id;
    guide.created = row?.created || guide.created || (await stat(file)).mtime.toISOString();
    if (!Number.isFinite(Date.parse(guide.created))) throw new Error(`Invalid timestamp: ${id}`);
    if (typeof guide.product !== 'string' || !Array.isArray(guide.steps)) throw new Error(`Invalid guide JSON: ${id}`);
    const metadata = { ownerId: row?.owner ?? null, isPublic: row ? row.public === 1 : Boolean(listed),
        title: row?.title ?? listed?.title ?? null, article: row?.article ?? listed?.article ?? null };
    // Visibility in the JSON never overrides the trusted database/manifest metadata above.
    delete guide.public;
    const existing = await getGuideRecord(id);
    const wanted = { ...metadata, created: new Date(guide.created).toISOString(), payload: guide };
    const action = !existing ? 'create' : isDeepStrictEqual(comparable(existing), wanted) ? 'same' : 'reconcile';
    plan.push({ id, guide, metadata, action });
}
const cloudOnly = (await listGuideRows()).filter(r => !ids.has(r.id));
for (const item of plan) console.log(`${item.action.padEnd(10)} ${item.id}`);
for (const row of cloudOnly) console.log(`cloud-only ${row.id} (not changed; review its owner and visibility)`);
console.log({ source: plan.length, create: plan.filter(p => p.action === 'create').length,
    reconcile: plan.filter(p => p.action === 'reconcile').length, cloudOnly: cloudOnly.length });
if (cloudOnly.length && !flags.has('--keep-cloud-only')) {
    throw new Error('Review cloud-only rows. After reconciling their provenance, --keep-cloud-only explicitly preserves them.');
}
if (flags.has('--verify')) {
    if (plan.some(p => p.action !== 'same')) throw new Error('Verification failed: source and Supabase differ.');
    console.log('All source guides and trusted metadata match Supabase.');
} else if (flags.has('--apply')) {
    if (!legacy && plan.some(p => p.action === 'reconcile')) {
        throw new Error('No rows changed. Existing cloud records cannot be reconciled without the canonical legacy database.');
    }
    if (plan.some(p => p.action === 'reconcile') && !flags.has('--reconcile')) {
        throw new Error('No rows changed. Review differences, then use --apply --reconcile for the one-time cutover.');
    }
    for (const item of plan) {
        if (item.action === 'create') await saveProcessedGuide(item.guide, item.metadata);
        if (item.action === 'reconcile') await importProcessedGuide(item.guide, item.metadata);
        const check = await getGuideRecord(item.id);
        const wanted = { ...item.metadata, created: new Date(item.guide.created).toISOString(), payload: item.guide };
        if (!check || !isDeepStrictEqual(comparable(check), wanted)) throw new Error(`Read-back mismatch: ${item.id}`);
    }
    console.log('Import and complete JSON/metadata read-back succeeded. Stop using the old server before starting the new version.');
} else {
    console.log('Dry run only. No cloud or local records changed.');
}