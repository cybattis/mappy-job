# 25: France Travail complete synchronization

**What to build:** Let the Job Seeker use approved France Travail credentials to perform a complete nationwide synchronization and browse trustworthy Available Job Listings through the catalog journey established by the fixture Source. France Travail authentication, retrieval, pagination, quota handling, parsing, and checkpoint mechanics stay inside its deep Adapter.

**Blocked by:** 24/Fixture Source through trustworthy catalog.

**Contract check (2026-09-30):** Local `docs/catalog/france-travail.json` is OpenAPI schema version `2.01`, not terms acceptance. `/v2/offres/search` supports at most 150 results per range and offsets only through 3149, so an unpartitioned nationwide query cannot prove complete coverage above that cap. Its description says partner listings depend on partner diffusion consent. Require partitioned counts/completeness evidence and separately verified reuse rights before live synchronization; configured credentials alone are insufficient.

**Status:** resolved; complete synchronization and trustworthy catalog journey verified with sanitized replay

- [x] Startup and synchronization obtain France Travail credentials only from runtime environment variables or mounted secret files, validate them without disclosure, and refuse synchronization when Source Registry approval is absent or invalid; accepted-terms versions remain informational under the recorded owner override.
- [x] France Travail Adapter collects a complete nationwide view, handles pagination and quota signals, emits deterministic Source-neutral observations and completeness evidence, and satisfies the shared Adapter contract suite using sanitized fixture replay.
- [x] Successful complete synchronization atomically stores approved Source evidence, required full detail, provenance, normalization metadata, safe application destinations, run diagnostics, and a committed checkpoint.
- [x] Job Seeker can browse France Travail Employment Opportunities and inspect required Source name/logo, update date, attribution, license link, original values, disclosed transformations, Location Precision, lifecycle, and `Apply on <domain>` destination.
- [x] Replaying the committed checkpoint is idempotent: unchanged Source observations do not duplicate Job Listings, Employment Opportunities, memberships, history, or state-changing audit entries.
- [x] Failed retrieval or invalid terminal evidence preserves previously committed catalog state. Under the owner's partial-import override, explicit incomplete France Travail runs may atomically update validated observations alongside quarantined records, preserving missing and rejected listings. Incomplete runs never advance the checkpoint, complete-reconciliation freshness or withdrawals; rejected payloads are not persisted. Validated observations may support individual availability under the owner's per-listing freshness policy.
- [x] Module-interface tests, database integration tests, and a runnable owner journey prove complete synchronization from a clean database, trustworthy list/detail output, safe outbound application, idempotent replay, and atomic failure isolation.

## Historical implementation evidence (2026-10-01)

- [Transport](../../../src/modules/source-ingestion/france-travail-transport.ts) implements bounded authentication/search with runtime environment credentials and registry rechecks. [Manual command](../../../src/server/commands/collect-france-travail.ts) discards listing observations, reports incomplete and guarantees no canonical mutation. No live collection executed during audit.
- [Adapter](../../../src/modules/source-ingestion/france-travail-adapter.ts) validates injected pages, totals, ranges and identities, but collects at most 3,150 results and always emits incremental/incomplete evidence with unchanged checkpoint. No partitioned nationwide completeness proof. Transport/adapter/command tests pass; they do not establish complete synchronization.
- [Generic atomic ingestion](../../../src/modules/source-ingestion/ingest-source.ts) now persists prepared canonical observations with replay receipts, revision/approval rechecks, complete-only checkpoint advancement, Source-local withdrawals and rollback protection. Tests inject complete snapshots; bounded France Travail collector is not wired into a proven complete-sync path. Separate [staging](../../../src/modules/source-ingestion/stage-source-run.ts) stores only bounded ID/hash evidence, never canonical publication or checkpoint advancement.
- [Permission gate](../../../src/modules/source-ingestion/permission.ts) requires minimum registry fields/domains/operations and approved status, but **ignores accepted terms version**. Missing/mismatched acceptance does not block retrieval. Terms/reuse rights remain unverified despite credentials and seeded approval.
- Catalog read/UI groundwork exists, but no complete France Travail run yields validated Available listings, required logo/license/provenance detail or safe Apply owner journey. Generic replay/failure tests are partial evidence, not completion of Source-specific acceptance criteria.

## Historical prerequisite verification (2026-10-04)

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

## Completion evidence (2026-10-05)

All seven criteria are verified against the production module boundaries and
sanitized replay. The earlier bounded collector remains available as a separate,
nonpublishing command; it is not the complete synchronization implementation.

1. [Runtime credential reader](../../../src/modules/source-ingestion/france-travail-credentials.ts)
   and its tests cover environment and mounted files, complete UTF-8 reads,
   size/control validation, conflicts, partial credentials, and fixed errors.
   [Synchronization security tests](../../../src/modules/source-ingestion/synchronize-france-travail.test.ts)
   prove approval checks before secret access/network, absent/invalid credentials,
   policy changes during retrieval, and no credential/path disclosure. Accepted
   terms remain informational under the recorded owner override.
2. [Exhaustive adapter](../../../src/modules/source-ingestion/france-travail-exhaustive.ts)
   validates every 150-row page through the 3,150-result window, partitions larger
   queries by creation time and then origin/occupation/contract, conserves parent
   unique identities/content hashes, and requires two matching complete walks.
   Its shared contract tests cover 3,201 records, 151/3,150-record single buckets,
   fractional dates, drift, duplicate IDs, malformed ranges/counts/status,
   cancellation, explicit detail deletions, and unprovable views. Production
   transport tests cover bounded quota retries, token refresh, body limits, and
   approval rechecks. The hash-only SQLite index and prepared spool enforce
   explicit record/disk budgets without persisting raw provider bodies.
