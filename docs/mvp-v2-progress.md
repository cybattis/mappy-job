# MVP v2 progress

## Full-discovery accepted for the MVP (2026-10-20)

Ticket 37 now has owner-approved thresholds in
[the acceptance report](full-discovery-acceptance.md). Deferred La bonne alternance
integration remains excluded. Search qualifies and groups candidates once,
hydrates only displayed cards and uses a bounded cache invalidated by database
generation and the next visibility-clock transition. Clock-only writes preserve
the existing text projection; lifecycle batches remain atomic and bounded.
Status reads no longer rewrite the canonical catalog. Grouping reads only its
identity facts and Possible Duplicates require a stated shared commune.

The full owner gate passes 1,043 tests, four Chromium journeys, actual disposable
restore/rollback, restart, retention and credential exclusion. Seven real guarded
application exits, fifty geography samples, fifty distinct duplicate candidates
and an actual basemap outage pass in the deployed app. The owner reduced the
required scale to 350,000 rows, accepted current performance for this MVP, asked
to wrap up and confirmed actual 200% browser zoom. Ticket 37 is resolved.

The current-code recheck on 501,000 authored rows passed all 77 HTTP requests,
warm p95 2.724 ms, cold maximum 3,954.565 ms and kernel peak RSS 1.800 GB.
Full maintenance/restore measurements and disclosed failed/cancelled runs are in
the acceptance report. No further benchmark is required for this MVP. Both proof
database containers are stopped; their data and evidence are preserved. Live
synchronization is left running. The tested narrow-layout CSS fix was deployed with the catalog UI update on
2026-10-20. The later France map bounds update replaced frontend assets without
restarting active synchronization.

## Trust controls and local recovery (2026-10-17)

Tickets 34–36 now have persisted destination recovery, guarded Apply/original
links, private listing corrections and reversal, Source-identity retention,
About the data, System status and owner maintenance controls. Source facts stay
separate from private display values. Stored destination checks and host cooldowns
survive synchronization/restart; owner choices survive withdrawal, ninety-day
purge and regrouping. Operational logs use closed fields and bounded retention.

Backup acceptance now requires an actual disposable database restore, table reads,
cleanup and a SHA-256 receipt. PostgreSQL client major matches the supplied server.
Migration and daily backups retain seven proven copies. Full replacement requires
snapshot confirmation, takes a verified pre-restore copy and rolls back atomically
on failure. Reset keeps the existing yesterday-only collection scope and preserves
canonical listings, private choices and nationwide reconciliation evidence.

The complete owner gate passes typecheck/build, 1,029 tests across 59 files, four
Chromium journeys, disposable Compose restart, real replacement/rollback, retention
and credential exclusion. The final additional runtime proof verifies daily backup
idempotence across restart. The owner's local migration-safety tests remain outside
the implementation commit; only their expected migration lists were extended.
An additional 501-listing failure between normalization batches and safe retry
also passes, preserving Source facts and owner choices.

The existing live project is running schema 10 after a restore-proven pre-migration
backup. Its startup snapshot retains 37,779 Available, 147 Stale and 1,081 Suppressed
France Travail listings and no withdrawals; automatic collection remains enabled.
A read-only live Chromium check finds 50 real results, current Source details,
new private controls and a guarded HTTP 303 Apply redirect. Detail and System fit
390 px with no JavaScript errors. No full restore or private correction was
performed against the owner's data for this automated check.

The owner explicitly confirmed “34-35 issue validated” on 2026-10-17, completing
the new real-listing inspection and correction/reversal acceptance. Tickets 34–35
are resolved. On 2026-10-19 the owner deferred Ticket 28 and removed production LBA
integration from Ticket 36's current MVP acceptance. The revised Source-control
criterion is satisfied by the existing France Travail and shared maintenance
proofs; Ticket 36 is resolved. La bonne alternance remains clearly
reported as unavailable for production collection; approved stored-data maintenance
is independent of France Travail. The [local runbook](local-operations.md) describes
the controls, commit boundaries, retention, recovery and remaining Source dependency.

