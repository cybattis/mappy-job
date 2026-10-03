# 27: First-slice owner journey verification

**What to build:** Make the first executable implementation slice independently verifiable before geography, full search, map interaction, La bonne alternance, or later operations begin. One repeatable owner journey must prove local startup, France Travail synchronization, trustworthy catalog inspection, safe application exit, reconciliation safety, and lifecycle visibility from clean state.

**Blocked by:** 26/France Travail incremental lifecycle.

**Status:** in-progress; foundation/offline-preview journey passes, France Travail acceptance still blocked

- [ ] One documented command starts a clean local stack after credentials are supplied, applies migrations safely, verifies backup readiness, completes France Travail synchronization, and opens a usable catalog.
- [ ] Repeatable acceptance fixtures verify exact canonical records, provenance, original and normalized values, application destinations, Location Precision, lifecycle state, and attribution for representative valid and malformed France Travail observations.
- [ ] Automated journey browses an Employment Opportunity, inspects its France Travail Job Listing detail, confirms factual trust wording and required attribution, and opens only a permitted `Apply on <domain>` destination.
- [ ] Repeated synchronization proves checkpoint and content-hash idempotency; simulated incomplete reconciliation proves no checkpoint advancement or withdrawal; successful complete reconciliation proves withdrawal and data minimization behavior.
- [ ] Simulated missed freshness deadline hides Stale Job Listings and presents Source degradation in status and persistent banner; successful recovery restores only validated Available Job Listings.
- [ ] Security checks prove loopback-only access, non-local Host/Origin rejection, backend-only Source API access, secret exclusion from browser/database/logs/backups, transient raw payload handling, and sanitized diagnostics.
- [ ] Module-interface, database integration, HTTP/UI journey, and restart-persistence tests pass together and leave later geography/search, map, La bonne alternance, broad local operations, and hardening scope unimplemented.

## Current evidence (2026-10-01)

- `APP_PORT=3097 npm run test:journey` passes [disposable Compose journey](../../../scripts/owner-journey.sh): real image build, clean schema-3 startup, readiness, loopback Host/Origin rejection, private database, bootstrap backup, no-op migration, restart, static client and empty guarded catalog.
- Explicit fixture ingestion yields three suppressed synthetic records through separate offline preview; journey confirms no application links/verified badges and no leakage into verified catalog. This is not France Travail collection or a browser-driven detail/Apply journey.
- Module/database tests cover fixture records/provenance, generic Source replay/rollback/withdrawals and catalog freshness/approval guards. They do not prove complete France Travail synchronization, permitted destination HTTP checks, lifecycle recovery, stale banner or validated Available restoration end to end.
- Security tests prove important boundaries, but no secret-sentinel proof spans browser assets, database, logs and backups. Raw diagnostics are minimized; approved canonical descriptions/contact text may persist. Current permission gate ignores terms acceptance, so historical terms-blocked-readiness claims are obsolete.
- Original final criterion also requires later LBA scope remain unimplemented. Offline LBA adapter and generic ingestion support now exist; all-tests-pass/strict sequencing criterion cannot be checked as written. Later geography/search/map acceptance is not proved by foundation journey.

## Verification / next gaps

`npm run typecheck`, `npm run build` and real Compose owner journey pass. `npm test`: 557 passed, 1 checkpoint-format failure; exact failure in [issue 25](25-france-travail-complete-synchronization.md#verification). No live Source API or destination calls made during audit.

Issue 26, full-view rights/completeness, persisted trusted destination/lifecycle flow and full France Travail browser acceptance still block ticket. Existing command proves foundation/offline preview only; all original acceptance criteria remain partially satisfied or absent.
