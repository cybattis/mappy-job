# Define Employment Opportunity Deduplication

Type: grilling
Status: resolved
Blocked by: 05

## Question

Which evidence establishes that Job Listings from different Sources represent one Employment Opportunity, how should uncertain matches behave, and which Source links and fields survive grouping?

## Comments

## Answer

Auto-group Job Listings only from stable shared upstream identity: same Upstream Publisher plus upstream listing ID, including France Travail identity carried through La bonne alternance. A normalized canonical application URL qualifies only when job-specific; URLs reused across conflicting titles, locations, or contracts are generic and require supporting employer, title, and location agreement.

Employer name, title, location, contract, description, and publication proximity alone never trigger automatic grouping. They may flag a Possible Duplicate for review. Uncertain listings stay separate so distinct openings are not hidden.

Retain every Job Listing intact. Never silently blend or overwrite Source claims. Employment Opportunity has stable internal identity, membership history, current grouping evidence, and one display projection. Membership and primary listing may change without changing Opportunity identity.

Choose primary listing from qualifying Available members: prefer direct Upstream Publisher application destination, then most recently Source-updated complete listing, then stable deterministic tie-breaker. Preserve every alternative Source and application link and expose conflicting claims.

Employment Opportunity remains visible while at least one member is Available. Public choices include only Available members; hidden-member provenance remains internal. Link failure and Source-specific takedown affect one Job Listing. Verified scam, discriminatory content, false employer, or opportunity-wide legal/safety concern suppresses entire Employment Opportunity. Ambiguous report suppresses affected listing pending review.

At least one Available member must satisfy complete free-text query and all selected filters by itself. Never combine text from one member with facet values from another. Best qualifying member becomes display primary for that search.

Search totals and map markers count Employment Opportunities, not Job Listings. Grouped result states underlying listing and Source count and produces one primary marker.

Audited manual merge/split overrides record reason and survive Source synchronization. Reevaluate override only when reviewer clears it or stable identity evidence materially changes.