The owner confirmed yesterday-only Reset. The earlier decision to keep Ticket 36
open until Ticket 28 is implemented is superseded by the 2026-10-19 deferral above.
The earlier response that Tickets 34–35 were not yet checked is superseded by
their validation above. No additional LBA
production integration or domain approval is implied by this work.

The owner extended the same deferral to Ticket 37 on 2026-10-19. Its current
full-discovery acceptance uses France Travail and no longer requires Ticket 28
or two production Sources. That deferral alone checked none of its criteria;
Ticket 37 was subsequently accepted under the 2026-10-20 owner decision above.

## Owner policy override

Owner direction supersedes the old issue acceptance requirements for custom
accepted terms versions. Missing acceptance, placeholder terms metadata, version
mismatch, and changes to captured terms metadata are no longer runtime
authorization blockers in permission checks, readiness, catalog reads, or staging.
This is a runtime policy change, not a claim of legal clearance or new Source
approval. Historical issue/research conclusions remain unchanged; legal metadata
review is deferred.

Source Registry structural fields and explicit approval remain required. Revoked,
paused, unknown, or invalid Sources remain blocked. Credential checks, permitted
operations/domains, positive URL rules, freshness, suppression, and transaction
identity/revision checks remain fail-closed. Optional acceptance environment
variables/types remain compatible but do not authorize anything. Legacy staging
terms columns retain informational metadata; `not-required` means no accepted
version captured, not approval. No registry approvals or migrations changed.

## Owner override: partial France Travail availability (2026-10-15)

The owner explicitly chose **Allow validated partial listings** so real searches
can use observed jobs without waiting for an entirely complete nationwide view.
A committed, individually validated France Travail observation may support
availability for 24 hours after observation, subject to approved application
destinations, successful active checks, territorial rules and suppression.
The UI must disclose incomplete coverage. Partial imports do not refresh missing
or rejected listings, prove withdrawals, advance the complete-reconciliation
checkpoint or claim healthy complete Source coverage. Older observations expire
normally. Other Sources retain their current freshness policy.

This reconciles the previous Source-wide initial-partial hiding rule in the
glossary and ticket 26. Owner confirmation of the actual real-data and native
browser-zoom journey in ticket 31 remains required; this choice is not that
confirmation. The implementation passes the full owner verification gate:
typecheck, production build, 928 tests across 53 files, three Chromium journeys,
disposable startup/restart/private networking and credential exclusion. The
rendered owner journey proves quarantine isolation, checked incremental recovery
and unchanged missing records. No live full-reconciliation claim is made.

## Local runtime foundation completion (2026-10-04)

Issue [23](../.scratch/france-job-map/issues/23-local-runtime-foundation.md) is
resolved under the owner policy above. Its Source-contract criterion now calls
for a versioned local informational scope rather than an unverified upstream
terms revision. [Snapshot v1](source-registry-contracts-v1.md) records the seeded
fields and primary references without claiming legal acceptance. Approval,
required Source domains and ingestion operations remain enforced for both Sources.

The new canonical recovery integration test proves real PostGIS backup-failure
isolation, transactional migration failure, unchanged canonical state, archive
restoration, HTTP 503 diagnostics and successful repair to HTTP 200. Existing
owner migration-lock work and its integration test remain separate worktree
changes. The new `npm run test:secrets` journey proves runtime credential exclusion
from actual browser assets, HTTP, database records, logs and decoded custom
backups, and verifies that the builder excludes an ignored secret file.

Typecheck, production build, the disposable Compose owner journey and credential
exclusion journey pass. Full tests report 561 passed and one unchanged issue-25
checkpoint manifest failure across 32 files; no full-suite success is claimed.
No live Source requests or new approval decisions are part of this completion.

## Fixture catalog completion (2026-10-04)

Issue [24](../.scratch/france-job-map/issues/24-fixture-source-through-trustworthy-catalog.md)
is resolved. Basic catalog detail displays per-Source originals, lifecycle,
publisher identity, dates, location evidence, transformation disclosures,
attribution, terms metadata, maintained license links and permitted destinations.
Fixture licensing and destination checks remain explicitly synthetic.