3. [Production synchronization](../../../src/modules/source-ingestion/synchronize-france-travail.ts)
   uses [atomic core ingestion](../../../src/modules/source-ingestion/ingest-source.ts).
   The completed receipt stores the sanitized collection manifest, traversal
   digest/counts, approved policy fingerprint, diagnostics, and committed
   checkpoint in the same transaction as curated detail, originals,
   normalization, provenance, destinations, lifecycle, and membership.
   Application destinations require current registry permission, an exact
   Source-supplied official listing URL, public DNS, pinned HTTPS, and a valid
   active check. Migration 004 preserves customized registry fields and approval.
4. [Rendered catalog journey](../../../src/test/france-travail-catalog-journey.test.tsx)
   selects a France Travail opportunity through real HTTP and React DOM and
   checks functional detail, Source name/local official logo, four dates,
   attribution/license, original codes, transformation version, Location
   Precision, Available lifecycle, and safe `Apply on candidat.francetravail.fr`.
   Catalog regressions prove current domain revocation hides old destinations.
   Omitted contacts/images/links/unsupported fields are disclosed; unsafe embedded
   URLs are redacted with field-level transformation metadata.
5. The same journey compares complete database snapshots and receipts on committed
   run-key replay, with zero upstream/destination calls. An unchanged new run
   preserves listing IDs/hashes, opportunities, memberships, and change history;
   refreshed health evidence does not create state-change history.
6. The journey proves collection, unresolved detail, destination, and SQL failures
   preserve canonical state/checkpoint. Core integration tests separately prove
   incomplete and known/unknown rejected evidence, cancellation, concurrent
   commits, approval changes, and rollback after canonical writes. Incomplete
   receipts remain code/count-only. Failed receipts contain fixed diagnostics;
   the 24-hour cleanup preserves completed replay receipts. No absence from
   search authorizes withdrawal; missing previous IDs need positive detail proof.
7. `pnpm test:france-travail-journey` is the documented runnable clean-database
   journey. [Journey documentation](../../../docs/france-travail-journey.md) covers
   its boundaries, runtime secrets, evidence, limits, and explicit manual command.
   The full suite passes **701 tests across 44 files**. Typecheck, production build,
   `git diff --check`, disposable Compose runtime journey, and credential-exclusion
   journey pass. All Source responses and credentials are authored replay data.

The API provides no documented atomic snapshot token. Completion means stable
observed nationwide coverage with two matching traversals; changing or
unsplittable views fail without publication. No credentialed live full sync or
physical-browser run is claimed. The implementation has explicit 2,000,000-record
and 8 GiB disk limits, not a measured production-duration or constant-heap claim.
Legal metadata review remains deferred under the owner override. Existing owner
migration-lock changes are preserved outside this ticket's commits.

## Partial-import policy and malformed-record regression (2026-10-15)

The owner requested retaining observed valid records rather than discarding the
collection for incomplete coverage. The acceptance criterion above now reflects
that override: France Travail explicitly opts into partial ingestion, while
other Sources retain strict rejection. Complete reconciliation still requires
complete, quarantine-free evidence; partial ingestion cannot establish freshness
or withdraw missing listings.

Run `ff6776e9-7f55-41bf-8ada-e8e749ad5f41` stopped after 164,714 accepted
observations with `coverage.check=invalid-listing`. Malformed identities or titles
now yield fixed-code rejection observations instead of aborting the collection.
Unsafe, oversized or missing identities remain anonymous; rejected raw payloads
are never stored or published. Valid observations commit as partial evidence,
and a rejected record cannot replace an existing listing.

Verification: **205 tests across four files** pass (78 exhaustive-collector,
4 index, 108 core-ingestion, 15 production-synchronization tests), together with
typecheck and server build. Regressions cover malformed late-page records,
pagination across an entirely invalid page, safe rejection audits, replay,
checkpoint/freshness preservation and strict complete-manifest rejection.
Production database tests commit 150 valid updates alongside one quarantine,
preserve the rejected listing, and exclude private rejected content from stored
evidence. This is sanitized replay evidence, not a live recovery claim.

## Source-supplied origin gateway regression (2026-10-15)

An owner-authorized live replay contained 482,727 validated observations with an
approved official original URL but no application destination. The adapter had
only considered contact fields. It now also accepts the Source-supplied
`origineOffre.urlOrigine` as a fallback when it matches the existing exact
official host, path and listing ID. No URL is synthesized, no domain is added,
and pinned DNS/HTTP checks remain required. One actual supplied gateway passed
the existing active check; no listing URL, payload or credentials were printed.

Five new regressions failed before the fix. **140 tests across four files**,
typecheck and server build pass. Mapping tests reject partner, mismatched-ID and
query-bearing origins. Production database tests prove that an origin-only job
can be published after HTTP 200 and remains suppressed after HTTP 404. The
existing 300-row partial-import integration test now has the same 20-second
budget as other large database cases while the live import consumes CPU. This
does not change partial coverage, freshness, checkpoints or withdrawal policy.

Latest owner follow-up (2026-10-16): transient application-check failure no longer
aborts an observation import. A destination timeout, HTTP 429 or 5xx remains
pending and its listing is suppressed; other valid checked listings can commit.
The older destination-failure rollback evidence above is historical and is
superseded by this explicit per-listing recovery policy. Default strict imports
still fail and roll back. The 3,201-record journey now verifies pending/suppressed
destinations, while Source retrieval/detail and SQL failures still preserve the
entire prior canonical snapshot. Daily scoped completion is documented in issue
26 and does not advance the nationwide reconciliation timestamp/checkpoint.
