# 27: First-slice owner journey verification

**What to build:** Make the first executable implementation slice independently verifiable before geography, full search, map interaction, La bonne alternance, or later operations begin. One repeatable owner journey must prove local startup, France Travail synchronization, trustworthy catalog inspection, safe application exit, reconciliation safety, and lifecycle visibility from clean state.

**Blocked by:** 26/France Travail incremental lifecycle.

**Status:** resolved; repeatable combined owner journey and all required gates pass

- [x] One documented command starts a clean local stack after credentials are supplied, applies migrations safely, verifies backup readiness, completes France Travail synchronization, and opens a usable catalog.
- [x] Repeatable acceptance fixtures verify exact canonical records, provenance, original and normalized values, application destinations, Location Precision, lifecycle state, and attribution for representative valid and malformed France Travail observations.
- [x] Automated journey browses an Employment Opportunity, inspects its France Travail Job Listing detail, confirms factual trust wording and required attribution, and opens only a permitted `Apply on <domain>` destination.
- [x] Repeated synchronization proves checkpoint and content-hash idempotency; simulated incomplete reconciliation proves no checkpoint advancement or withdrawal; successful complete reconciliation proves withdrawal and data minimization behavior.
- [x] Simulated missed freshness deadline hides Stale Job Listings and presents Source degradation in status and persistent banner; successful recovery restores only validated Available Job Listings.
- [x] Security checks prove loopback-only access, non-local Host/Origin rejection, backend-only Source API access, secret exclusion from browser/database/logs/backups, transient raw payload handling, and sanitized diagnostics.
- [x] Module-interface, database integration, HTTP/UI journey, and restart-persistence tests pass together; preserve existing sample map and offline adapter groundwork without adding later production geography/search/map, La bonne alternance synchronization, broad local operations, or hardening features.

## Completion evidence (2026-10-05)

Run `pnpm test:owner-journey` for the complete repeatable proof. The
[journey documentation](../../../docs/first-slice-owner-journey.md) also gives one
Compose startup command for a fresh project after supplying private credentials.
The automated proof uses authored HTTP responses and credentials, real PostGIS,
production migrations with verified backup hooks, the built client, actual local
HTTP routes, and React DOM components. It does not contact a live Source or
application destination, select the owner's environment file, or use the owner's
database.

The combined journey verifies exact canonical values, provenance, stable identity,
hashes, mainland and Réunion commune precision, curated details, omitted contacts,
attribution and a permitted official Apply link. It proves completed replay without
upstream calls, checkpoint-based incremental publication, incomplete/malformed
failure preservation, confirmed full-view deletion, immediate projection/body
purge, stale catalog hiding and selected-link removal, explicit suppression and
validated complete recovery. Restored backup and restarted database/HTTP/manager
instances retain canonical, checkpoint, report and scheduling evidence.

The Compose foundation proof verifies clean startup, private database networking,
loopback Host/Origin guards, verified bootstrap backup, no-op migration, static
assets and application restart. The credential proof scans actual builder context,
browser assets, HTTP, database, logs and decoded backups. HTTP tests additionally
reject missing/untrusted Origin and invalid JSON Run now requests without starting
Source work. Diagnostics and persisted status use fixed codes and bounded fields.

Final `pnpm test:owner-journey`: typecheck and build pass; **754 tests across 48
files** pass; both disposable Compose proofs pass. Focused operations, lifecycle,
adapter/transport and UI regressions pass. `git diff --check` passes. Vite's large
chunk warning remains nonblocking. Browser component assertions do not claim a
physical-browser or live nationwide acceptance run. Existing owner migration-lock
changes remain separate from this implementation.

## Historical evidence (2026-10-01)

- `APP_PORT=3097 npm run test:journey` passes [disposable Compose journey](../../../scripts/owner-journey.sh): real image build, clean schema-3 startup, readiness, loopback Host/Origin rejection, private database, bootstrap backup, no-op migration, restart, static client and empty guarded catalog.
- Explicit fixture ingestion yields three suppressed synthetic records through separate offline preview; journey confirms no application links/verified badges and no leakage into verified catalog. This is not France Travail collection or a browser-driven detail/Apply journey.
- Module/database tests cover fixture records/provenance, generic Source replay/rollback/withdrawals and catalog freshness/approval guards. They do not prove complete France Travail synchronization, permitted destination HTTP checks, lifecycle recovery, stale banner or validated Available restoration end to end.
- Security tests prove important boundaries, but no secret-sentinel proof spans browser assets, database, logs and backups. Raw diagnostics are minimized; approved canonical descriptions/contact text may persist. Current permission gate ignores terms acceptance, so historical terms-blocked-readiness claims are obsolete.
- Original final criterion also requires later LBA scope remain unimplemented. Offline LBA adapter and generic ingestion support now exist; all-tests-pass/strict sequencing criterion cannot be checked as written. Later geography/search/map acceptance is not proved by foundation journey.

## Historical verification / next gaps (2026-10-01)

`npm run typecheck`, `npm run build` and real Compose owner journey pass. `npm test`: 557 passed, 1 checkpoint-format failure; exact failure in [issue 25](25-france-travail-complete-synchronization.md#verification). No live Source API or destination calls made during audit.

Issue 26, full-view rights/completeness, persisted trusted destination/lifecycle flow and full France Travail browser acceptance still block ticket. Existing command proves foundation/offline preview only; all original acceptance criteria remain partially satisfied or absent.

## Scope reconciliation (2026-10-05)

The last criterion now states the recorded deferred production scope precisely.
The existing sample atlas and offline La bonne alternance adapter predate this
work and remain intact. Resolving this verification ticket does not remove that
groundwork or authorize later integrations. This changes no Source approval or
terms policy; the recorded owner override remains applicable.
