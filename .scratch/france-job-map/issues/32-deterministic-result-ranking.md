# 32: Deterministic result ranking

**What to build:** Rank real Employment Opportunities predictably, independently of Source promotion, optional field completeness, or user profiling.

**Blocked by:** 30/Real catalog search, filters, and geographic results; 33/Opportunity grouping for group recency.

**Status:** ready-for-agent (post-MVP)

- [ ] Apply lexical tiers: exact title/ROME phrase; all terms in title/ROME labels; terms split across title/employer/description. Every ranked result must still satisfy full query and filters.
- [ ] `Best match`: relevance, distance, recency, stable Employment Opportunity ID. `Newest`: recency, relevance, distance, stable ID. `Nearest`: distance, relevance, recency, stable ID and only with Search Anchor.
- [ ] Without free text, anchor defaults to nearest then newest; France-wide defaults to newest. Group recency is earliest known publication among current members; reappearance/syndication must not reset it.
- [ ] Apply disclosed small commune-approximation penalty only after relevance; rank remote and broad-location sections independently by relevance then recency. Surface concise factual ranking reasons.
- [ ] Keep Source identity, optional-field completeness, paid placement, embeddings, learned models, behavioral signals, and personalization out of scoring.
- [ ] Tests prove deterministic tie-breaking and pagination, phrase tiers, recency stability across sync/grouping, sort availability, approximate/remote ordering, and ranking explanation agreement.

**Scope:** [spec: Ranking](../spec.md#ranking); decision ticket 11.
