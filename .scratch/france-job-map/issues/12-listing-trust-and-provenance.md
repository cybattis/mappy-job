# Define Listing Trust and Provenance

Type: grilling
Status: resolved
Blocked by: 04, 07, 08, 09

## Question

Which Source, freshness, location precision, duplicate grouping, application destination, correction, and removal information must Job Seekers see to judge each result accurately?

## Comments

## Answer

Result card shows Source badge, Upstream Publisher when present, publication age, last-checked age, Location Precision, grouped-listing count, and concise match/ranking reason.

Detail page preserves each Job Listing separately and exposes Source, Upstream Publisher, original URL, application domain, Source publication/update dates, local last check, lifecycle state, location evidence and precision, normalized fields, transformation/version disclosure, and required branding/license links. Primary view stays readable; `Sources differ` opens per-Source comparison for conflicting title, location, contract, salary, or dates.

Outbound action says `Apply on <domain>`, uses external-link indicator, and warns `Source may require sign-in`. Generic masked `Apply now` is prohibited.

Source degradation displays persistent health banner and last successful complete reconciliation. Stale listings remain hidden. Withdrawn or Suppressed detail URL returns tombstone without listing body or contacts, stating `No longer available`, safe removal category, last-known Source, and any still-Available grouped alternatives.

Provide one local `About the data` view covering Sources, licenses, ranking, transformations, Location Precision, and retention. Use factual wording such as `Provided by`, `Last checked`, and `Source reports available`; never claim `Verified`, `Accurate`, or `Official` without evidence.

Display recruiter names, direct email, phone, or private-address data only when Source contract requires or clearly authorizes it. Never use personal contacts for search, ranking, deduplication, analytics, or logs. Redact them from tombstones and withdrawn records.

Only three local change origins exist: Source synchronization, deterministic system rule, and private-owner action. Source withdrawal marks affected listing Withdrawn immediately. System checks may suppress invalid destinations or unsafe content. Private owner may hide, correct, merge, or split records with a short reason. No external report intake, identity verification, moderation cases, case IDs, or public response workflow belongs in MVP.

Every detail page provides simple local `Hide listing` and `Correct locally` actions. Opportunity-wide suppression propagates only when private owner explicitly chooses group scope.

Show required Source logo/text on detail, Source/update summary on card, and exact license/terms link on detail and Data Sources page. Preserve Upstream Publisher separately and never imply delivery Source authored partner content.
