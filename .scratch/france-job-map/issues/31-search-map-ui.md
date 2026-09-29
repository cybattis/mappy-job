# 31: Real search and map interaction

**What to build:** Connect the private Atlas split UI to real search results without confusing the synthetic sample map for live openings. Preserve the existing sample-data label and credential-free demo path.

**Blocked by:** 30/Real catalog search, filters, and geographic results; 32/Deterministic ranking for sort controls; 33/Grouping for grouped markers and review drawer.

**Status:** ready-for-agent (post-MVP)

- [ ] Render ranked real-result cards beside sticky synchronized map on desktop; default to list on narrow viewport with sticky `List | Map` switch. Marker selection scrolls/highlights card; card selection focuses marker.
- [ ] Show `Search this area` after pan/zoom; activation creates explicit map-center Search Anchor and keeps radius. Changing viewport alone never mutates query/results.
- [ ] Show active-filter chips and Apply/Clear all controls in desktop side sheet or narrow bottom sheet; ensure keyboard/focus, 200% zoom, and reduced motion remain usable.
- [ ] Cluster markers at viewport/zoom; fan out coincident points without invented coordinates. Load 50 results then `Load 50 more`, not endless scrolling.
- [ ] Fully remote section begins open when allowed; broad-location section begins collapsed with count and explanation. Preserve search/list/detail when tiles fail and show clear map warning. Keep IGN PLAN.IGN attribution and caching visible, with manual OSM Standard fallback only; no silent provider switch.
- [ ] Provide separate Possible Duplicate utility drawer with evidence and reasoned Merge/Keep separate once issue 33 supplies review actions; do not auto-merge based on visual proximity.
- [ ] Responsive UI and integration tests cover marker/list sync, filters, pan-before-search, pagination, clusters, coincident markers, review flow, offline tiles, keyboard use, and 390 px view. Owner confirms real-data journeys.

**Scope:** [spec: Search and Map Interaction](../spec.md#search-and-map-interaction). Visual reference: [Atlas prototype](../prototypes/search-map-prototype.html); decision ticket 10.
