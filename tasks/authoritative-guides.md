# Task: authoritative guides

Owner: Leon
Branch: `task/authoritative-guides`

## Goal

Make Supabase the authority for completed guide JSON and guide metadata. A completed scan is acknowledged only after persistence succeeds. Keep accounts, sessions, ratings, audit records and original manual assets on their existing storage paths.

## Files in scope

- `server/guide-*.js`, guide-related routes in `server/index.js`
- `scripts/migrate-guides.mjs`, `scripts/test-supabase.mjs`, existing library script compatibility
- One additive SQL migration, guide-storage tests and documentation

## Acceptance

Run offline storage/access tests and syntax checks. On a test Supabase project, run the SQL migration, dry-run the import, perform the unique-ID CRUD check, then verify save, restart, retrieve and delete through the application. Review the shared database boundary with the lead before applying the cutover.

## Status

Prepared in a disposable copy of the supplied archive. No live project changed.