`npm run test:fixture-journey` proves production ingestion/catalog/HTTP/React
boundaries with real isolated PostGIS and HTTP, rendering and selecting detail in
a DOM environment. Destination DNS/HEAD is simulated only in this test database;
production default fixture exclusion and the suppressed offline demo remain.
Full snapshots prove replay and transaction failure isolation. Incomplete and
unknown-identity runs preserve checkpoint/availability; complete withdrawal
removes the rendered destination. See [journey documentation](fixture-catalog-journey.md).

Focused checks pass 25 tests; typecheck, build and both rendered/Compose journeys
pass. Full tests report 567 passed and one unchanged issue-25 manifest failure
across 34 files. Live synchronization and physical-browser testing are not
claimed. Existing owner worktree changes remain untouched.

## France Travail synchronization prerequisite (2026-10-04)

The known generic ingestion checkpoint regression is fixed. Existing checkpoint
comparison already supports UTC minute precision, but Zod's default datetime
validator requires seconds. The checkpoint schema now accepts strict minute UTC
timestamps and validates their calendar/year bounds after a temporary seconds
normalization. Stored values and observation timestamp policy are unchanged.
Seven regressions cover equivalent representations, backward time, invalid
calendar/year, missing UTC, offsets and control characters.

The focused ingestion suite passes 93 tests. Full tests now pass **575 tests
across 34 files**, and typecheck passes. This is a verified prerequisite for issue
25, not complete nationwide synchronization. That issue still requires exhaustive
collection, bounded large-scale canonical staging, destination checks and a
Source-specific owner journey.

## France Travail complete synchronization (2026-10-05)

Issue [25](../.scratch/france-job-map/issues/25-france-travail-complete-synchronization.md)
is resolved. The production manual synchronization path collects two matching
nationwide traversals, validates paginated leaves through the API's 3,150-result
window, and partitions larger buckets. Parent identity/hash conservation and a
sanitized traversal digest prove the observed complete view. Changing or
unsplittable views fail closed; no atomic provider snapshot is claimed. Missing
previous records require positive detail evidence rather than absence withdrawal.

A private hash-only SQLite index and validated/redacted prepared spool replace
the former small-source memory cap for this path. Explicit limits are 2,000,000
records and 8 GiB per disk path, with an 8 MiB SQLite cache. Core atomically writes
curated detail, provenance, active destination evidence, approved policy and
collection evidence, membership/history, and checkpoint. Unchanged observations
refresh health evidence without duplicating history. Failed diagnostics expire
after 24 hours; committed replay receipts remain available.

Runtime credentials support environment values and mounted secret files with
bounded complete UTF-8 reads and sanitized validation. Source approval, domain and
operation checks remain mandatory. The reversible
[v2 default domain policy](source-registry-contracts-v2.md) permits only the
Source-supplied official application gateway and preserves customized fields and
approval status. The catalog renders the local official logo, update date,
functional Source detail, license/attribution, originals and disclosures, Location
Precision, and safe Apply links.

The [runnable journey](france-travail-journey.md) synchronizes 3,201 authored
records from a clean disposable PostGIS database through production transport,
core ingestion, real HTTP and React DOM. It proves committed replay, unchanged
identity/history, and exact failure isolation for collection, unresolved detail,
destination and SQL failures. Focused adapter tests additionally cover pagination,
quota handling, drift, fractional timestamps and malformed evidence. Full tests
pass **701 tests across 44 files**; typecheck, build, diff checks, disposable
Compose runtime journey and credential-exclusion journey pass. Vite retains its
nonblocking large-chunk warning. No live full synchronization, owner database
mutation, credential exposure, or physical-browser proof is claimed. Owner
migration-lock work remains separate.

## France Travail lifecycle and first-slice verification (2026-10-05)

Issues [26](../.scratch/france-job-map/issues/26-france-travail-incremental-lifecycle.md)
and [27](../.scratch/france-job-map/issues/27-first-slice-owner-journey-verification.md)
are resolved. The application now runs startup catch-up, 15-minute incremental
collection and daily complete reconciliation through the same manager as manual
CLI and HTTP Run now. PostgreSQL advisory locking spans collection, publication
and retry backoff. Migration 005 persists bounded reports and scheduling state.
Source approval, credentials, API and application domains remain mandatory.

