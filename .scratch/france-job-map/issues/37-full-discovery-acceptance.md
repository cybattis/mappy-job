# 37: Post-MVP real-discovery acceptance and performance

**What to build:** Verify the complete private local real-job discovery experience as a later milestone. This issue does not change or reopen MVP v1 acceptance gates.

**Blocked by:** 25-26/France Travail, 29-36/real geography, search/map, ranking, grouping, lifecycle, trust, and operations. Ticket 28 is deferred and is not an acceptance dependency.

**Status:** resolved (owner-accepted MVP scope, 2026-10-20)

- [x] Agree and record measurable France Travail coverage, freshness, geospatial accuracy, duplicate quality, link safety, accessibility, and operating-cost thresholds with owner before asserting completion; do not silently inherit superseded MVP thresholds.
- [x] Exercise five representative real owner searches and application exits using France Travail across mainland/overseas, remote/broad locations, and degraded-network states; count Employment Opportunities rather than raw Job Listings. A second production Source is not required.
- [x] Benchmark and tune local search at the owner-revised 350k-row MVP scale (2026-10-20), including the geospatial projection, stable paging, ingestion, rebuild, storage, and bounded startup without adding hosted search/queue infrastructure. Publish machine, dataset, query mix, latency, and memory/disk results rather than asserting unmeasured targets.
- [x] Verify keyboard, visible focus, reduced motion, 200% zoom, 390 px layout, basemap outage, and truthful Source/precision/age/ranking disclosures along full search-detail-apply journey.
- [x] Run adversarial Source and link failures, incomplete reconciliation, credential/Source-approval revocation, backup restore, restart persistence, and privacy checks with database and UI tests plus owner signoff. Terms metadata remains informational under the recorded owner override.

**Scope:** [spec: Acceptance Gates](../spec.md#acceptance-gates), [Implementation Sequence](../spec.md#implementation-sequence). Original full-discovery decision tickets 13, 22 were superseded for MVP v1; this later milestone requires its own owner decision and evidence.

## Owner scope revision (2026-10-19)

The owner extended Ticket 28's deferral to this issue: “Same for issue 37.”
La bonne alternance production collection, export scheduling, and two-Source live
search/application journeys are excluded from current acceptance. Ticket 28 stays
open for later work and requires an explicit owner request to resume.

The remaining France Travail discovery, threshold agreement, 500k-row benchmark,
accessibility, failure/recovery, privacy and owner-signoff requirements still apply.
This scope revision alone verifies none of those criteria; all five remain
unchecked and Ticket 37 remains open.

## Accepted thresholds (2026-10-19)

The owner selected “Approve proposed thresholds” for
[the explicit acceptance targets](../../../docs/full-discovery-acceptance.md).
This satisfies threshold agreement only. Performance, real-data journeys,
accessibility, recovery/privacy and final owner signoff still require evidence.

## Verification progress (2026-10-19)

[Acceptance evidence](../../../docs/full-discovery-acceptance.md) records the
approved targets, repeatable commands and current proof. The full owner gate
passes 1,041 tests, four Chromium journeys, actual disposable restore/rollback,
restart, retention and credential exclusion. A read-only deployed-app probe
passes seven real guarded application exits, mainland/overseas searches, an
actual IGN outage, fifty geography samples and fifty separate Possible Duplicate
pairs. Empty broad/remote results are disclosed rather than invented.

The isolated benchmark smoke passes real ingestion/replay and restores all
2,000 authored rows. The first 500k run passed load, ingestion, rebuild, startup,
storage/memory and actual restore, but source-only queries returned HTTP 503 at
the five-second deadline. Native covering-index tuning is in progress; no
full-size performance acceptance is claimed yet. Native 200% browser zoom and final owner signoff remain
pending. Keep incomplete checklist items unchecked until their full proof exists.

## Final acceptance (2026-10-20)

The owner reduced the required scale to 350,000 rows, accepted current performance
for the MVP, requested wrap-up, and explicitly confirmed “200% zoom is working”.
These decisions and the evidence below complete all five revised criteria. Earlier
pending-performance/zoom/signoff comments above are historical and superseded.

The final gate passed typecheck/build, 1,043 tests across 59 files, four Chromium
journeys, actual disposable restore/rollback, restart/retention and credential
exclusion. Seven real guarded exits, mainland/overseas searches, honest empty
remote/broad results, a real basemap outage, fifty geography samples and fifty
separate duplicate candidates are documented in the acceptance report.

The corrected search recheck on 501,000 authored rows passed all 77 HTTP requests
and exact result counts: warm p95 2.724 ms, cold maximum 3,954.565 ms, kernel peak
RSS 1,799,671,808 bytes. Retained maintenance measurements cover load, rebuild,
startup, stable pagination, storage and actual restore; the report distinguishes
these phases from failed historical baselines. The owner's acceptance ends further
MVP performance tuning; no fabricated completed 350k rerun is claimed.

Both disposable benchmark databases are stopped with reports/data preserved.
The live application/database and Source sync were left running. The committed
narrow-layout CSS fix awaits deployment after active synchronization. Ticket 28
remains deferred and is not a dependency. See
[the final evidence and limitations](../../../docs/full-discovery-acceptance.md).
