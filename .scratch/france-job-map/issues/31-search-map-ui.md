# 31: Real search and map interaction

**What to build:** Connect the private Atlas split UI to real search results without confusing the synthetic sample map for live openings. Preserve the existing sample-data label and credential-free demo path.

**Blocked by:** 30/Real catalog search, filters, and geographic results; 32/Deterministic ranking for sort controls; 33/Grouping for grouped markers and review drawer.

**Status:** resolved

- [x] Render ranked real-result cards beside sticky synchronized map on desktop; default to list on narrow viewport with sticky `List | Map` switch. Marker selection scrolls/highlights card; card selection focuses marker.
- [x] Show `Search this area` after pan/zoom; activation creates explicit map-center Search Anchor and keeps radius. Changing viewport alone never mutates query/results.
- [x] Show active-filter chips and Apply/Clear all controls in desktop side sheet or narrow bottom sheet; ensure keyboard/focus, 200% zoom, and reduced motion remain usable.
- [x] Cluster markers at viewport/zoom; fan out coincident points without invented coordinates. Load 50 results then `Load 50 more`, not endless scrolling.
- [x] Fully remote section begins open when allowed; broad-location section begins collapsed with count and explanation. Preserve search/list/detail when tiles fail and show clear map warning. Keep IGN PLAN.IGN attribution and caching visible, with manual OSM Standard fallback only; no silent provider switch.
- [x] Provide separate Possible Duplicate utility drawer with evidence and reasoned Merge/Keep separate once issue 33 supplies review actions; do not auto-merge based on visual proximity.
- [x] Responsive UI and integration tests cover marker/list sync, filters, pan-before-search, pagination, clusters, coincident markers, review flow, offline tiles, keyboard use, and 390 px view. Owner confirms real-data journeys.

