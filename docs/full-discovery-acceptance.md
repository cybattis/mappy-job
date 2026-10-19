# France Travail full-discovery acceptance

Ticket 37 covers the France Travail discovery journey. Production La bonne
alternance integration is deferred to Ticket 28. The synthetic MVP remains
separate. On 2026-10-19 the owner explicitly selected “Approve proposed
thresholds” for the targets below. Results must still prove each threshold.

## Accepted thresholds (2026-10-19)

| Area | Accepted threshold |
| --- | --- |
| Coverage | Commit every observed valid listing or disclose a reason for withholding it. Report collected/rejected/withheld counts and incomplete coverage. Yesterday-only collection does not claim nationwide reconciliation or withdraw absent listings. |
| Freshness | Every displayed FT listing has a validated observation and successful exact-URL evidence no older than 24 hours. Expired or unsafe evidence never exposes an Apply destination. |
| Geography | Inspect 50 real listing claims, including mainland and overseas where supplied: no unsupported precision upgrade or fabricated precise coordinate. Broad/unknown places remain explicitly broad/unknown. |
| Grouping | Inspect up to 50 real multi-member groups or Possible Duplicate candidates, reporting the actual sample size. No false automatic merge in the sample; similarity alone never establishes identity. Count Employment Opportunities, with raw listing counts reported separately. |
| Links | Zero unsafe/stale destinations exposed in adversarial checks; five representative real searches exercise current guarded application exits, with actual remote failures reported separately. |
| Search performance | On 500,000 authored rows, warm HTTP search p95 at most 2 seconds for the published query mix; first requests after database restart at most 5 seconds. Stable pagination has no repeated or omitted opportunities in the measured traversal. |
| Maintenance | Authored canonical load and projection rebuild each complete within 30 minutes; HTTP readiness after normal database restart within 30 seconds. Exclude migrations and restore-verified backups from this startup target and report their durations separately. |
| Resources and cost | Peak application RSS at most 2 GB; database at most 20 GB for the published 500k dataset. No hosted search/queue or recurring paid application service. Report Docker memory, disk, backup footprint and machine details; do not treat these dataset-specific figures as a nationwide import guarantee. |
| Accessibility | Keyboard, visible focus, reduced motion, actual 200% browser zoom, 390 px layout and basemap outage preserve search, detail and guarded Apply. Source, precision, age and ranking disclosures remain factual. |
| Recovery and privacy | Adversarial Source/link failures, incomplete collection, credential/Source-approval revocation, actual disposable restore/rollback, restart persistence and secret exclusion pass. Terms metadata remains informational under the existing owner override. |

The maintenance load measures local canonical writes, projection triggers, actual
grouping initialization and bulk vacuum/analyze, separately from a bounded real
ingestion/replay exercise. Rebuild timing also includes vacuum/analyze. It excludes external
network throughput and must not be described as a 500k real Source import.
Cold measurements mean a database-container restart; the host filesystem cache
is not forcibly cleared. Publish raw repetitions and use the nearest-rank p95.

Run `pnpm benchmark:discovery` for the disposable 500k corpus. It never accepts
`DATABASE_URL`; it creates and removes its own PostGIS container. Small diagnostic
runs accept `--rows=50000 --rounds=2`. Reports live under the ignored
`.scratch/france-job-map/37-benchmarks/` directory, outside Playwright's cleaned
`test-results/` directory. The benchmark measures native canonical loading with
real projection triggers, actual HTTP search, exhaustive selective pagination,
projection rebuild, compiled application startup, database restart and an actual
backup restore. It does not contact external Sources or job destinations.

Run `pnpm test:discovery-live` against the deployed app on loopback for the separate
real-data probe. It reads actual searches/details, inspects guarded application
redirects and opens the approved Source pages without submitting applications or
changing owner choices. Screenshots and sanitized aggregate reports stay under
ignored `.scratch/france-job-map/37-live-reports/`. Actual 200% browser zoom and final
owner signoff remain separate human acceptance checks.

The search service holds at most 32 first-page responses for at most 60 seconds.
Each lookup rechecks the database generation and current Source permission in a
repeatable-read transaction. A cache entry expires earlier at the next listing,
destination, Source-view or future private-hide clock transition. Age-filtered
queries and cursor pages bypass this cache. Database mutations invalidate it;
the guarded Apply endpoint independently rechecks current evidence. Benchmark
reports include an explicit warm-up traversal before measured warm repetitions,
and recreate the search service for each database-restart query.

