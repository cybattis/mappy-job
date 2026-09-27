# France Job Map MVP

Label: wayfinder:map

## Destination

An implementation-ready MVP specification for a private, local France-focused job-discovery app for one Job Seeker, with synchronized map and list views over approved Sources.

## Notes

- Planning only. App implementation starts after this map reaches its destination.
- Domain: Job Discovery. Consult `../../CONTEXT.md` and use `domain-modeling` for every domain decision.
- Use `research`, `grilling`, or `prototype` according to each ticket's Type. Consult `codebase-design` when architecture enters the frontier.
- Territorial scope: metropolitan France plus Guadeloupe, Martinique, French Guiana, Reunion, and Mayotte; French-first experience; individual Job Seekers only.
- Source policy: official APIs or feeds plus explicitly permitted scraping.
- Search starts with free text, optional Occupation Category, and commune or postal code plus radius; France-wide search remains available.
- Required filters: contract type, Work-Location Mode, publication date, and Occupation Category.
- Map markers represent best-known work location and disclose precision. Fully remote results without meaningful map location remain visible outside map.
- Group likely duplicate Job Listings as one Employment Opportunity while retaining all Source links.
- Desktop and mobile carry equal capability; desktop favors synchronized list/map, mobile favors list/map switching.
- MVP credibility floor: nationwide results from two approved delivery Sources, fresh availability, understandable location precision, deduplication, and valid outbound application links; external Sources may require authentication.
- MVP is private, local, and single-user only. Do not design public, multi-user, moderation-case, account, monetization, advertising, affiliate, or sponsored-ranking infrastructure.

## Decisions so far

- [Identify Approved France Job Sources](issues/01-approved-france-job-sources.md): France Travail is the broad primary Source and La bonne alternance is a narrow free-MVP alternance Source; both require strict attribution, freshness, reuse, deduplication, and application-link controls.
- [Identify France Employment Vocabularies](issues/02-france-employment-vocabularies.md): Use versioned ROME 4.0 for Occupation Categories, preserve Source-native contract and experience values behind coarse mappings, and own an auditable four-state Work-Location Mode vocabulary.
- [Identify France Location Data](issues/03-france-location-data.md): Use versioned COG, La Poste, and ADMIN EXPRESS COG data locally; use IGN Geoplateforme/BAN for geocoding and PostGIS for precision-aware radius search.
- [Establish Aggregation Compliance Constraints](issues/04-aggregation-compliance.md): Private local MVP still uses permission-gated Sources, visible attribution/freshness, source-driven removal, minimal data, and no unauthorized scraping; public-platform classifications remain out of scope.
- [Choose MVP Source Portfolio](issues/05-source-portfolio.md): Use France Travail plus La bonne alternance for a private, non-commercial first deployment; exclude recruiter leads and unapproved platforms, preserve Upstream Publishers, meet display obligations, and never scrape as fallback.
- [Define Search and Filter Semantics](issues/06-search-and-filter-semantics.md): Use predictable all-term French free text plus AND-across/OR-within facets, ROME category descendants, explicit missing values, fixed publication-date choices, and optional Source filtering.
- [Define Geographic Search Semantics](issues/07-geographic-search-semantics.md): Use explicit commune/postal or map-center Search Anchors and 1-100 km geodesic radii with 10 km default; disclose Location Precision, separate broad and fully remote results, and cover metropolitan France plus five overseas departments and regions.
- [Define Listing Availability Lifecycle](issues/08-listing-lifecycle.md): Use Available, Stale, Withdrawn, and Suppressed states with strict Source reconciliation deadlines, guarded destination checks, explicit suppression precedence, and minimal 90-day withdrawn-record retention.
- [Define Employment Opportunity Deduplication](issues/09-opportunity-deduplication.md): Auto-group only on stable upstream identity or safeguarded job-specific URLs, keep uncertain Possible Duplicates separate, preserve every Source listing, and support audited manual merge/split overrides.
- [Validate Search and Map Interaction](issues/10-search-map-interaction.md): Use Atlas split with synchronized list/map, explicit map-area search, mobile view switching, separate duplicate review, clustered markers, explicit 50-result loading, and distinct remote/broad sections.
- [Define Result Ranking](issues/11-result-ranking.md): Use explainable lexical relevance tiers with deterministic distance and recency ordering, neutral Source treatment, no opaque personalization, and separate ranking for remote and broad-location sections.
- [Define Listing Trust and Provenance](issues/12-listing-trust-and-provenance.md): Expose factual Source, freshness, precision, grouping, transformation, and destination evidence; provide simple local hide/correct actions; preserve branding duties; never imply unproven verification.
- [Define MVP Acceptance Gates](issues/13-mvp-acceptance-gates.md): Require exact fixture correctness, Source freshness/link safety, local performance at 500k listings, keyboard-accessible core flow, verified backup/restore, loopback security, map degradation, and five real owner journeys.
- [Define Source Ingestion Boundaries](issues/17-source-ingestion-boundaries.md): Use deep Source Adapters behind one contract-tested seam; core owns atomic reconciliation and shared rules, registry enforces permission, raw payloads stay transient, and all run modes share one module interface.
- [Define Canonical Data Contract](issues/18-canonical-data-contract.md): Use a minimal local model with Source-backed Job Listings, grouped Employment Opportunities, compact normalization metadata, rebuildable projections, simple overrides/change log, and forward migrations with backup.
- [Define Source Operations and Recovery](issues/19-source-operations-and-recovery.md): Use a local status view, in-app degradation banners, bounded retries, seven verified daily backups, disposable search projection, 14-day sanitized logs, and one concise recovery runbook.
- [Identify Local MVP Basemap](issues/21-local-basemap.md): Use public IGN Geoplateforme PLAN.IGN vector style with visible attribution and normal caching; keep OSM Standard as low-volume policy-compliant fallback only.
- [Choose Runtime Architecture](issues/20-runtime-architecture.md): Use one loopback-only TypeScript modular monolith with React/Vite, Fastify, MapLibre, PostgreSQL/PostGIS, Kysely, in-process scheduling, and Docker Compose; no distributed or public infrastructure.
- [Define Implementation Handoff](issues/22-implementation-handoff.md): Use the normative `spec.md`, implement seven verified vertical slices, create only near-term implementation work, and stop when all acceptance gates and owner journeys pass.

## Not yet specified

<!-- No remaining fog; remaining work is represented by open child tickets. -->

## Out of scope

- Public deployment, multi-user access, external report intake, moderation cases, public legal/transparency workflows, and future-public architecture.
- Recruiter, employer, workforce-agency, and administrator workflows.
- Countries outside France, French overseas collectivities, and multilingual localization beyond displaying Source-provided content.
- Unauthorized scraping.
- [Assess Welcome to the Jungle Source Access](issues/14-welcome-to-the-jungle-source-access.md): Welcome to the Jungle Job Listings stay excluded unless Coruscant SAS grants express written permission and supported access covering the complete aggregation lifecycle.
- [Assess LinkedIn Source Access](issues/15-linkedin-source-access.md): LinkedIn Job Listings stay excluded unless LinkedIn grants bespoke written permission and a supported delivery channel covering the complete aggregation lifecycle.
- [Assess Indeed Source Access](issues/16-indeed-source-access.md): Indeed Job Listings stay excluded unless Indeed grants negotiated written permission and supported access covering storage, transformation, display, freshness, and removal.
- Commute-time routing or transit planning.
- Accounts, saved listings, alerts, and personalized recommendations.
- In-product applications; Job Seekers leave for the original Source.
- Salary filtering before normalization quality is proven.
- Building the app during this wayfinding effort.
