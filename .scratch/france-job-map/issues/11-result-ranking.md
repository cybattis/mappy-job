# Define Result Ranking

Type: grilling
Status: resolved
Blocked by: 06, 07, 09

## Question

How should relevance, distance, recency, location uncertainty, duplication confidence, missing fields, and Job Seeker-selected sorting determine result order without favoring a Source unfairly?

## Comments

## Answer

MVP uses deterministic explainable lexical ranking, not embeddings, learned ranking, behavioral signals, or opaque AI scoring. Relevance tiers are: exact title or ROME phrase; all terms in title or ROME labels; then terms split across title, employer, and description.

With free text, default `Best match` orders by relevance tier, distance, then recency. Without free text, Search Anchor searches order nearest then newest; France-wide searches order newest first. Stable Employment Opportunity ID is final deterministic tie-breaker.

Offer `Best match`, `Newest`, and `Nearest`. Show `Nearest` only with Search Anchor. Tie rules are: `Best match` uses relevance, distance, recency; `Newest` uses recency, relevance, distance; `Nearest` uses distance, relevance, recency.

A Search Anchor may be a selected commune/postal pair or explicit map-center coordinate created by `Search this area`; map-center search retains selected radius and displays `Map center` rather than invented commune identity.

Employment Opportunity recency uses earliest known publication date across current grouped members. New syndication, duplicate Source appearance, withdrawal, or later reappearance does not reset age.

Source never affects rank. Missing optional fields remain neutral. Completeness may choose grouped display primary but never improves Opportunity rank. Approximate commune location receives small disclosed penalty after relevance. Never fabricate distance for broader locations. Fully Remote and broad-location sections rank independently by relevance then recency.

Ranking operates on one Available Job Listing that satisfies complete query and filter set. Search result displays concise ranking reasons such as exact title match, distance, publication age, or approximate location. No hidden personalization, Source boost, paid placement, or behavioral ranking is permitted.
