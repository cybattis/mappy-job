# 35: Provenance, detail, and private local corrections

**What to build:** Explain what each real result means and let the private owner hide/correct locally without changing upstream Source facts or adding public reporting.

**Blocked by:** 24/Fixture Source through trustworthy catalog, 33/Opportunity grouping and duplicate review, 34/Listing availability and application-link safety.

**Status:** resolved

- [x] Cards expose Source, optional Upstream Publisher, publication age, last-checked age, Location Precision, grouped count, and ranking reason. Detail exposes each Source listing, original/application links, dates, lifecycle, location evidence, normalized field provenance/version, attribution, branding, and license.
- [x] Keep original approved Source values and normalization metadata with known/missing_from_source/explicitly_unspecified/parse_failed/not_applicable states; retain UTC plus original time/timezone evidence. Never infer Employer identity from matching name. Conflicts display `Sources differ` with per-Source values.
- [x] Outbound action says `Apply on <domain>` and warns that Source may require sign-in; URL shape, lifecycle, and destination checks from issue 34 remain enforced. Use `Provided by`, `Last checked`, `Source reports available`; never claim official, accurate, or verified without evidence.
- [x] `Hide listing` and `Correct locally` create private owner Overrides and small Change Log entries with origin, reason, affected scope, and reversal path. Source sync does not silently overwrite owner choices; keep per-listing hide distinct from opportunity-wide suppression and manual duplicate override (issue 33).
- [x] Add one local `About the data` view covering Sources, licenses, ranking, transformations, Location Precision, retention, and limitations. No external reports, moderation cases, or public profile.
- [x] UI/database tests prove honest missing values, conflicts, privacy-safe audit, override persistence/reversal, sync precedence, attribution, and safe links; owner inspects and corrects a representative real listing.

**Scope:** [spec: Trust and Local Corrections](../spec.md#trust-and-local-corrections), [Canonical Data Contract](../spec.md#canonical-data-contract); decision tickets 12, 18, 04.


## Implementation audit (2026-10-17)

Work uses the existing ingestion, catalog, grouping, search, HTTP origin guard and
backup/migration boundaries. The earlier owner overrides remain authoritative:
France Travail observation freshness is 24 hours per validated listing; terms
versions are informational. No checklist item is checked without matching proof.

## Implementation and proof (2026-10-17)

Cards identify Source and supplied publisher, show publication/check ages,
precision, membership counts and ranking reasons, and identify private owner
corrections explicitly. The page is now called Job catalog; availability wording
is factual. Detail keeps approved Source originals separate from local values and
shows original date/timezone evidence, UTC values, normalization disclosures,
Source identity, branding and curated license links. Conflicts say Sources differ.
Both application and original-listing links pass through a current guarded local
redirect. The Source sign-in limitation remains visible.

Migration 009 retains private Source identities independently of listing UUIDs.
Hide listing and Correct locally require a reason and use the existing local
origin guard and grouping transaction boundary. Corrections are deliberately
limited to display title, employer name and description; they cannot edit Source
dates, destinations, identity, geography or availability. Search projection and
private card values follow active corrections; Source facts, hashes, observation
clocks and detail originals remain unchanged. Replacement and reversal create
small fixed-action audit records linked to the private Override. Owner text stays
in the private Override rather than being copied to operational logs or audit
actions. Per-listing hiding remains distinct from opportunity hiding and manual
duplicate decisions. Reversal is available from Local changes, including after
withdrawal/purge; linked opportunity hides reverse together.

The local About the data page explains Sources, licenses, ranking, transformations,
precision, retention and limitations. Source marks are retained local assets with
their provenance recorded in `src/client/assets/README.md`.

The complete gate passes 1,029 tests across 59 files and four Chromium journeys.
The new real-HTTP browser journey checks correction, search, unchanged Source
originals, per-listing hide, guarded-link denial, reversal and System controls at
390 px and enlarged layout. Database proofs cover sync persistence, Source-ID
reattachment after ninety-day purge, grouping decisions, opportunity hide reversal,
minimal audit, search rebuild, approval and origin boundaries. A read-only live
probe verifies the new controls against actual synchronized FT listings without
creating an owner choice.

The last acceptance criterion remains unchecked until the owner inspects and
corrects/reverses a representative real listing in the deployed app. The earlier
Ticket 31 confirmation covers its original search/map journey only.

Owner response on 2026-10-17: “Not checked yet.” The real correction/reversal
acceptance criterion remains unchecked; the ticket remains open.

Subsequent owner acceptance on 2026-10-17: “34-35 issue validated.” This confirms
the requested real-listing inspection and private correction/reversal journey.
Together with the recorded UI/database and complete-gate proof above, all
acceptance criteria are now satisfied. Resolved.