**Scope:** [spec: Search and Map Interaction](../spec.md#search-and-map-interaction). Visual reference: [Atlas prototype](../prototypes/search-map-prototype.html); decision ticket 10.

## Verification and owner acceptance

`src/client/RealSearchPanel.test.tsx` and the Source lifecycle journey cover
explicit search, facets, stale evidence, details, focus and review behavior.
Three Chromium journeys in `e2e/discovery.spec.ts` use isolated PostGIS,
production migrations/HTTP and authored Source records. They prove desktop
marker/card focus, pan without query mutation, explicit map-center search,
coincident marker offsets, 50-result pagination, 390 px list layout, focus
trapping/restoration, offline map/list/detail behavior, reasoned duplicate
review, and HTTP validation/origin boundaries. Native Chromium CSS zoom at 200%
and a separate 640 px reflow case provide automated enlarged-layout proof.

On 2026-10-16 the owner explicitly confirmed: “All applicable owner checks passed,
including 200% browser zoom.” The confirmation covers the live Verified catalog,
searches/filters, list/map selection, pagination, keyboard/narrow layout and the
actual browser zoom setting. This satisfies the final criterion together with the
automated responsive/integration proof. The [owner acceptance steps](../../../docs/real-search-journey.md)
remain the manual regression checklist.

## Historical verification and live-data recovery

Owner live synchronization on 2026-10-06 reported `date-filter-count` with
479,518 unfiltered results and 479,517 date-filtered results, before any records
were prepared. The collector now permits at most three fresh query pairs before
each traversal, accepts only exactly matching counts, and retains the matched
samples for the existing identity/content proofs. Persistent gaps still fail
without publication. Verification: 52 collector tests and 11 production
synchronization tests against isolated PostGIS pass, plus typecheck and server
build. Live recovery and owner real-data acceptance remain unconfirmed.

The next owner report identified `page-length` with 150 advertised rows and 149
returned rows. Each search now permits at most three identical-query attempts
for a short response, discarding incomplete samples before pagination or
staging. Persistent shortages still roll back and retain the checkpoint.
Verification: 59 collector tests and 13 production synchronization tests against
isolated PostGIS pass, including recovery from 149/150 responses and rollback
after 150 staged records; typecheck passes. This does not confirm a live run.

The owner subsequently authorized recording observed listings despite a missing
or extra record. One-record count discrepancies now produce a committed partial
import instead of discarding validated observations. Larger gaps and conflicting
content still fail. Partial writes are atomic and revision-fenced, preserve
missing listings and checkpoint/freshness, and skip deletion checks. Initial
partial imports remain stale; the Source page explains saved partial evidence.
The existing complete-run and other Source persistence policies remain intact.
Live recovery and owner real-data acceptance remain unconfirmed.

Partial-import verification: 230 tests across seven files pass, covering
collector/index count and content guards, opt-in core persistence and revision
fencing, production synchronization, operations/status UI, and the existing
3,201-record HTTP/catalog/replay/rollback journey. Typecheck and production build
pass. Independent review verified that larger omissions and shared-record
content changes cannot hide behind the one-record exception.

The owner reported another live failure on 2026-10-15 after 30,324 validated
observations: partition count 29,346 expected versus 29,343 observed. The
one-record partition limit incorrectly rejected accumulated gaps. Aggregate
partition count mismatches now mark coverage partial without discarding valid
observations; present sample hashes, row validation, and resource limits remain
enforced. Missing listings, checkpoints, and Source freshness remain unchanged.
Live recovery and owner acceptance are still unconfirmed.

Aggregate-gap verification: 76 collector/index tests and 14 production
synchronization tests pass, plus typecheck and server build. The production
regression commits 448 observations after three short pages, preserves the three
missing listings and prior checkpoint/freshness, and replays without retrieval.

Live-data prerequisite follow-up (2026-10-15): an aggregate-only inspection of
the owner-authorized live run found 482,727 valid observations with approved
official original URLs but no accepted application destinations. The adapter
now uses a Source-supplied exact official origin gateway when contact fields
omit an approved link, retaining existing URL and active-check boundaries.
140 mapping/adapter/collector/production tests, typecheck and server build pass;
one actual supplied gateway passed the existing pinned active check. The live
container is left running to preserve its ongoing canonical transaction. This
does not replace owner confirmation of real-data journeys or native browser zoom.

The owner approved searchable validated partial observations on 2026-10-15.
Per-listing observation freshness now governs FT availability without advancing
full-reconciliation evidence. The complete owner gate passes 928 tests, three
Chromium journeys, typecheck/build and isolated runtime/privacy proofs. The
Source warning explicitly discloses incomplete coverage. Owner confirmation of
the real-data and actual browser-zoom journey is still required; the policy
choice and automated tests do not satisfy that confirmation.

Live verification on 2026-10-16: deployed the checked origin-link mapper and
owner-approved partial-availability policy to the existing Compose runtime.
The obsolete uncommitted attempt was cancelled; the database then contained zero
canonical listings. A bounded production import fetched 150 real observations,
committed 147 Available listings with successful pinned application-link checks,
and suppressed three for outside/unresolved territory. Source health is degraded;
the complete timestamp and checkpoint remain null, with no withdrawals.
Scheduled synchronization was restored and its enabled flag verified.

Live Chromium checks loaded 50 cards, paginated to 100, opened Source details and
verified the checked official application link, with a 390 px document width at
a 390 px viewport. A real long Source title exposed 39 px of internal overflow;
the detail sheet now wraps unbroken Source text. The same live title measures
354 px for both client and scroll width after deployment. Production client
build and all three existing Chromium journeys pass. The map was unavailable;
its missing worker was subsequently diagnosed and fixed as recorded below.
Markers, list, detail and the explicit fallback remained usable. No Possible Duplicate decision was invented for this sample. The owner
confirmation criterion remains unchecked, including actual browser zoom.

Owner follow-up (2026-10-16): the flat map was caused by a missing production
MapLibre worker (`/assets/maplibre-gl-worker.mjs` returned 404), rather than
unavailable IGN tiles. The client entry now sets the URL of Vite's bundled,
self-contained worker, following MapLibre's Vite setup. The desktop browser
journey evaluates the actual worker context, so a missing asset fails the test.
All three Chromium journeys pass. A live unmocked Chromium session loads one
worker and four IGN vector tiles, reports zero failed requests, and visibly
renders roads, labels and coastlines. This fixes both map pages through their
shared client entry; native browser-zoom owner acceptance remains outstanding.


## Closure audit (2026-10-16)

All seven acceptance criteria are satisfied. The current worktree passes the full
`pnpm test:owner-journey`: typecheck, production build, 985 tests across 54 files,
all three Chromium journeys, disposable Compose startup/restart/private-network
proof and credential exclusion across browser assets, HTTP, database, logs and
decoded backups. Chromium used temporary user-local shared libraries; the
proof did not install system packages or use the live database/credentials.

The only new test edit aligns the manual collection regression with the network
recovery fix: three later-page attempts (initial plus two retries), one authentication
request, a sanitized terminal failure and no first-page replay, within five HTTP
calls total. All 17 CLI collection tests pass independently as well.

Live run `2828d4ab-1e7e-4d4d-98ed-bcbdea006ad1` committed 38,857 accepted observations
at 2026-10-16T16:56:23.235Z, with no quarantines, withdrawals or whole-run retries.
Coverage remained incomplete; no complete-reconciliation checkpoint or clock
advanced. The catalog contained 37,926 Available and 1,081 Suppressed listings,
including the earlier bounded import. Owner acceptance therefore used actual
synchronized listings rather than injected fixtures.

A separate read-only live Chromium check confirms 100 distinct opportunity IDs
across two pages, no initial unconstrained query, bidirectional card/marker focus,
Source/geography details, a checked official application link with `noopener`,
pan without search mutation, 390 px document width without horizontal overflow,
and filter focus trapping/restoration. One real map worker loaded. IGN returned
`net::ERR_NETWORK_CHANGED` in that browser; the explicit warning appeared while
list, map selection and details stayed usable. No real duplicate decision was
invented. The authored browser suite separately proves explicit area search,
clusters/coincident markers, reasoned review, tile outage, keyboard use and zoom
reflow. Actual 200% browser zoom is covered by the owner's explicit confirmation.

Local proof logs: `.scratch/france-job-map/29-31-current-owner-final.log` and
`.scratch/france-job-map/29-31-live-discovery-final.log`. Screenshots and the live
probe are retained under `test-results/live-2026-10-16/`; these operational
artifacts are excluded from version control. Full-discovery load/performance and
broader Source/trust/operations work remain governed by their own open tickets.
