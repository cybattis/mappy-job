# 27: First-slice owner journey verification

**What to build:** Make the first executable implementation slice independently verifiable before geography, full search, map interaction, La bonne alternance, or later operations begin. One repeatable owner journey must prove local startup, France Travail synchronization, trustworthy catalog inspection, safe application exit, reconciliation safety, and lifecycle visibility from clean state.

**Blocked by:** 26/France Travail incremental lifecycle.

**Status:** in-progress; `npm run test:journey` verifies disposable clean Compose startup, migration backup/restart, loopback and Origin rejection, static client and empty guarded catalog. Offline Source adapter tests and database-backed catalog tests cover partial trust and freshness behavior. It also explicitly ingests three suppressed synthetic fixture jobs, displays them through the separate offline preview, and confirms the verified catalog stays empty. It does **not** run live France Travail synchronization, destination HTTP checks, source lifecycle recovery, or end-to-end Apply: issue 26 and approved Source rights/full-view evidence still block those claims.

- [ ] One documented command starts a clean local stack after credentials are supplied, applies migrations safely, verifies backup readiness, completes France Travail synchronization, and opens a usable catalog.
- [ ] Repeatable acceptance fixtures verify exact canonical records, provenance, original and normalized values, application destinations, Location Precision, lifecycle state, and attribution for representative valid and malformed France Travail observations.
- [ ] Automated journey browses an Employment Opportunity, inspects its France Travail Job Listing detail, confirms factual trust wording and required attribution, and opens only a permitted `Apply on <domain>` destination.
- [ ] Repeated synchronization proves checkpoint and content-hash idempotency; simulated incomplete reconciliation proves no checkpoint advancement or withdrawal; successful complete reconciliation proves withdrawal and data minimization behavior.
- [ ] Simulated missed freshness deadline hides Stale Job Listings and presents Source degradation in status and persistent banner; successful recovery restores only validated Available Job Listings.
- [ ] Security checks prove loopback-only access, non-local Host/Origin rejection, backend-only Source API access, secret exclusion from browser/database/logs/backups, transient raw payload handling, and sanitized diagnostics.
- [ ] Module-interface, database integration, HTTP/UI journey, and restart-persistence tests pass together and leave later geography/search, map, La bonne alternance, broad local operations, and hardening scope unimplemented.
