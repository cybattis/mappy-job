# 33: Opportunity grouping and duplicate review

**What to build:** Group only listings supported by strong shared job identity and give the private owner reasoned control over uncertain matches.

**Blocked by:** 24/Fixture Source through trustworthy catalog. Test cross-Source grouping after 25 and 28; issue 30 consumes group membership.

**Status:** ready-for-agent (post-MVP)

- [ ] Automatically group on stable shared upstream identity or safeguarded job-specific canonical URL plus employer/title/location agreement; shared generic links never prove identity. Similarity alone yields Possible Duplicate, not a merge.
- [ ] Preserve each Job Listing intact. Employment Opportunity records stable ID, memberships/history, grouping evidence, primary member, earliest publication, and opportunity-wide suppression; do not silently mix Source fields.
- [ ] Select primary from qualifying Available members: direct Upstream Publisher application first, then newest Source-updated complete listing, then stable tie-breaker. Exclude groups without an Available member. Require one member to satisfy all search/filter conditions; count/result marker once per opportunity.
- [ ] Surface member/Source count and per-Source differences. Owner can Merge or Keep separate Possible Duplicate with required short reason; override survives sync, reprocessing, and reappearance. Local hide and suppression take precedence as defined in issue 35.
- [ ] Deterministic fixture/database tests cover conflicting fields, generic URLs, distinct jobs at same employer/location, publisher IDs, sync churn, stable group IDs, primary fallback, owner overrides, and no cross-member filter leaks.

**Scope:** [spec: Grouping and Deduplication](../spec.md#grouping-and-deduplication), [Canonical Data Contract](../spec.md#canonical-data-contract); decision tickets 09, 18.
