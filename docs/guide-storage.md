# Authoritative guide storage

Supabase `processed_guides` owns completed guide JSON, owner IDs, visibility, creation dates and catalogue labels. A completed scan sends `done` only after a confirmed insert. All guide lookups, list queries, access decisions, help context and guide deletion use this store. There is no local fallback.

`server/guide-store.js` is the application interface; `server/guide-repository.js` contains Supabase queries. A later move to another database replaces this adapter/composition while retaining the interface. Moving only the application to another host keeps the current Supabase URL and credentials.

SQLite still owns users, login tokens, sessions, and audit records. Owner IDs in Supabase are the existing SQLite user IDs, without a foreign key to `auth.users`. Ratings are kept in Supabase too (`guide_ratings`, view `guide_rating_summary`, `server/rating-store.js`, since 12 Dec 2026): every save and delete is awaited, an outage answers 503, and the old SQLite `ratings` table is only read once by `node scripts/migrate-ratings.mjs [--apply]`. Preserve the canonical SQLite database when changing hosts; a new account created with the same email can have a different ID.

Original PDFs/page images, raw scan replies and covers remain on disk. Successful guide storage does not imply that these assets are cloud-hosted. Persist and back them up during any hosting move.

The current catalogue keeps its repository manifest and covers. It uses stored guide JSON and visibility for compatibility. This change does not add a dynamic catalogue, upload matching, deduplication, payments or a new viewer.

## Cutover

Prepare a task branch and review the database boundary with the lead. Stop the old server and retain a complete backup of `server/data/` and the catalogue files. Apply existing migrations only if missing, then apply `20261130000100_authoritative_guides.sql` once. Do not edit/replay old migrations.

Run these on the canonical old server with its real `server/data/`:

```powershell
node scripts/migrate-guides.mjs
node scripts/migrate-guides.mjs --apply --reconcile
node scripts/migrate-guides.mjs --verify
```

Inspect the dry-run first. `--reconcile` allows one-time replacement of old cloud mirrors from trusted legacy state. Cloud-only rows require an explicit provenance/visibility review; the importer stops unless `--keep-cloud-only` is passed. That flag preserves rows, it does not repair missing accounts. An archive without `server/data/` imports only the repository catalogue and cannot recover private guides or account ownership.

Do not run the legacy importer again after the new server accepts writes. It is not ongoing synchronization. Startup never reseeds local guides.

## Verification

```powershell
npm test
node scripts/test-supabase.mjs
npm run build
node scripts/check-guide.mjs web/public/examples/bookcase.json
npm run dev
```

The live Supabase test uses its own unique ID, checks full JSON, metadata preservation, edit and delete, and removes its temporary row. It does not call a model or send email. The offline tests use a deterministic SDK substitute and do not validate the actual SQL or SDK transport.

Then verify one real scan: a row exists before the success event; a restart can retrieve it with local guide JSON unavailable; the owner can open it, another account/signed-out visitor cannot open a private guide, and admins retain their existing read-only access. On a test database, remove a row while leaving old files in place and verify it returns 404 and does not reappear after restart. Simulate a request failure after startup and verify guide reads return 503, never a cached file/empty success. Test deletion and the current ratings/manual routes.

## Recovery and limits

If a save cannot be confirmed, the final guide and trusted owner ID are retained, when local disk writing succeeds, in `server/data/recovery/<id>.json`. Check My guides first: a timed-out database request may have committed. With the server stopped:

```powershell
node scripts/recover-guide.mjs <guide-id>
```

The command refuses deleted accounts, uses the same ID, never overwrites different content and never resets publication on a retry. It makes no model call. Recovery files are private local data, not a second read authority or a durable cross-host queue. A disk failure can prevent their creation; a sudden process termination is not a completed scan.

The current design assumes one application server. Saves and account deletion are serialized per account inside that process; scripts must run with the server stopped when recovering/importing. Multi-instance writes need cross-process coordination before scaling.

There is no transaction spanning Supabase and SQLite. Account deletion can partially remove guides before a database outage; the account is kept until remaining guide deletions succeed, so retry it. After cloud deletion, local asset cleanup failures are logged and need operator attention. Deleting a guide deletes its ratings; deleting an account deletes that person's ratings before the account itself, so a failure leaves the account to retry.

Before cutover, rollback means returning to the untouched old version and backup. After new Supabase writes begin, do not simply restart the old local-first version: it would ignore new records and reintroduce stale state. Plan an explicit export/reconciliation before such a rollback.