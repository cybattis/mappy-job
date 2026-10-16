# 30: Real catalog search, filters, and geographic results

**What to build:** Search real Available Employment Opportunities rather than synthetic samples with a rebuildable, versioned projection. Keep search read-only; no validity checks at query time.

**Blocked by:** 24/Fixture Source through trustworthy catalog, 29/France geography reference and location resolution. Live Source population can follow 25 and 28 independently.

**Status:** resolved

- [x] Search title, description, employer name, ROME labels/appellations using case/accent-insensitive, punctuation-normalized French stemming. Require each meaningful term somewhere; exact phrase boosts belong to issue 32. Typo correction offers suggestions only; no Boolean/quote/exclusion syntax.
- [x] Implement ROME descendants, contract groups, Work-Location Mode, publication age (24 hours, 3/7/14/30 days, Any), and delivery Source filters; AND across facets, OR within facet, AND between text and category. Missing values survive inactive facets; explicit Unspecified covers missing/unclassified.
- [x] Require a query, category, location, or filter before France-wide search. Support INSEE commune/postal Search Anchor or explicit `Search this area` map-center coordinate and radii from issue 29; panning alone never changes search.
- [x] Return precise radius matches, fully remote section, and separate broad-location section with honest precision labels. Hybrid uses stated workplace; unspecified does not imply on-site. Count one Employment Opportunity once and require a single Available member satisfy every active condition (issue 33).
- [x] Return stable pages of 50 plus next-page cursor, with no silent omissions or duplicates when switching sections; implement projection rebuild/versioning and safe reprocessing when geography/normalization changes.
- [x] Database tests cover French accents/stems, facet logic, missing fields, remote/broad handling, ROME descendants, cross-member false positives, geodesic boundary, search constraints, and rebuild equivalence; owner runs representative searches.

**Scope:** [spec: Search and Filters](../spec.md#search-and-filters), [Geography](../spec.md#geography), [Canonical Data Contract](../spec.md#canonical-data-contract). Decision tickets 02, 06, 07, 18.

## Verification

Migration 007 provides the versioned rebuildable PostgreSQL search projection
and the pinned official ROME hierarchy/appellations. Search applies stored
availability and destination evidence without making network requests. One
qualifying Available member supplies all conditions and displayed fields; the
selected primary determines the opportunity's single section and marker.

All 13 `src/modules/search/search.integration.test.ts` tests pass against isolated
PostGIS. They cover French text, official descendants, facet and missing-value
semantics, constraints, cross-member false positives, local/remote/broad results,
geodesic boundaries, stable 50-result section cursors, mutation invalidation,
rebuild equivalence, ranking and primary selection. The production HTTP/browser
journeys in `e2e/discovery.spec.ts` exercise explicit searches, draft filters,
pagination and pan-before-search. The rendered Source lifecycle journey also
uses this search path after database restart.

See [query behavior and owner checks](../../../docs/real-search-journey.md).
Proof uses authored or sanitized Source records; live population acceptance is
separately retained in ticket 31 and the remaining discovery backlog.


## Current-state acceptance audit (2026-10-16)

All six criteria remain verified. All 13 search database tests cover French
normalization/stemming, official ROME ancestry, AND/OR/missing-value facets,
constrained search and valid anchors, single-member qualification, remote/broad
sections, geodesic boundaries, stable 50-item section cursors and deterministic
rebuilds. The three Chromium journeys verify their production HTTP/UI consumers.
A read-only live catalog check paginated 100 distinct real opportunities; the
owner explicitly confirmed applicable searches, filters, map/list interaction,
keyboard/narrow layout and actual browser zoom in ticket 31.

The complete current-worktree `pnpm test:owner-journey` passes: typecheck,
production build, 985 tests across 54 files, three Chromium journeys, isolated
Compose startup/restart/private networking and credential-exclusion proof.
Verification does not claim a live complete nationwide Source reconciliation.