Incremental publication selects records from the committed checkpoint with a
one-second overlap; the checked API's creation-date filters require a validated
nationwide traversal. It never advances full freshness or proves absence deletion.
Complete missing records require positive detail evidence. Expiry and withdrawal
purge bodies, destinations, location projections and derived publication dates,
while preserving minimal identity/history and explicit owner suppression. Stale
listings stay hidden until complete recovery. Source status and its persistent
banner clear selected Apply links when evidence changes.

Retryable failures receive at most three retries with exponential backoff and
jitter. Longer supported Source hints defer collection without a blocking wait;
the deadline also guards manual attempts and survives restart. Hints beyond the
supported 24-hour range pause collection for operator review. Failed recovery
retains degradation until successful complete commit. Default manual and scheduled
recovery select complete collection; explicit incremental collection cannot erase
that failure state.

`pnpm test:owner-journey` passes typecheck, production build, **754 tests across
48 files**, disposable Compose startup/restart and credential-exclusion proofs.
Focused adapter/transport, manager, lifecycle and UI regressions pass; independent
review found no remaining blockers; `git diff --check` passes. The combined real
PostGIS/HTTP/React journey proves canonical/provenance values, safe Apply evidence,
replay and failure isolation, stale hiding, purge, suppression, full recovery,
verified backup restoration and persisted restart state. See
[the one-command journey](first-slice-owner-journey.md).

No live Source collection, owner database mutation or physical-browser proof is
claimed. Vite's large-chunk warning remains nonblocking. Existing owner migration
locking work remains uncommitted and separate; its test expectations were updated
for migration 005. Existing sample atlas and offline La bonne alternance groundwork
are preserved without later production feature expansion.

## Dedicated France Travail synchronization page (2026-10-05)

The owner requested that all France Travail status and synchronization controls
move to their own page. Navigation now opens `#france-travail`, including direct
loading and browser history navigation. Health, counts, deadlines, detailed run
reports and Run now appear only there. The verified catalog retains a compact
degradation warning linking to that page; sample and offline views omit status UI.
One mounted poll continues across pages, preserving stale-detail invalidation and
running synchronization state without duplicate status requests.

The owner journey now renders the actual application, visits the synchronization
page for recovery, and returns to the catalog. Focused UI and real PostGIS/HTTP
journey checks pass (23 tests). Full tests pass 757 tests across 48 files;
typecheck, production build, backlog validation and diff checks pass. Existing
owner migration work remains separate. This UI change adds no live Source calls
or runtime synchronization behavior.

## France Travail synchronization failure follow-up (2026-10-05)

The owner reported `FRANCE_TRAVAIL_SYNCHRONIZATION_FAILED` from manual frontend
synchronization. The supplied local URL is not reachable from this workspace,
so the original runtime cause and a live nationwide run remain unconfirmed.
Regression tests reproduced two collector rejections of valid response forms:
HTTP 206 on the terminal page and bodyless HTTP 204 without a Content-Range
header. Both are now accepted. Numeric ranges, counts, matching traversals,
partition conservation and positive deletion evidence remain required.

Source Ingestion now validates and copies typed, Source-neutral failure reasons
and optional HTTP status into failed receipts and operation reports. The Source
page explains specific fixed error codes. Authentication, authorization, invalid
requests and malformed responses stop after one attempt; temporary failures
retain the existing initial attempt plus three bounded retries and durable
Source delay handling. Raw provider bodies, credentials and exception causes
never cross the failure boundary.

Verification: `pnpm test:owner-journey` passes typecheck, production build,
785 tests across 49 files, disposable Compose startup/restart and credential
exclusion. Regression cases cover accepted terminal/empty responses, contradictory
coverage rejection, permanent failure retry suppression, safe error metadata and
canonical/checkpoint preservation. Existing owner migration work remains separate.

## Verified slice

Baseline: `c5b4d9e`. This slice removes terms gates and adds regressions for missing,
blank, mismatched, placeholder, and changed terms; revoked/invalid registry and
URL-safety regressions remain in place. Owner-provided catalog JSON remains
untouched and excluded from staging. No network transports added.

