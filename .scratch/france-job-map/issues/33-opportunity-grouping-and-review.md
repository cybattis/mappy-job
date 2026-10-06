# 33: Opportunity grouping and duplicate review

**What to build:** Group only listings supported by strong shared job identity and give the private owner reasoned control over uncertain matches.

**Blocked by:** 24/Fixture Source through trustworthy catalog. Test cross-Source grouping after 25 and 28; issue 30 consumes group membership.

**Status:** resolved

- [x] Automatically group on stable shared upstream identity or safeguarded job-specific canonical URL plus employer/title/location agreement; shared generic links never prove identity. Similarity alone yields Possible Duplicate, not a merge.
- [x] Preserve each Job Listing intact. Employment Opportunity records stable ID, memberships/history, grouping evidence, primary member, earliest publication, and opportunity-wide suppression; do not silently mix Source fields.
- [x] Select primary from qualifying Available members: direct Upstream Publisher application first, then newest Source-updated complete listing, then stable tie-breaker. Exclude groups without an Available member. Require one member to satisfy all search/filter conditions; count/result marker once per opportunity.
- [x] Surface member/Source count and per-Source differences. Owner can Merge or Keep separate Possible Duplicate with required short reason; override survives sync, reprocessing, and reappearance. Local hide and suppression take precedence as defined in issue 35.
- [x] Deterministic fixture/database tests cover conflicting fields, generic URLs, distinct jobs at same employer/location, publisher IDs, sync churn, stable group IDs, primary fallback, owner overrides, and no cross-member filter leaks.

**Scope:** [spec: Grouping and Deduplication](../spec.md#grouping-and-deduplication), [Canonical Data Contract](../spec.md#canonical-data-contract); decision tickets 09, 18.

## Verification

Automatic identity joins retain the identity or approved job URL and hashed
agreement evidence, without copying Source title, employer or description.
Current claim changes invalidate historical proof. Body-free withdrawn members
and surviving members connected through a retention-deleted anchor preserve
opportunity identity. Conflict guards and durable Keep separate decisions apply
to both current and retained proofs. Similarity remains review evidence only.

All 14 isolated PostGIS grouping tests pass, including actual canonical fixture
sync, matching/conflicting reappearance, two- and three-member anchor retention
deletion, Unicode publisher identity, contract conflicts and reasoned overrides.
The 13 search tests prove one fully qualifying primary across sections, direct
publisher preference, completeness fallback, no field mixing/filter leaks and
unique opportunity counting. Rendered detail and Chromium journeys exercise
member/Source differences and the separate reasoned duplicate review sheet.
A read-only review found no remaining blocker after the three-member fix.

The combined final geography/search/grouping/lifecycle gate passes 41 tests.
Cross-Source behavior uses authored fixtures and explicit carried publisher
identities; no production La bonne alternance synchronization is claimed.
See [grouping and owner checks](../../../docs/real-search-journey.md).
