# Define Canonical Data Contract

Type: grilling
Status: resolved
Blocked by: 12, 17

## Question

Which versioned entities, identifiers, fields, evidence, provenance, lifecycle, normalization, grouping, search, location, trust, and audit relationships form the canonical contract between Source ingestion and product behavior without collapsing Source-specific truth?

## Comments

## Answer

Use minimal three-layer model: approved Source evidence on Job Listing, normalized fields on same Job Listing with compact metadata, and grouping through Employment Opportunity. Search/map representation is rebuildable projection, never authority.

Core records are Source, Ingestion Run, Job Listing, Employment Opportunity, Opportunity Membership, local Override, and small Change Log. Location reference tables support geography. Multiple Application Destination and Location Claim records exist only because one listing may have several. Do not build generic evidence, case, moderation, or actor frameworks.

Use internal stable IDs for core records. Preserve Source listing identity separately. Never derive identity from title, mutable URL, label, or coordinates. Employment Opportunity owns membership, grouping evidence, earliest publication, primary-member selection, and opportunity-wide suppression; it never owns silently blended listing content.

Job Listing stores Source and Upstream Publisher; Source IDs and URLs; approved original title, description, employer, salary and location values; publication/update/expiry/observation times; lifecycle; contract, Work-Location Mode, ROME and location normalization; application destinations; attribution/license metadata; and compact normalization metadata keyed by field.

Normalization metadata records original value, mapping/transformation version, status or confidence, and parse error where relevant. Derived values can be recomputed without overwriting Source evidence. Search projection swaps only after complete rebuild and carries contract version and checkpoint.

Missing values distinguish `missing_from_source`, `explicitly_unspecified`, `parse_failed`, `not_applicable`, and known value. Dates keep parsed UTC instant, original value, timezone evidence, parse status, Source update, and observation time. Publication date never becomes ingestion time. Salary keeps original text; optional normalized range/currency/period remains versioned and never powers uncertain filter/ranking.

Do not create Employer identity from normalized name. Create only when authoritative identifier such as SIRET exists and rights permit use.

Source observation history stores run metadata and content hash for every observation; approved field history only when value changes. Personal/contact values are current-only and purge with listing lifecycle.

Local Override targets Job Listing or Employment Opportunity field/action and stores value, short reason, creation time, optional cleared time. It does not overwrite Source evidence. Change Log records only state-changing actions from `source`, `system_rule`, or `private_owner`, covering lifecycle, merge/split, and override changes.

Retention uses simple classes: current content/contact, 90-day minimal lifecycle tombstone, local audit, and aggregate metrics. Withdrawal removes content/contact immediately and later deletes tombstone according to lifecycle decision.

Use numbered forward migrations and automatic local database backup before migration. One app version supports one schema version; restore backup on failure. No multi-version readers, reversible migration framework, event sourcing, public report actors, or moderation cases.