Verification for this slice: 68 focused tests across 7 suites and all 406 tests
across 27 suites pass; typecheck, production build, and `git diff --check` pass.
Vite reports a nonblocking large-chunk warning; no dependencies changed.

Keep commits small and regularly verified: focused regressions, full tests,
typecheck, build, and `git diff --check` must pass before each implementation
commit. Record verification results with each progress update; Git history is the
canonical commit ledger.

## France Travail backend transport slice

Baseline: `36435ed`. Backend-only OAuth2 client-credentials and search transport
now feed the existing France Travail adapter. Fixed official endpoints and scope;
range validation permits at most 150 results, start <= 3000, end <= 3149. Current
Source Registry approval/domain/operation checks run before every token or search
request, including retries, cached-token pages, and the single 401 refresh. Tokens
stay in process memory; credentials come from runtime environment only. No client
exposure, DB/staging/checkpoint/canonical writes, or scheduler added.

Each attempt has a 10-second timeout covering approval, fetch and body reading.
Token bodies cap at 16 KiB; search bodies at 8 MiB, including streamed responses.
Redirects are rejected. Only 429/5xx retry, at most twice per HTTP operation, with
backoff/Retry-After capped at 2 seconds. A search 401 permits one approved token
refresh and GET replay. Network/provider errors and command output use fixed codes
or counts/flags, never raw listing values, tokens or credential values.

Explicit manual invocation, after separate owner authorization for a live run:

```sh
# Supply credentials securely in process environment, never as command arguments.
# Required: DATABASE_URL, FRANCE_TRAVAIL_CLIENT_ID, FRANCE_TRAVAIL_CLIENT_SECRET.
pnpm exec tsx src/server/commands/collect-france-travail.ts --manual
# Or, after pnpm build:
node dist/server/commands/collect-france-travail.js --manual
```

Command reads the registry only and prints a count-only sanitized summary on
successful bounded collection. `status=incomplete` and `complete=false` remain
unconditional. Any `retrievalFailures > 0`, including denied authorization or
missing credentials, rejects collection with `FRANCE_TRAVAIL_COLLECTION_FAILED`;
the CLI prints that fixed failure code and exits nonzero, never a success summary.
A covered bounded partition is not nationwide coverage or full synchronization.
No live API call or credentialed smoke probe performed. Owner catalog JSON remains
unchanged/untracked.

Verification: 61 focused tests across 2 suites and all 467 tests across 29 suites
pass; typecheck, production build, and `git diff --check` pass. Vite retains its
nonblocking large-chunk warning. Tests use fake fetch/responses and no real API
credentials or France Travail network calls. No dependencies changed.

## Transport policy and manual-command follow-up

OAuth credential authority and Source data domains are distinct trust boundaries.
The fixed HTTPS credential endpoint is
`https://entreprise.francetravail.fr/connexion/oauth2/access_token?realm=/partenaire`.
`entreprise.francetravail.fr` is separately trusted by backend transport policy for
OAuth client credentials only; it need not be added to Source Registry
`permitted_domains`. Caller options, environment, and registry entries cannot
replace the OAuth URL. Redirects remain blocked. The data endpoint remains fixed
at `https://api.francetravail.io/partenaire/offresdemploi/v2/offres/search`;
Source Registry must still explicitly approve France Travail, permit authenticated
API ingestion, and include `api.francetravail.io` for data calls. Current Source
approval/operation/data-domain policy still gates every token and search attempt.
No registry change or artificial token-host approval blocker is introduced.

Regressions cover runtime endpoint-override attempts, authorization denial,
missing credentials, revocation, registry exceptions, retrieval failure after
observations, and cancellation during stalled fetch/body reads. Successful bounded
collection retains count-only incomplete output; no canonical mutation is added.

Verification: 65 focused tests across 2 suites and all 471 tests across 29 suites
pass; typecheck, production build, and `git diff --check` pass. Vite retains its
nonblocking large-chunk warning. No live requests, credentials, new dependencies,
or owner catalog changes.

## Owner-authorized one-row live smoke probe

