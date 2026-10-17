# 35: Provenance, detail, and private local corrections

**What to build:** Explain what each real result means and let the private owner hide/correct locally without changing upstream Source facts or adding public reporting.

**Blocked by:** 24/Fixture Source through trustworthy catalog, 33/Opportunity grouping and duplicate review, 34/Listing availability and application-link safety.

**Status:** in-progress (post-MVP)

- [ ] Cards expose Source, optional Upstream Publisher, publication age, last-checked age, Location Precision, grouped count, and ranking reason. Detail exposes each Source listing, original/application links, dates, lifecycle, location evidence, normalized field provenance/version, attribution, branding, and license.
- [ ] Keep original approved Source values and normalization metadata with known/missing_from_source/explicitly_unspecified/parse_failed/not_applicable states; retain UTC plus original time/timezone evidence. Never infer Employer identity from matching name. Conflicts display `Sources differ` with per-Source values.
- [ ] Outbound action says `Apply on <domain>` and warns that Source may require sign-in; URL shape, lifecycle, and destination checks from issue 34 remain enforced. Use `Provided by`, `Last checked`, `Source reports available`; never claim official, accurate, or verified without evidence.
- [ ] `Hide listing` and `Correct locally` create private owner Overrides and small Change Log entries with origin, reason, affected scope, and reversal path. Source sync does not silently overwrite owner choices; keep per-listing hide distinct from opportunity-wide suppression and manual duplicate override (issue 33).
- [ ] Add one local `About the data` view covering Sources, licenses, ranking, transformations, Location Precision, retention, and limitations. No external reports, moderation cases, or public profile.
- [ ] UI/database tests prove honest missing values, conflicts, privacy-safe audit, override persistence/reversal, sync precedence, attribution, and safe links; owner inspects and corrects a representative real listing.

**Scope:** [spec: Trust and Local Corrections](../spec.md#trust-and-local-corrections), [Canonical Data Contract](../spec.md#canonical-data-contract); decision tickets 12, 18, 04.


## Implementation audit (2026-10-17)

Work uses the existing ingestion, catalog, grouping, search, HTTP origin guard and
backup/migration boundaries. The earlier owner overrides remain authoritative:
France Travail observation freshness is 24 hours per validated listing; terms
versions are informational. No checklist item is checked without matching proof.
