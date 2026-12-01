// Stop the server before running: this CLI does not share its in-process account lock.
import 'dotenv/config';
import { DatabaseSync } from 'node:sqlite';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { saveProcessedGuide } from '../server/guide-store.js';

const id = process.argv[2];
if (!id || !/^[\w-]{1,64}$/.test(id)) throw new Error('Usage: node scripts/recover-guide.mjs <guide-id>');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'server', 'data', 'recovery', `${id}.json`);
const { ownerId, guide } = JSON.parse(await readFile(file, 'utf8'));
if (guide?.id !== id || typeof ownerId !== 'string') throw new Error('Invalid recovery record.');
const database = new DatabaseSync(process.env.DB_FILE || path.join(root, 'server', 'data', 'buildit.db'), { readOnly: true });
const account = database.prepare('SELECT 1 FROM users WHERE id = ?').get(ownerId);
database.close();
if (!account) throw new Error('The original account no longer exists. Do not recreate this guide.');
await saveProcessedGuide(guide, { ownerId, isPublic: false });
await rm(file);
console.log(`Recovered or confirmed guide ${id}; no model call was made.`);