# 32: Deterministic result ranking

**What to build:** Rank real Employment Opportunities predictably, independently of Source promotion, optional field completeness, or user profiling.

**Blocked by:** 30/Real catalog search, filters, and geographic results; 33/Opportunity grouping for group recency.

**Status:** resolved

- [x] Apply lexical tiers: exact title/ROME phrase; all terms in title/ROME labels; terms split across title/employer/description. Every ranked result must still satisfy full query and filters.
- [x] `Best match`: relevance, distance, recency, stable Employment Opportunity ID. `Newest`: recency, relevance, distance, stable ID. `Nearest`: distance, relevance, recency, stable ID and only with Search Anchor.
- [x] Without free text, anchor defaults to nearest then newest; France-wide defaults to newest. Group recency is earliest known publication among current members; reappearance/syndication must not reset it.
- [x] Apply disclosed small commune-approximation penalty only after relevance; rank remote and broad-location sections independently by relevance then recency. Surface concise factual ranking reasons.
- [x] Keep Source identity, optional-field completeness, paid placement, embeddings, learned models, behavioral signals, and personalization out of scoring.
- [x] Tests prove deterministic tie-breaking and pagination, phrase tiers, recency stability across sync/grouping, sort availability, approximate/remote ordering, and ranking explanation agreement.

**Scope:** [spec: Ranking](../spec.md#ranking); decision ticket 11.

## Verification

The search database suite proves lexical tiers, the three deterministic sort
orders/defaults, stable pagination, honest approximate/remote/broad ordering,
fully qualifying primary selection and ranking explanations. Completeness and
direct publisher preference select a display member only; they do not add an
opportunity score. Canonical ingestion, withdrawal and grouping retain historic
earliest-publication evidence so sync churn cannot make an older opportunity new.

All 13 search integration tests pass. The final combined geography, search,
grouping and listing-lifecycle proof passes 41 tests across four files, including
withdrawal, reappearance and retention deletion. Browser journeys exercise the
production result ordering and pagination controls. See the
[ranking disclosures](../../../docs/real-search-journey.md).
