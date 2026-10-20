# France Travail full-discovery acceptance

Ticket 37 covers the France Travail discovery journey. Production La bonne
alternance integration is deferred to Ticket 28. The synthetic MVP remains
separate. On 2026-10-19 the owner explicitly selected “Approve proposed
thresholds” for the targets below. On 2026-10-20 the owner reduced the required
benchmark scale to 350,000 rows, accepted current performance for this MVP, asked
to wrap up, and confirmed actual 200% browser zoom works. Ticket 37 is accepted
under that revised scope; Ticket 28 remains deferred.

## Accepted thresholds (2026-10-19)

| Area | Accepted threshold |
| --- | --- |
| Coverage | Commit every observed valid listing or disclose a reason for withholding it. Report collected/rejected/withheld counts and incomplete coverage. Yesterday-only collection does not claim nationwide reconciliation or withdraw absent listings. |
| Freshness | Every displayed FT listing has a validated observation and successful exact-URL evidence no older than 24 hours. Expired or unsafe evidence never exposes an Apply destination. |
| Geography | Inspect 50 real listing claims, including mainland and overseas where supplied: no unsupported precision upgrade or fabricated precise coordinate. Broad/unknown places remain explicitly broad/unknown. |
| Grouping | Inspect up to 50 real multi-member groups or Possible Duplicate candidates, reporting the actual sample size. No false automatic merge in the sample; similarity alone never establishes identity. Count Employment Opportunities, with raw listing counts reported separately. |
| Links | Zero unsafe/stale destinations exposed in adversarial checks; five representative real searches exercise current guarded application exits, with actual remote failures reported separately. |
| Search performance | On 350,000 authored rows (owner revision, 2026-10-20), warm HTTP search p95 at most 2 seconds for the published query mix; first requests after database restart at most 5 seconds. Stable pagination has no repeated or omitted opportunities in the measured traversal. |
| Maintenance | Authored canonical load and projection rebuild each complete within 30 minutes; HTTP readiness after normal database restart within 30 seconds. Exclude migrations and restore-verified backups from this startup target and report their durations separately. |
| Resources and cost | Peak application RSS at most 2 GB; database at most 20 GB for the published authored dataset at the revised 350k acceptance scale. No hosted search/queue or recurring paid application service. Report Docker memory, disk, backup footprint and machine details; do not treat these dataset-specific figures as a nationwide import guarantee. |
| Accessibility | Keyboard, visible focus, reduced motion, actual 200% browser zoom, 390 px layout and basemap outage preserve search, detail and guarded Apply. Source, precision, age and ranking disclosures remain factual. |
| Recovery and privacy | Adversarial Source/link failures, incomplete collection, credential/Source-approval revocation, actual disposable restore/rollback, restart persistence and secret exclusion pass. Terms metadata remains informational under the existing owner override. |

The maintenance load measures local canonical writes, projection triggers, actual
grouping initialization and bulk vacuum/analyze, separately from a bounded real
ingestion/replay exercise. Rebuild timing also includes vacuum/analyze. It excludes external
network throughput and must not be described as a 500k real Source import.
Cold measurements mean a database-container restart; the host filesystem cache
is not forcibly cleared. Publish raw repetitions and use the nearest-rank p95.

Run `pnpm benchmark:discovery --rows=350000` for the revised disposable corpus.
The command without `--rows` retains its 500k diagnostic default; another run is
not required for this accepted MVP. It never accepts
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
ignored `.scratch/france-job-map/37-live-reports/`. The owner confirmed actual 200% browser zoom on 2026-10-20. The performance
acceptance and request to wrap up complete the owner acceptance record below.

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
`.scratch/france-job-map/37-live-reports/2026-10-19T14-46-29.625Z/`. This is historical live evidence; it does not extend the 24-hour freshness
window or promise the same catalog counts on a later day.

## Automated acceptance proof (final rerun 2026-10-20)

`pnpm test:owner-journey` passed typecheck, production build, 1,043 tests in 59
files and four real Chromium journeys. Its disposable Compose checks passed
restart persistence, owner choices, actual backup replacement, transactional
rollback, daily-backup idempotence, seven-copy retention and corruption rejection.
Credential sentinels were absent from served assets, HTTP, canonical records,
logs and decoded backups. No owner database was replaced in these proofs.

