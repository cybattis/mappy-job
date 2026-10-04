# 23: Local runtime foundation

**What to build:** Give the Job Seeker one command that starts a private, loopback-only application with persistent PostgreSQL/PostGIS storage and a visible readiness result. Startup must establish the smallest production-shaped shell needed by later vertical slices: numbered migrations, automatic pre-migration backup, seeded Source Registry, runtime secret boundaries, and a fixture-capable test harness.

**Blocked by:** None (can start immediately).

**Status:** resolved

- [x] One Docker Compose command starts the app and PostgreSQL/PostGIS with persistent volumes, serves the browser application on `127.0.0.1`, and keeps the database inaccessible outside the Compose network.
- [x] Startup validates database connectivity, required extensions, schema version, Source Registry configuration, runtime credential presence, and latest backup state, then exposes clear ready or degraded status without exposing secrets.
- [x] Non-local Host and Origin requests are rejected, and Source credentials never enter browser assets, database records, logs, or backups.
- [x] Numbered forward migrations run only after a successful custom-format backup; migration or backup failure leaves prior canonical data recoverable and reports degraded startup.
- [x] France Travail and La bonne alternance exist only as approved Source Registry entries with a versioned local informational contract covering terms metadata, permission, cadence, retention, attribution, allowed-operation, and domain constraints; upstream terms revision and legal metadata review remain deferred under the recorded owner override, and no Source API call is required yet.
- [x] Automated tests can start an isolated PostGIS database, apply migrations, load deterministic fixtures, and exercise module interfaces and HTTP readiness through the same production-shaped boundaries.
- [x] A runnable owner journey proves clean startup, persistent restart, readiness reporting, loopback protection, and pre-migration backup behavior.

## Completion evidence (2026-10-04)

The Source-contract criterion above is reconciled with the existing [owner policy override](../../../docs/mvp-v2-progress.md#owner-policy-override). This completion does not establish upstream terms acceptance or legal clearance, and does not restore an accepted-terms runtime gate. [Local contract snapshot v1](../../../docs/source-registry-contracts-v1.md) versions the existing approved scope and records the primary references and deferred review. Approval, registry structure, required operations and data domains remain enforced; regression tests cover both Sources, including paused and revoked status.

- `npm run test:secrets` builds and starts a disposable Compose project with unique runtime Source credential sentinels and an ignored build-context secret file. The actual builder excludes that file. Every served browser asset, readiness/catalog/preview response, full database dump, decoded bootstrap and populated custom-format backup, and build/start/backup/runtime log excludes the sentinels. Non-local Host and Origin requests return 403. No live Source requests are made.
- [Canonical recovery integration test](../../../src/server/commands/migration-recovery.integration.test.ts) starts real isolated PostGIS at schema 002, seeds canonical fixtures, rejects a failed backup, forces a real migration-003 transaction failure, and compares listings, local overrides, checkpoints, opportunities, memberships, destinations and location claims before and after failure and archive restore. HTTP readiness reports 503 with a degraded schema and a verified backup. After repair, the upgrade preserves the same canonical state and readiness returns 200.
- Existing worktree [migration safety tests](../../../src/server/commands/migrate-safety.integration.test.ts) prove concurrent maintenance serialization, backup-verification rejection, rollback, archive restoration and subsequent upgrade. These tests and the advisory-lock change in `migrate.ts` predate this completion and remain preserved as separate owner changes.
- `APP_PORT=3097 npm run test:journey` passes clean Compose startup, readiness, private database, Host/Origin protection, bootstrap backup, no-op migration, persistent restart, browser serving and isolated fixture preview. Containers and volumes are disposable; owner data is untouched.
- `npm run typecheck` and `npm run build` pass. `npm test` reports **561 passed, 1 failed across 32 files**. The unchanged baseline failure is the issue-25 checkpoint manifest discrepancy: `accepts non-backward complete UTC checkpoint '2026-01-02T00:00:00Z' from '2026-01-02T00:00Z'`, `Error: Invalid source manifest`. Foundation checks pass; this is not a claim of full-suite success.

The remaining live synchronization, scheduler, attribution UI, retention operations and legal metadata review belong to their later deliverables. The local runtime foundation is complete under the recorded owner policy.

## Historical audit evidence (2026-10-01)

Audit baseline: `382a0da` plus pre-existing ingestion worktree changes. Checked boxes mean whole acceptance criterion verified; unchecked boxes include partial work. Earlier round-by-round comments are condensed here; current evidence supersedes historical missing-Docker and schema-002 claims.

- Loopback-only host publication, private database and persistent volumes: [Compose](../../../docker-compose.yml). Container listens on `0.0.0.0` internally; Host/Origin guards do not replace host-port isolation.
- Readiness checks database/extensions, schema 3, registry, permissions, credential presence and verified backup: [provider](../../../src/modules/local-operations/create-readiness-provider.ts). Bounded startup keeps diagnostics available on database or migration failure.
- Backup precedes bootstrap and upgrade migrations: [migration service](../../../src/server/commands/migrate-service.ts). Dumps publish only after structural verification; retention protects accepted archive and preserves prior backups on failure. Password excluded from `pg_dump` arguments. [PostGIS tests](../../../src/test/postgis-harness.test.ts) pass real archive restore, restart persistence and schema-002-to-003 upgrade/pre-upgrade restore. Concurrent migration serialization and intentional failing-upgrade recovery remain unproved.
- [Owner journey](../../../scripts/owner-journey.sh) passes real disposable Compose build/start, readiness, Host/Origin rejection, database isolation, verified bootstrap backup, no-op migration and restart. Unique project scopes cleanup away from owner volumes. Static `.dockerignore` tests exist; secret-sentinel build/browser/database/log/backup proof remains missing, so security criterion stays unchecked.
- Seeded Sources have all minimum registry fields, but `terms_version` remains `owner-confirmed-at-runtime`: [migration 001](../../../src/server/migrations/001-runtime-foundation.ts). Current [permission gate](../../../src/modules/source-ingestion/permission.ts) ignores accepted terms version; missing/unmatched acceptance no longer degrades readiness or blocks ingestion. Earlier fail-closed terms claims are obsolete. Reviewed versioned contracts and owner workflow remain open; no live Source calls made during this audit.

## Historical verification / gaps

`npm run typecheck`, `npm run build`, and `APP_PORT=3097 npm run test:journey` pass. `npm test`: 557 passed, 1 failed (558 total); failure is generic ingestion checkpoint validation, not runtime tests. Details in [issue 25](25-france-travail-complete-synchronization.md#verification).

The gaps recorded in this audit are superseded by the completion evidence above; upstream terms and legal metadata review follow the existing owner deferral.