2026-10-01, baseline `0a2b9f0`. Temporary probe command (script removed in
`finally`; not a supported CLI or broad collector):

```sh
env -u NODE_DEBUG -u NODE_OPTIONS pnpm exec tsx /mnt/mappy-job/.ft-live-smoke.ts
```

Purpose: check real OAuth/search transport and one response shape, not ingest or
prove coverage. Used `startIsolatedPostgis` and `runMigrations` with disposable
backup; migration-seeded approved France Travail registry was reread through
`evaluateSourcePermission` before every request. Owner `.env` loaded only through
`process.loadEnvFile`; owner DB and `.env` unchanged. Existing secure transport,
fixed official endpoints, environment credentials, and range `0-0` only. Fetch
observer allowed each endpoint once and stopped on HTTP failure, preventing
retries/401 refresh for this probe. No canonical/staging/checkpoint writes.

Sanitized evidence: token HTTP `200`; search HTTP `206`; validated Content-Range
`offres 0-0/488498`; result count `1`. Adapter-required `id` and `intitule` present
as strings. Documented `dateCreation`, `dateActualisation`, `typeContrat`, and
`romeCode` present as strings; `lieuTravail`, `entreprise`, `origineOffre`, and
`contact` present as objects. Location latitude/longitude present as numbers;
commune/postal code/label present as strings. `origineOffre.urlOrigine` present as
string with allowlisted hostname `candidat.francetravail.fr`;
`contact.urlPostulation` present as string, hostname withheld by positive allowlist.
No response field contents, description, raw JSON, other headers, credentials, or
tokens printed or retained. Probe exited `0`, no failure code. `finally` closed DB,
stopped disposable container (absence checked), deleted backup directory and
script. No concrete transport contract mismatch observed; no production changes.

Limits: one row only; no value/date/URL validation or partner-destination proof,
no pagination/retry/refresh exercise, no staging/publication/lifecycle validation,
no nationwide completeness proof. Reported total is not coverage evidence.
Verification: live command and `git diff --check` pass; doc-only update, automated
suites not rerun.

## Bounded source-neutral canonical ingestion

Baseline: `617698d`. Backend API `ingestSource({ database, adapter, request,
policy, baseRevision })` accepts an injected `SourceAdapter` and
`PreparationPolicy`; no accepted-terms option or runtime environment lookup.
Current database Source Registry approval, structural operation/domain policy,
and approved preparation hostnames gate collection. Only current approved
metadata is fingerprinted before retrieval and rechecked under the final registry
row lock; informational terms changes do not invalidate an otherwise approved run.
Adapter receives only the collection request, never registry metadata/credentials.

This is explicitly a **small-source in-memory slice**, capped at **5,000
observations and 32 MiB of serialized prepared observation bytes per collection**.
Retry diagnostics cap at 1,024; partition evidence caps at 128 partitions. Bounds
are not a total-process heap limit: adapters own bounded raw retrieval and runtime
cancellation/timeouts; preparation temporarily handles one raw observation.
There is no DB transaction, registry lock, or persisted payload during retrieval.
Do not route a 250k-row export through this API or claim large-export support.

Exactly one terminal manifest is required, with matching count, valid partition
coverage, unique safe identities, and validated dates/checkpoints. Current adapter
checkpoints are UTC timestamps or null, not arbitrary/query-bearing cursor IDs.
Malformed evidence, duplicate/conflicting identities, bound violations, and unsafe
diagnostics fail without persisted receipts or canonical writes. Provider/parser/
driver errors and cancellation reasons are replaced with fixed safe errors.
Diagnostics persisted in committed receipts contain allowlisted codes/counts only.

`complete=false`, any prepared rejection (including unknown identity), or
retrieval-failed evidence persists a code/count-only incomplete run receipt. No
partial listings, listing observations, destinations, locations, withdrawals, or
checkpoint/revision changes; existing canonical rows remain byte-for-byte intact.
Complete valid snapshots atomically create/update Source listings, stable
opportunity membership, pending destinations, PostGIS locations, Source change
log, and sync checkpoint/revision. New/changed listings remain suppressed; this
API never promotes canonical visibility. Full-scope absence withdrawal applies
only to complete eligible evidence; incremental scope uses explicit deletion only.
Backfill cannot withdraw absent/explicitly deleted listings without a separate
approval path. Withdrawal purges canonical body/destination/location evidence;
reinstatement preserves listing/opportunity IDs as in fixture ingestion.

