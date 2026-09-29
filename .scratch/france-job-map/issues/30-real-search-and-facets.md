# 30: Real catalog search, filters, and geographic results

**What to build:** Search real Available Employment Opportunities rather than synthetic samples with a rebuildable, versioned projection. Keep search read-only; no validity checks at query time.

**Blocked by:** 24/Fixture Source through trustworthy catalog, 29/France geography reference and location resolution. Live Source population can follow 25 and 28 independently.

**Status:** ready-for-agent (post-MVP)

- [ ] Search title, description, employer name, ROME labels/appellations using case/accent-insensitive, punctuation-normalized French stemming. Require each meaningful term somewhere; exact phrase boosts belong to issue 32. Typo correction offers suggestions only; no Boolean/quote/exclusion syntax.
- [ ] Implement ROME descendants, contract groups, Work-Location Mode, publication age (24 hours, 3/7/14/30 days, Any), and delivery Source filters; AND across facets, OR within facet, AND between text and category. Missing values survive inactive facets; explicit Unspecified covers missing/unclassified.
- [ ] Require a query, category, location, or filter before France-wide search. Support INSEE commune/postal Search Anchor or explicit `Search this area` map-center coordinate and radii from issue 29; panning alone never changes search.
- [ ] Return precise radius matches, fully remote section, and separate broad-location section with honest precision labels. Hybrid uses stated workplace; unspecified does not imply on-site. Count one Employment Opportunity once and require a single Available member satisfy every active condition (issue 33).
- [ ] Return stable pages of 50 plus next-page cursor, with no silent omissions or duplicates when switching sections; implement projection rebuild/versioning and safe reprocessing when geography/normalization changes.
- [ ] Database tests cover French accents/stems, facet logic, missing fields, remote/broad handling, ROME descendants, cross-member false positives, geodesic boundary, search constraints, and rebuild equivalence; owner runs representative searches.

**Scope:** [spec: Search and Filters](../spec.md#search-and-filters), [Geography](../spec.md#geography), [Canonical Data Contract](../spec.md#canonical-data-contract). Decision tickets 02, 06, 07, 18.