## Live evidence (2026-10-19)

The read-only Chromium probe passed against the deployed loopback application.
Paris developer, Lyon nursing, Réunion, Guadeloupe, Bordeaux commercial and Lille
searches each opened factual Source details and a guarded 303 application exit.
All seven approved external France Travail pages returned HTTP 200; no application
was submitted. Counts were 27, 73, 31, 3, 25 and 433 Employment Opportunities,
respectively, in the captured responses. These are observations of a changing
Source, not a promised catalog size.

Fifty distinct current listing/location samples matched the pinned commune
representatives, including overseas examples; fifty Possible Duplicate pairs
remained separate and no owner review decisions were submitted. The corpus
returned no broad or explicitly fully remote opportunities in those separate
queries, so those empty results do not claim successful application journeys.
With IGN tile requests deliberately aborted, a seventh real journey retained
8,307 local opportunities, displayed the map-unavailable warning and still opened
Source details and a guarded Apply destination. Keyboard detail focus/return, 390 px overflow checks, reduced
motion and CSS zoom reflow passed. CSS zoom is separate from native browser zoom.

The final deployed-app report and screenshots are in
`.scratch/france-job-map/37-live-reports/2026-10-19T14-46-29.625Z/`. Live evidence does not
replace the remaining full-scale performance and final owner acceptance gates.

## Automated acceptance proof (2026-10-19)

`pnpm test:owner-journey` passed typecheck, production build, 1,041 tests in 59
files and four real Chromium journeys. Its disposable Compose checks passed
restart persistence, owner choices, actual backup replacement, transactional
rollback, daily-backup idempotence, seven-copy retention and corruption rejection.
Credential sentinels were absent from served assets, HTTP, canonical records,
logs and decoded backups. No owner database was replaced in these proofs.

The focused search proof also exercises cache invalidation after Source
revocation and destination expiry, future observation clocks and protection from
caller mutations. Source originals still determine primary-member completeness;
private corrections do not invent Source evidence. The live count/content drift
fix preserves validated day observations as incomplete and cannot authorize
withdrawals or advance nationwide reconciliation.

The current 1,000-row benchmark smoke passed all HTTP, clock/cache, ingestion
replay, restart, compiled-startup and real-restore checks, with 2,000 rows restored
after the additional 1,000-row ingestion exercise. It is a harness proof, not the
required 500k result. The first full-size run completed the write/recovery gates
but failed source-only HTTP search at the five-second statement deadline; it is
not accepted as a passing benchmark. Its 500,000-row canonical load took 549.1
seconds; a separate 1,000-row ingestion/replay phase took 29.4 seconds, producing
501,000 rows and 476,000 opportunities;
projection rebuild took 481.1 seconds, compiled startup 427 ms and actual restore
78.5 seconds. Database size grew from 2.146 GB to 2.820 GB and peak application RSS
was 1.945 GB. The 240.3 MB backup restored all 501,000 authored listings.

The failed baseline report is retained at
`.scratch/france-job-map/37-benchmarks/2026-10-19T14-44-11.010Z/report.json`.
Schema 13 adds narrow covering indexes and limits publisher-evidence lookups to
multi-member groups. Current-state acceptance still requires the corrected
full-size search proof, native browser zoom and final owner signoff. The owner’s
local DB port is now bound to `127.0.0.1:5432`; the app remains on
`127.0.0.1:3081`.

The indexes follow PostgreSQL's
[index-only scan and covering-index rules](https://www.postgresql.org/docs/16/indexes-index-only-scans.html).

## Evidence to collect

- A reproducible disposable 500k-row benchmark with machine, dataset distribution,
  query mix, cold/warm samples, cursor checks, load/rebuild/startup and resource
  measurements. No owner database is selected by the benchmark.
- Five real searches spanning mainland, overseas, remote/broad and degraded
  network behavior, with opportunity counts and guarded exits. Empty results
  remain honest results; they do not prove a successful application journey.
- Representative real geography/grouping review with the actual sample sizes and
  limitations recorded. Authored fixtures remain separate from live evidence.
- Current relevant automated gates and a final owner checklist. Earlier Ticket 31
  and Tickets 34–35 acceptance is retained as history, not new Ticket 37 signoff.
