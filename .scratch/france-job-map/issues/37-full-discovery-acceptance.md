# 37: Post-MVP real-discovery acceptance and performance

**What to build:** Verify the complete private local real-job discovery experience as a later milestone. This issue does not change or reopen MVP v1 acceptance gates.

**Blocked by:** 25-26/France Travail, 29-36/real geography, search/map, ranking, grouping, lifecycle, trust, and operations. Ticket 28 is deferred and is not an acceptance dependency.

**Status:** ready-for-agent (post-MVP)

- [ ] Agree and record measurable France Travail coverage, freshness, geospatial accuracy, duplicate quality, link safety, accessibility, and operating-cost thresholds with owner before asserting completion; do not silently inherit superseded MVP thresholds.
- [ ] Exercise five representative real owner searches and application exits using France Travail across mainland/overseas, remote/broad locations, and degraded-network states; count Employment Opportunities rather than raw Job Listings. A second production Source is not required.
- [ ] Benchmark and tune 500k-row local search/geospatial projection, stable paging, ingestion, rebuild, storage, and bounded startup without adding hosted search/queue infrastructure. Publish machine, dataset, query mix, latency, and memory/disk results rather than asserting unmeasured targets.
- [ ] Verify keyboard, visible focus, reduced motion, 200% zoom, 390 px layout, basemap outage, and truthful Source/precision/age/ranking disclosures along full search-detail-apply journey.
- [ ] Run adversarial Source and link failures, incomplete reconciliation, credential/terms revocation, backup restore, restart persistence, and privacy checks with database and UI tests plus owner signoff.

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
