# 25: France Travail complete synchronization

**What to build:** Let the Job Seeker use approved France Travail credentials to perform a complete nationwide synchronization and browse trustworthy Available Job Listings through the catalog journey established by the fixture Source. France Travail authentication, retrieval, pagination, quota handling, parsing, and checkpoint mechanics stay inside its deep Adapter.

**Blocked by:** 24/Fixture Source through trustworthy catalog.

**Contract check (2026-09-30):** Local `docs/catalog/france-travail.json` is OpenAPI schema version `2.01`, not terms acceptance. `/v2/offres/search` supports at most 150 results per range and offsets only through 3149, so an unpartitioned nationwide query cannot prove complete coverage above that cap. Its description says partner listings depend on partner diffusion consent. Require partitioned counts/completeness evidence and separately verified reuse rights before live synchronization; configured credentials alone are insufficient.

**Status:** in-progress; bounded collector and generic atomic ingestion exist, complete nationwide synchronization unproved

- [ ] Startup and synchronization obtain France Travail credentials only from runtime environment variables or mounted secret files, validate them without disclosure, and refuse synchronization when Source Registry approval is absent or invalid; accepted-terms versions remain informational under the recorded owner override.
- [ ] France Travail Adapter collects a complete nationwide view, handles pagination and quota signals, emits deterministic Source-neutral observations and completeness evidence, and satisfies the shared Adapter contract suite using sanitized fixture replay.
- [ ] Successful complete synchronization atomically stores approved Source evidence, required full detail, provenance, normalization metadata, safe application destinations, run diagnostics, and a committed checkpoint.
- [ ] Job Seeker can browse France Travail Employment Opportunities and inspect required Source name/logo, update date, attribution, license link, original values, disclosed transformations, Location Precision, lifecycle, and `Apply on <domain>` destination.
- [ ] Replaying the committed checkpoint is idempotent: unchanged Source observations do not duplicate Job Listings, Employment Opportunities, memberships, history, or state-changing audit entries.
- [ ] Failed, incomplete, or rejected-unknown-identity runs do not advance the checkpoint, prove withdrawals, or replace previously committed catalog state; sanitized failure diagnostics remain available without raw payload persistence.
- [ ] Module-interface tests, database integration tests, and a runnable owner journey prove complete synchronization from a clean database, trustworthy list/detail output, safe outbound application, idempotent replay, and atomic failure isolation.

## Current evidence (2026-10-01)

- [Transport](../../../src/modules/source-ingestion/france-travail-transport.ts) implements bounded authentication/search with runtime environment credentials and registry rechecks. [Manual command](../../../src/server/commands/collect-france-travail.ts) discards listing observations, reports incomplete and guarantees no canonical mutation. No live collection executed during audit.
- [Adapter](../../../src/modules/source-ingestion/france-travail-adapter.ts) validates injected pages, totals, ranges and identities, but collects at most 3,150 results and always emits incremental/incomplete evidence with unchanged checkpoint. No partitioned nationwide completeness proof. Transport/adapter/command tests pass; they do not establish complete synchronization.
- [Generic atomic ingestion](../../../src/modules/source-ingestion/ingest-source.ts) now persists prepared canonical observations with replay receipts, revision/approval rechecks, complete-only checkpoint advancement, Source-local withdrawals and rollback protection. Tests inject complete snapshots; bounded France Travail collector is not wired into a proven complete-sync path. Separate [staging](../../../src/modules/source-ingestion/stage-source-run.ts) stores only bounded ID/hash evidence, never canonical publication or checkpoint advancement.
- [Permission gate](../../../src/modules/source-ingestion/permission.ts) requires minimum registry fields/domains/operations and approved status, but **ignores accepted terms version**. Missing/mismatched acceptance does not block retrieval. Terms/reuse rights remain unverified despite credentials and seeded approval.
- Catalog read/UI groundwork exists, but no complete France Travail run yields validated Available listings, required logo/license/provenance detail or safe Apply owner journey. Generic replay/failure tests are partial evidence, not completion of Source-specific acceptance criteria.

## Current prerequisite verification (2026-10-04)

The checkpoint manifest discrepancy is fixed without weakening observation
timestamps or unsupported checkpoint validation. Strict UTC minute checkpoints
now match the existing comparison contract. The ingestion suite passes 93 tests;
full tests pass **575 tests across 34 files**, and typecheck passes. Seven new
regressions cover representation equivalence, backward time and invalid minute
inputs. All seven implementation criteria remain incomplete; this prerequisite
does not prove nationwide collection or catalog publication.

The first criterion is reconciled with the already-recorded [owner policy
override](../../../docs/mvp-v2-progress.md#owner-policy-override). It does not
restore a custom accepted-terms gate or assert new legal clearance.

## Historical verification

Audit baseline `382a0da` includes pre-existing modified ingestion/staging files and untracked identity/LBA fixture/catalog documents; audit leaves them intact. `npm test`: **557 passed, 1 failed across 30 files**. Failure: `accepts non-backward complete UTC checkpoint '2026-01-02T00:00:00Z' from '2026-01-02T00:00Z'`; `Error: Invalid source manifest` at [ingest-source.ts:154](../../../src/modules/source-ingestion/ingest-source.ts#L154), called from [ingest-source.test.ts:192](../../../src/modules/source-ingestion/ingest-source.test.ts#L192). Do not claim full-suite success. Typecheck, production build and disposable Compose foundation/preview journey pass.

Next: partitioned complete-view evidence, collector-to-atomic-commit integration,
trusted destinations, full-detail provenance and full-sync owner journey. Legal
metadata review follows the existing owner deferral; the checkpoint discrepancy
recorded in the historical audit is resolved. Acceptance boxes remain unverified.
