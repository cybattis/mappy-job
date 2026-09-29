# 29: France geography reference and location resolution

**What to build:** Replace synthetic map coordinates in real-data journeys with evidence-preserving France geography, local references, and safe geocoding. The synthetic demo remains separate.

**Blocked by:** 24/Fixture Source through trustworthy catalog. Issue 30 consumes the resulting location claims.

**Status:** ready-for-agent (post-MVP)

- [ ] Version and load INSEE COG, La Poste postal mappings, and IGN ADMIN EXPRESS COG for metropolitan France, Guadeloupe, Martinique, French Guiana, Reunion, and Mayotte; document refresh/rebuild and test representative overseas locations.
- [ ] Resolve commune/postal pairs to INSEE identity and official representative point; preserve ambiguous postal, department, region, and unknown evidence rather than fabricating a precise coordinate. Do not infer workplace from employer headquarters.
- [ ] Queue/cache permitted IGN Geoplateforme/BAN geocoding for source address evidence, with retry, bounded calls, failure visibility, and reproducible Location Precision. Keep raw Source payloads out of persistent cache.
- [ ] Store distinct Location Claims, original evidence, precision, and transformation version; recompute after reference-data updates without changing Source facts.
- [ ] Use PostGIS geography with `ST_DWithin` for 1, 2, 5, 10, 25, 50, and 100 km radii (default 10 km). Exclude imprecise claims from radius hits and make fully remote/hybrid behavior explicit for issue 30.
- [ ] Database tests prove coordinate order, antimeridian-safe/geodesic distances where relevant, ambiguous postal handling, precision labels, and overseas coverage; owner journey inspects an approximate commune and a precise Source point.

**Scope:** [spec: Geography](../spec.md#geography), [Canonical Data Contract](../spec.md#canonical-data-contract). Decision tickets 03, 07, 18.
