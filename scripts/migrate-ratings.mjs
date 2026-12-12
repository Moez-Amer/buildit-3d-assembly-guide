// One-time move of the ratings saved in SQLite (server/data/buildit.db, table ratings) to Supabase, where ratings are
// kept since 12 Dec 2026. Dry run unless --apply is given. A rating already in Supabase that was changed later than the
// SQLite copy is left alone; everything copied is read back and compared.
//   node scripts/migrate-ratings.mjs           show what would be copied
//   node scripts/migrate-ratings.mjs --apply   copy it
import 'dotenv/config';
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { importRating, ratingOf } from '../server/rating-store.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = process.env.DB_FILE || path.join(root, 'server', 'data', 'buildit.db');
const apply = process.argv.includes('--apply');
if (!existsSync(file)) { console.log(`No account database at ${file}: nothing to copy.`); process.exit(0); }
const db = new DatabaseSync(file, { readOnly: true });
const hasTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ratings'").get();
const rows = hasTable ? db.prepare('SELECT * FROM ratings ORDER BY updated').all() : [];
db.close();

let copy = 0, same = 0, newer = 0;
const plan = [];
for (const r of rows) {
  const cloud = await ratingOf(r.guide_id, r.user_id);
  const action = !cloud || Date.parse(cloud.updated) < Date.parse(r.updated) ? 'copy'
    : cloud.stars === r.stars && cloud.comment === r.comment ? 'same' : 'newer-in-supabase';
  if (action === 'copy') copy++; else if (action === 'same') same++; else newer++;
  plan.push({ r, action });
  console.log(`${action.padEnd(17)} ${r.guide_id}  ${'★'.repeat(r.stars)}`);
}
console.log({ sqlite: rows.length, copy, same, newerInSupabase: newer });
if (!apply) { console.log(copy ? 'Dry run. Run again with --apply to copy.' : 'Nothing to copy.'); process.exit(0); }
for (const { r, action } of plan) {
  if (action !== 'copy') continue;
  await importRating(r);
  const back = await ratingOf(r.guide_id, r.user_id);
  if (!back || back.stars !== r.stars || back.comment !== r.comment) throw new Error(`Read-back mismatch for a rating of ${r.guide_id}`);
}
console.log(`Copied ${copy} rating${copy === 1 ? '' : 's'} and read them back.`);