Canonical mutations alone are shared with fixture ingestion; fixture-specific
collection, authorization, evidence eligibility, replay, and reports remain
unchanged. Final transactions use Source Registry and existing sync-state
`FOR UPDATE NOWAIT` locks plus sync revision/checkpoint fencing. Stable committed
run keys replay receipts without Adapter calls; conflicting reuse, stale bases,
and concurrent commits fail. Dry-run returns proposals without any persisted run
or canonical/checkpoint changes. No migrations, dependencies, registry approvals,
scheduler, HTTP/UI widening, or live command wiring added; owner docs/catalog
unchanged. Existing bounded France Travail adapter still always reports
`complete=false`; no fabricated full France Travail snapshot.

Verification: 434 focused tests across 12 suites (78 new source-ingestion tests)
and all 549 tests across 30 suites pass; typecheck, production build, and
`git diff --check` pass. Vite retains its nonblocking large-chunk warning.
Manual extraction comparison confirms canonical mutation logic matches baseline
fixture logic after only Source/run/cancellation substitutions. Independent review
was attempted but unavailable due to the harness subagent depth limit. All new
PostGIS tests use injected fake adapters and explicitly seeded approved registries;
no `.env`, real credentials, or live upstream calls. Bounds cover prepared evidence,
not total heap or transaction duration; final per-row canonical writes can still
cause contention near the cap, and upstream adapters own retrieval timeouts.

## Geography, real search and map implementation

Tickets 29–31 now have a nationwide pinned INSEE/La Poste/IGN reference,
evidence-preserving claim resolution, bounded geocoding queue/cache, PostGIS
radius search, the official ROME hierarchy/appellations, one-member facet
qualification, deterministic pages/ranking, and a real search/map UI. The UI
keeps synthetic samples separate, labels approximate communes, preserves Source
differences, and provides a separate reasoned Possible Duplicate review sheet.
Tickets 29, 30, 32 and 33 are resolved from recorded implementation proof.
Ticket 31 retains its explicit owner-confirmation criterion; the remaining
discovery backlog stays open.

Verified proof: typecheck/build, **831 Vitest tests across 53 files**, three
Chromium journeys against isolated PostGIS and production HTTP, Compose
startup/restart/private networking, and credential exclusion from
assets/HTTP/database/logs/decoded backups. The final three-member retention
regression subsequently passed with the complete focused geography/search/
grouping/lifecycle gate: **41 tests across four files**, plus typecheck and server
build. Grouping retains identity/hashed agreement through withdrawal and anchor
deletion, validates changed reappearance claims, and respects Keep separate.
Source direct preference requires positive publisher/job URL evidence; unknown
domain ownership gets no preference. Primary selection considers every
qualifying section without combining member fields. Historical publication
dates survive withdrawal/reappearance.

The reference refresh records La Poste `dataUpdatedAt` instead of crediting a
mutable download with a fixed edition. The manifest pins the source byte hashes
and content hash and includes every covered overseas commune. Refresh/rebuild,
geocoder limits and owner acceptance steps are in the
[real search journey](real-search-journey.md). No live Source population was
added or claimed by this work. Ticket 31 still requires owner confirmation of
real-data journeys, including native browser zoom.

## Remaining implementation blockers

- Live transport: LBA authenticated retrieval and live ingestion/staging/finalization
  wiring remain unshipped. France Travail transport passed an owner-authorized
  one-row live smoke probe and a bounded live partial import. Nationwide complete
  live ingestion remains unverified.
- France Travail live verification: complete observed nationwide coverage is now
  verified through sanitized replay. A credentialed full live run and atomic
  provider snapshot remain unverified; mutable views may require retry.
