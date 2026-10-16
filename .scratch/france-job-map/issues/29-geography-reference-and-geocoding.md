# 29: France geography reference and location resolution

**What to build:** Replace synthetic map coordinates in real-data journeys with evidence-preserving France geography, local references, and safe geocoding. The synthetic demo remains separate.

**Blocked by:** 24/Fixture Source through trustworthy catalog. Issue 30 consumes the resulting location claims.

**Status:** resolved

- [x] Version and load INSEE COG, La Poste postal mappings, and IGN ADMIN EXPRESS COG for metropolitan France, Guadeloupe, Martinique, French Guiana, Reunion, and Mayotte; document refresh/rebuild and test representative overseas locations.
- [x] Resolve commune/postal pairs to INSEE identity and official representative point; preserve ambiguous postal, department, region, and unknown evidence rather than fabricating a precise coordinate. Do not infer workplace from employer headquarters.
- [x] Queue/cache permitted IGN Geoplateforme/BAN geocoding for source address evidence, with retry, bounded calls, failure visibility, and reproducible Location Precision. Keep raw Source payloads out of persistent cache.
- [x] Store distinct Location Claims, original evidence, precision, and transformation version; recompute after reference-data updates without changing Source facts.
- [x] Use PostGIS geography with `ST_DWithin` for 1, 2, 5, 10, 25, 50, and 100 km radii (default 10 km). Exclude department, region, ambiguous postal and unresolved claims from radius hits; allow labelled approximate commune matches under decision 07. Make fully remote/hybrid behavior explicit for issue 30.
- [x] Database tests prove coordinate order, antimeridian-safe/geodesic distances where relevant, ambiguous postal handling, precision labels, and overseas coverage; owner journey inspects an approximate commune and a precise Source point.

**Scope:** [spec: Geography](../spec.md#geography), [Canonical Data Contract](../spec.md#canonical-data-contract). Decision tickets 03, 07, 18.

## Verification

The pinned nationwide reference contains 34,920 commune/municipal-arrondissement
identities, 35,359 postal pairs and all 129 communes in the five overseas
departments. Its manifest records official input editions, download hashes and
representative-point exceptions. Migration 006 loads the reference; the refresh
builder verifies the postal data edition before and after downloading it.

`src/modules/geography/reference.test.ts` proves official reference integrity,
coordinate order, overseas coverage, ambiguous and parent/arrondissement postal
resolution, preserved Source points, bounded/private geocoding retry and stale
completion rejection, atomic rebuilding and antimeridian geodesic distances.
Search database tests exercise all supported radii and geographic boundaries.
`e2e/discovery.spec.ts` inspects both approximate commune and precise Source
point details against isolated PostGIS and production HTTP. These are authored
Source journeys, not a claim of live Source population.

See [refresh, rollback and owner journey](../../../docs/real-search-journey.md).
The full owner verification command and focused geography tests pass. Private
application data and credentials were not used.


## Current-state acceptance audit (2026-10-16)

All six criteria remain verified. The ten geography database tests cover pinned
bundle/overseas integrity, coordinate order and postal ambiguity, honest Source
precision, permitted/private geocoding with bounded retry/cache and stale-work
rejection, atomic reference rebuilding, and every supported geodesic radius.
The 13 search database tests and three Chromium journeys cover consumer radius
semantics and approximate commune/precise Source-point detail. The owner has now
confirmed all applicable real-data checks, including actual 200% browser zoom,
as recorded in ticket 31.

The complete current-worktree `pnpm test:owner-journey` passes: typecheck,
production build, 985 tests across 54 files, three Chromium journeys, isolated
Compose startup/restart/private networking and credential-exclusion proof.
Verification does not claim a live complete nationwide Source reconciliation.
