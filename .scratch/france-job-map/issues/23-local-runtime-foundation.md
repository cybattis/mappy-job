# 23: Local runtime foundation

**What to build:** Give the Job Seeker one command that starts a private, loopback-only application with persistent PostgreSQL/PostGIS storage and a visible readiness result. Startup must establish the smallest production-shaped shell needed by later vertical slices: numbered migrations, automatic pre-migration backup, seeded Source Registry, runtime secret boundaries, and a fixture-capable test harness.

**Blocked by:** None (can start immediately).

**Status:** in-progress; runtime verified, Source-contract and secret-exclusion acceptance incomplete

- [x] One Docker Compose command starts the app and PostgreSQL/PostGIS with persistent volumes, serves the browser application on `127.0.0.1`, and keeps the database inaccessible outside the Compose network.
- [x] Startup validates database connectivity, required extensions, schema version, Source Registry configuration, runtime credential presence, and latest backup state, then exposes clear ready or degraded status without exposing secrets.
- [ ] Non-local Host and Origin requests are rejected, and Source credentials never enter browser assets, database records, logs, or backups.
- [ ] Numbered forward migrations run only after a successful custom-format backup; migration or backup failure leaves prior canonical data recoverable and reports degraded startup.
- [ ] France Travail and La bonne alternance exist only as approved Source Registry entries with versioned terms, permission, cadence, retention, attribution, allowed-operation, and domain constraints; no Source API call is required yet.
- [x] Automated tests can start an isolated PostGIS database, apply migrations, load deterministic fixtures, and exercise module interfaces and HTTP readiness through the same production-shaped boundaries.
- [x] A runnable owner journey proves clean startup, persistent restart, readiness reporting, loopback protection, and pre-migration backup behavior.

## Current evidence (2026-10-01)

Audit baseline: `382a0da` plus pre-existing ingestion worktree changes. Checked boxes mean whole acceptance criterion verified; unchecked boxes include partial work. Earlier round-by-round comments are condensed here; current evidence supersedes historical missing-Docker and schema-002 claims.

- Loopback-only host publication, private database and persistent volumes: [Compose](../../../docker-compose.yml). Container listens on `0.0.0.0` internally; Host/Origin guards do not replace host-port isolation.
- Readiness checks database/extensions, schema 3, registry, permissions, credential presence and verified backup: [provider](../../../src/modules/local-operations/create-readiness-provider.ts). Bounded startup keeps diagnostics available on database or migration failure.
- Backup precedes bootstrap and upgrade migrations: [migration service](../../../src/server/commands/migrate-service.ts). Dumps publish only after structural verification; retention protects accepted archive and preserves prior backups on failure. Password excluded from `pg_dump` arguments. [PostGIS tests](../../../src/test/postgis-harness.test.ts) pass real archive restore, restart persistence and schema-002-to-003 upgrade/pre-upgrade restore. Concurrent migration serialization and intentional failing-upgrade recovery remain unproved.
- [Owner journey](../../../scripts/owner-journey.sh) passes real disposable Compose build/start, readiness, Host/Origin rejection, database isolation, verified bootstrap backup, no-op migration and restart. Unique project scopes cleanup away from owner volumes. Static `.dockerignore` tests exist; secret-sentinel build/browser/database/log/backup proof remains missing, so security criterion stays unchecked.
- Seeded Sources have all minimum registry fields, but `terms_version` remains `owner-confirmed-at-runtime`: [migration 001](../../../src/server/migrations/001-runtime-foundation.ts). Current [permission gate](../../../src/modules/source-ingestion/permission.ts) ignores accepted terms version; missing/unmatched acceptance no longer degrades readiness or blocks ingestion. Earlier fail-closed terms claims are obsolete. Reviewed versioned contracts and owner workflow remain open; no live Source calls made during this audit.

## Verification / next gaps

`npm run typecheck`, `npm run build`, and `APP_PORT=3097 npm run test:journey` pass. `npm test`: 557 passed, 1 failed (558 total); failure is generic ingestion checkpoint validation, not runtime tests. Details in [issue 25](25-france-travail-complete-synchronization.md#verification).

Next: prove intentional migration-failure recovery/degraded startup and secret exclusion end to end, then establish real versioned Source contracts/owner acceptance before claiming foundation resolved.