- Large-export canonical merge: live staging remains evidence-only. Its resumable
  250k-row path still needs bounded/paged canonical finalization, cleanup/recovery,
  and checkpoint/Source-wide merge wiring for La bonne alternance. The France
  Travail prepared-spool path is not completion of that export workflow.
- Lifecycle: injected complete/incremental snapshots now cover atomic withdrawal,
  purge and stable reinstatement. Real live evidence, freshness/expiry, failed-run
  recovery, removal controls, retention cleanup, and active destination checks
  still require the remaining lifecycle tickets. France Travail active checks,
  failed-run rollback and diagnostic retention are verified in ticket 25.

Runtime readiness reports prerequisites, not completion of these live features.
Legal metadata review is deferred work, not the custom acceptance runtime gate.

## Live partial catalog verification, 2026-10-16

The owner-authorized Compose runtime now serves 147 real Available France
Travail listings from a bounded 150-observation import. All Available listings
passed production pinned application-link checks; one outside-territory and two
unresolved-territory listings remain suppressed. The import is committed but
explicitly incomplete. Source health is degraded, full reconciliation/checkpoint
remain null, and no listing was withdrawn. Automatic synchronization is enabled.

Live Chromium proof covers Source filtering, 50-to-100 result pagination,
Source details and the checked application link, and a 390 px viewport with no
document overflow. The real Source title also exposed internal clipping; detail
sheet text now wraps, verified against that same live title. Client build and
all three isolated Chromium journeys pass after the CSS change. IGN tile failure
remains visible with the list/detail/application flow preserved. Ticket 31
still awaits owner confirmation of the real-data journey and actual browser zoom.

## Owner-requested recent collection and map repair, 2026-10-16

Live manual, CLI and scheduled synchronization now fetch only listings published
within a frozen rolling 72-hour UTC window. Every partition/page preserves those
bounds, and local validation quarantines undated, older or future rows even if
the provider ignores its filters. Retries retain the same bounds. The import
remains explicitly partial, preserving omitted listings, full reconciliation
and checkpoint; no absence-based withdrawal is authorized. This temporarily
supersedes the daily-full-reconciliation scheduling policy at the owner's request.

The earlier flat map was a worker asset 404, rather than failed IGN tiles. Vite
now bundles MapLibre's self-contained worker and the shared client entry
configures its URL before either map starts. The browser regression evaluates
a real loaded worker. Live Chromium renders IGN roads, towns and coastlines,
with four successful vector tiles and no failed requests. Source status explains
the three-day policy and reports exact bounds. Focused proof passes 119
collector/synchronization/CLI/status tests, 32 operations tests, the updated
HTTP/UI owner journey, typecheck/build and three Chromium journeys. No authored
test is claimed as owner confirmation of native zoom.

## Latest previous-day collection and destination recovery, 2026-10-16

The owner reported `FRANCE_TRAVAIL_DESTINATION_CHECK_FAILED` during the live
three-day run. A single transient job-host check was restarting the whole
collection. Observation imports now retain those checks as pending and suppress
the affected listing, while checked valid listings remain publishable. Repeated
pending checks keep their status and sanitized code; later successful checks
restore eligibility. Source retrieval, authorization, cancellation, SQL rollback
and default strict-import failure semantics remain enforced.

Live operations now request only yesterday between Europe/Paris midnights.
A successful bounded traversal is complete for that incremental day, with no
nationwide reconciliation, checkpoint advance or absence-based withdrawals.
Completed days wait until the next Paris calendar day; incomplete or failed
runs retain recovery scheduling. DST boundaries and fractional final seconds
are covered explicitly. The Source page distinguishes day completion from
nationwide coverage and explains pending application links. The prior three-day
policy is superseded by this explicit owner follow-up.

Current proof: 267 focused tests across eight files pass, including the
3,201-record HTTP/catalog/replay/rollback journey, the rendered owner journey,
destination deferral/recovery and DST boundaries. Typecheck and production build
pass. The deployed live run `owner-yesterday-20261016` covers
2026-10-15 in Europe/Paris (`2026-10-14T22:00:00Z` inclusive through
`2026-10-15T22:00:00Z` exclusive). It remains collecting on attempt 1; the live
final commit/day completion has not yet been observed. Scheduling is enabled.