The final rerun on 2026-10-20 also covers 390 px System controls at doubled zoom.
The global minimum body width was removed and owner buttons wrap within their
container. Actual native browser zoom was separately confirmed by the owner on 2026-10-20.

The focused search proof also exercises cache invalidation after Source
revocation and destination expiry, future observation clocks and protection from
caller mutations. Source originals still determine primary-member completeness;
private corrections do not invent Source evidence. The live count/content drift
fix preserves validated day observations as incomplete and cannot authorize
withdrawals or advance nationwide reconciliation.

The current 1,000-row benchmark smoke passed all HTTP, clock/cache, ingestion
replay, restart, compiled-startup and real-restore checks, with 2,000 rows restored
after the additional 1,000-row ingestion exercise. It is a harness proof, not the
full-scale performance evidence. The first full-size run completed the write/recovery gates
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
multi-member groups. The subsequent current-code search proof and owner decision are recorded below;
the failed baseline remains a failed run. The owner’s
local DB port is now bound to `127.0.0.1:5432`; the app remains on
`127.0.0.1:3081`.

The indexes follow PostgreSQL's
[index-only scan and covering-index rules](https://www.postgresql.org/docs/16/indexes-index-only-scans.html).

## Performance wrap-up and owner acceptance (2026-10-20)

The owner said “stop a 350 000 rows it is enough”, “Performance is enough for this
mvp version”, “Wrap things up”, and “200% zoom is working”. These decisions
supersede the original 500k acceptance requirement and complete the owner signoff.
No additional tuning or benchmark rerun is required for this MVP.

The final focused search/ingestion recheck used the retained 501,000-row authored
database with code revision `ce79db8`. All 77 HTTP requests returned 200 and
matched the expected result counts. Warm search p95 was 2.724 ms, the slowest
first request after database-container restart was 3,954.565 ms, and kernel
high-water application RSS was 1,799,671,808 bytes. Two actual 1,000-row
FT-shaped ingestion/replay checks in that same process took 29.47 and 28.80
seconds. No external Source or destination requests were made by this proof.

The retained full-run maintenance measurements were: canonical load including
real grouping initialization and vacuum/analyze 657.35 seconds, projection
rebuild including vacuum/analyze 532.22 seconds, compiled startup about 422 ms,
and actual restore 83.73 seconds. The restored database contained all 501,000
rows; its archive was 240.29 MB and the rebuilt database occupied 3.117 GB.
These maintenance figures and the corrected search recheck are separate phases,
not a claim that the historical full-run report passed every original gate.

Machine: Intel Core i5-14600KF, four exposed logical CPUs, 4,041,334,784 bytes
RAM, Linux 6.12.107+deb13-amd64, Node 24.21.0, PostgreSQL 16.4 and PostGIS 3.4.3.
The authored corpus has 20 roles, five places and three contract types; 10% fully
remote, 10% broad locations and 5% explicit shared publisher/job identities.
The eleven-query mix covers text, facets, categories, mainland/overseas radius,
remote, Source-only and no-result searches. Warm measurements include the bounded
first-page cache; cold measurements restart PostgreSQL without clearing the host
filesystem cache. These are local fixture measurements, not a prediction of
450,000 external link checks or nationwide Source throughput.

Evidence retained under ignored `.scratch/france-job-map/`:

- `37-benchmarks/2026-10-19T15-44-06.771Z/search-recheck.json`: passing current-code
  HTTP, exact-count, ingestion/replay and kernel-memory proof; raw samples included.
- `37-benchmarks/2026-10-19T15-44-06.771Z/report.json`: historical full-run
  maintenance/restore measurements and its disclosed pre-fix failures.
- `37-final-all-gate.log`: passing typecheck/build, 1,043 tests in 59 files,
  four Chromium journeys, disposable recovery and credential exclusion.
- `37-benchmarks/2026-10-20T15-10-36.181Z/report.json`: the additional run cancelled
  at the owner's request. It had reached 400,000 rows before cancellation;
  it is not a completed 350k benchmark or a passing full run.

The benchmark process has exited and both retained proof database containers
are stopped. Their data and reports are preserved. The owner's live application,
database and Source synchronization were left running. The narrow-layout CSS
fix was initially held to avoid interrupting an active synchronization. It was
deployed with the catalog UI update on 2026-10-20; the subsequent map update
replaced frontend assets without restarting the running synchronization. La bonne alternance remains deferred to Ticket 28.
