# France Job Map MVP Specification

Status: implementation-ready planning artifact
Scope: private, local, single-user MVP

## Authority

This specification defines implementation behavior. Use these sources in order when detail is needed:

1. This specification for normative MVP scope and behavior.
2. [`CONTEXT.md`](../../CONTEXT.md) for canonical domain language.
3. Resolved decision tickets linked below for detailed rules and rationale.
4. Architecture decision records for durable implementation constraints.
5. Research artifacts only for source facts, terms, and external references.

Do not add public deployment, multi-user access, accounts, moderation cases, monetization, or future-public infrastructure. Material ambiguity becomes a new decision ticket rather than an implementation assumption.

## Destination

Build a private local France-focused job-discovery app for one Job Seeker. App searches approved Job Listings, groups proven duplicate listings into Employment Opportunities, and presents synchronized list and map views with honest location precision and Source provenance.

## Non-goals

- Public or LAN deployment
- Multi-user access, accounts, saved jobs, alerts, or recommendations
- Employer, recruiter, agency, or administrator workflows
- External report intake or moderation-case workflow
- In-product applications
- Monetization, advertising, affiliate tracking, sponsored ranking, or raw-data access
- Unauthorized scraping
- Countries outside France or French overseas collectivities
- Commute-time or transit routing
- Salary filtering
- Persistent raw Source payload archives
- LinkedIn, Indeed, or Welcome to the Jungle ingestion without future written permission

## Prerequisites

Human provides:

- Docker and Docker Compose
- Local disk and network access
- France Travail client ID and secret
- La bonne alternance API key
- Acceptance of current Source terms

Credentials use runtime environment variables or mounted secret files. Never commit them or store them in app database, browser, logs, or backups.

## Domain

Use canonical terms from [`CONTEXT.md`](../../CONTEXT.md), especially Job Listing, Employment Opportunity, Possible Duplicate, lifecycle states, Source, Upstream Publisher, Occupation Category, Work-Location Mode, Search Anchor, and Location Precision.

## Primary Owner Journey

1. Start app with one Docker Compose command.
2. App validates database, migrations, credentials, Source Registry, and latest backups.
3. App synchronizes approved Sources when freshness deadline requires it.
4. Owner searches by free text, optional Occupation Category, and optional Search Anchor/radius.
5. Owner refines by contract, Work-Location Mode, publication date, Occupation Category, and Source.
6. App shows ranked Employment Opportunities in synchronized list and map.
7. Owner inspects Source, freshness, precision, grouping, and application destination.
8. Owner leaves app through explicit `Apply on <domain>` link.
9. Owner may hide/correct locally or review a Possible Duplicate.
10. Owner sees local Source health, retries failed Source, rebuilds projection, or restores backup when needed.

## Search and Filters

Detailed decision: [Define Search and Filter Semantics](issues/06-search-and-filter-semantics.md).

- Search title, description, employer name, ROME labels, and ROME appellations.
- Every meaningful term must match somewhere across searchable fields.
- Search is case-insensitive, accent-insensitive, punctuation-normalized, and French-stemmed.
- Exact title and ROME phrases rank above broader matches.
- Typo correction is suggestion-only; never silently rewrite query.
- No advanced Boolean, quote, exclusion, or field syntax.
- Different facets combine with AND; values within one facet combine with OR.
- Occupation Category includes ROME descendants and combines with free text using AND.
- Contract groups: permanent, fixed-term, temporary, apprenticeship/professionalization, internship, independent/other, unspecified.
- Work-Location Mode: on-site, hybrid, fully remote, unspecified.
- Publication date: 24 hours, 3 days, 7 days, 14 days, 30 days, Any available date; default Any.
- Missing values survive when facet inactive. Concrete selection excludes missing; `Unspecified` selects missing/unclassified.
- Source filter distinguishes France Travail and La bonne alternance.
- Reject completely unconstrained France-wide search; require query, category, location, or filter.

## Geography

Detailed decision: [Define Geographic Search Semantics](issues/07-geographic-search-semantics.md).

Territory includes metropolitan France, Guadeloupe, Martinique, French Guiana, Reunion, and Mayotte.

Search Anchor is either:

- commune/postal pair with INSEE commune identity and official representative point; or
- explicit map-center coordinate created by `Search this area`.

Offer geodesic radii 1, 2, 5, 10, 25, 50, and 100 km; default 10 km.

Location behavior:

- Source point, address, street, and locality use stored point.
- Commune point may match radius but is labeled approximate.
- Postal-ambiguous, department-only, region-only, and unknown locations do not count as radius matches; show in separate broad-location section.
- Fully Remote Job Listings bypass radius and appear in separate remote section when allowed by filter.
- Hybrid uses stated workplace; unspecified follows known location without implying on-site.
- Never infer workplace from employer headquarters or show more precision than Source evidence.

Use versioned INSEE COG, La Poste postal mappings, and IGN ADMIN EXPRESS COG locally. Use IGN Geoplateforme/BAN for queued/cached geocoding. Use PostGIS geography and `ST_DWithin` for radius queries.

## Search and Map Interaction

Detailed decision: [Validate Search and Map Interaction](issues/10-search-map-interaction.md).
Visual source: [Atlas split prototype](prototypes/search-map-prototype.html), Variant A. Prototype code is not production code.

- Desktop: ranked result list beside sticky synchronized map.
- Narrow viewport: default list with sticky `List | Map` switch.
- Card selection focuses marker; marker selection scrolls/highlights card.
- Panning/zooming does not mutate search. Show `Search this area`; activation creates map-center Search Anchor and retains radius.
- Active filters appear as chips. Full filters use desktop side sheet and narrow-viewport bottom sheet with explicit Apply and Clear all.
- Possible Duplicate review uses separate utility drawer with evidence and required reason for Merge or Keep separate.
- Cluster markers by viewport/zoom; coincident points fan out without fake coordinates.
- Load 50 Employment Opportunities, then `Load 50 more`; no endless scroll.
- Fully Remote section starts open when allowed. Broad-location section starts collapsed with count/explanation.
- Map outage leaves list/search/detail usable.

## Ranking

Detailed decision: [Define Result Ranking](issues/11-result-ranking.md).

Use deterministic lexical tiers:

1. exact title or ROME phrase;
2. all terms in title or ROME labels;
3. terms split across title, employer, and description.

Sorts:

- Best match: relevance, distance, recency, stable Employment Opportunity ID.
- Newest: recency, relevance, distance, stable ID.
- Nearest: distance, relevance, recency, stable ID; available only with Search Anchor.

With no free text: Search Anchor uses nearest then newest; France-wide uses newest. Group recency is earliest known publication among current members; syndication/reappearance does not reset it. Source and optional-field completeness never boost rank. Approximate commune receives small disclosed penalty after relevance. Remote and broad sections rank independently by relevance then recency. Show concise ranking reasons. No embeddings, learned ranking, behavioral signals, Source boosts, paid placement, or personalization.

## Sources

Detailed decisions:

- [Identify Approved France Job Sources](issues/01-approved-france-job-sources.md)
- [Choose MVP Source Portfolio](issues/05-source-portfolio.md)
- [Establish Aggregation Compliance Constraints](issues/04-aggregation-compliance.md)

Approved delivery Sources:

- France Travail: broad primary Source.
- La bonne alternance: narrower alternance Source.

La bonne alternance Upstream Publishers do not count as delivery Sources. Ingest `jobs` only; exclude recruiter leads. Preserve Upstream Publisher and upstream ID.

No scraper fallback. LinkedIn, Indeed, and Welcome to the Jungle remain excluded.

Minimum local Source-contract checklist:

- approved credentials and current terms version;
- required Source name/logo, update date, attribution, and license link;
- France Travail full-detail and transformation-note duties;
- La bonne alternance non-commercial restriction;
- freshness and deletion rules;
- no raw export, resale, or unauthorized scraping.

## Ingestion

Detailed decision: [Define Source Ingestion Boundaries](issues/17-source-ingestion-boundaries.md).
ADR: [Deep Source Adapters](../../docs/adr/0001-deep-source-adapters.md).

Each Source has deep Adapter. Interface collects from previous committed checkpoint and returns streamed Source-neutral observations, manifest, completeness, diagnostics, and proposed checkpoint. Adapter hides authentication, endpoints, pagination/export, Source parsing, quotas, and checkpoint mechanics.

Core owns validation, atomic reconciliation, lifecycle, normalization, geocoding, grouping, persistence, and projection.

Rules:

- Stage before commit.
- Advance checkpoint and apply withdrawals only after complete atomic commit.
- Partial/failed run keeps prior checkpoint and withdraws nothing.
- Rejected known Source ID carries prior state; rejected unknown ID makes run incomplete.
- Retries are idempotent by run, Source, checkpoint, and content hash.
- Sources commit independently.
- Raw payload is transient and deleted after success; failed run keeps sanitized sample/metadata for 24 hours.
- Source Registry gates permission, terms, allowed operations, attribution, retention, domains, cadence, quotas, and owner.
- Scheduler, manual run, dry run, and backfill use same module interface.
- Shared contract suite tests real Adapters and in-memory fake.

## Synchronization and Lifecycle

Detailed decision: [Define Listing Availability Lifecycle](issues/08-listing-lifecycle.md).

States: Available, Stale, Withdrawn, Suppressed. Precedence: Suppressed > Withdrawn > Stale > Available.

- France Travail: incremental polling plus complete nationwide reconciliation every 24 hours; stale after 24 hours from last successful complete reconciliation.
- La bonne alternance: full export daily after 03:00 rebuild; stale after 36 hours from export `lastUpdate`.
- Explicit Source close/delete, expiry, or absence from complete successful view marks Withdrawn.
- Partial/failed run never proves withdrawal.
- Reappearance with same Source ID may become Available after validation unless active local suppression.
- Validate application links on ingest and daily.
- Suppress malformed/unsafe, HTTP 404/410, blocked, or unpermitted redirects immediately.
- Retry timeout/rate-limit/5xx; suppress after three failures over at least 24 hours.
- Automated link suppression clears after two successes at least one hour apart.
- Local/manual suppression requires explicit clearance.
- Withdrawal purges body/contact/public projection immediately; minimal tombstone remains 90 days.

## Grouping and Deduplication

Detailed decision: [Define Employment Opportunity Deduplication](issues/09-opportunity-deduplication.md).

Auto-group only with stable shared upstream identity or safeguarded job-specific canonical URL with supporting employer/title/location agreement. Generic shared URLs never prove identity. Heuristic similarity creates Possible Duplicate only.

Retain every Job Listing intact. Employment Opportunity owns stable ID, membership/history, grouping evidence, primary member, earliest publication, and opportunity-wide local suppression; never silently blends Source fields.

Primary listing selection: qualifying Available member with direct Upstream Publisher application, then newest Source-updated complete listing, then stable tie-breaker. Search inclusion requires one Available member satisfy full query/filter alone. Search counts Employment Opportunities; grouped result shows member/Source count and one primary marker.

Local Merge/Keep separate override survives sync and requires short reason.

## Trust and Local Corrections

Detailed decision: [Define Listing Trust and Provenance](issues/12-listing-trust-and-provenance.md).

Card shows Source, Upstream Publisher if present, publication age, last-checked age, Location Precision, grouped count, and ranking reason. Detail shows per-Source listings, original/application links, dates, lifecycle, location evidence, normalized fields, transformation version, branding, and license link.

Application action says `Apply on <domain>` and warns Source may require sign-in. Conflicts show `Sources differ` and compare values by Source.

Use factual wording: `Provided by`, `Last checked`, `Source reports available`. Never claim verified/accurate/official without evidence.

Only change origins: Source synchronization, deterministic system rule, private owner. Detail provides local Hide listing and Correct locally. No external report or case workflow.

One local `About the data` view covers Sources, licenses, ranking, transformations, Location Precision, and retention.

## Canonical Data Contract

Detailed decision: [Define Canonical Data Contract](issues/18-canonical-data-contract.md).

Minimal core records:

- Source
- Ingestion Run
- Job Listing
- Employment Opportunity
- Opportunity Membership
- local Override
- small Change Log
- multiple Application Destination and Location Claim records where multiplicity matters
- local geography reference tables

Job Listing preserves approved original Source values and compact normalization metadata keyed by field. Distinguish known, missing_from_source, explicitly_unspecified, parse_failed, and not_applicable. Keep UTC and original time/timezone evidence. Do not infer Employer identity from name.

Search/map projection is rebuildable and versioned. Use numbered forward migrations with automatic pre-migration backup; one app version supports one schema version.

## Runtime Architecture

Detailed decision: [Choose Runtime Architecture](issues/20-runtime-architecture.md).
ADR: [Local modular monolith with PostGIS](../../docs/adr/0002-local-modular-monolith-with-postgis.md).
Basemap research: [Identify Local MVP Basemap](issues/21-local-basemap.md).

- One pnpm package: `src/client`, `src/server`, `src/modules/*`.
- Node.js LTS, TypeScript, Fastify, React, Vite, MapLibre GL JS.
- Deep modules: Source Ingestion, Job Catalog, Search/Map Query, Local Operations, HTTP/UI shell.
- PostgreSQL/PostGIS, Kysely, French full-text, unaccent, pg_trgm, GiST geography.
- One app process plus PostgreSQL; scheduler and owner commands in app; advisory lock prevents concurrent jobs.
- Docker Compose, persistent volumes, one startup command.
- Bind app to `127.0.0.1`; database remains inside Docker network; reject non-local Host/Origin.
- No app authentication, LAN access, Electron, Redis, Elasticsearch, vector DB, queue, worker fleet, hosted service, or paid infrastructure.
- IGN PLAN.IGN vector style default with visible attribution and caching; manual OSM Standard fallback only.
- Soft disk warning at 10 GB.

## Local Operations

Detailed decision: [Define Source Operations and Recovery](issues/19-source-operations-and-recovery.md).

- Local System status page and persistent degradation banners.
- Owner actions: Run now, Dry run, Retry Source, Rebuild search, Reprocess normalization, Restore backup, Reset Source from full reconciliation.
- Three bounded retries with exponential backoff/jitter.
- Validate credentials at startup and sync.
- Structured sanitized logs retained 14 days under size cap.
- `pg_dump` custom-format backup before migration and daily after successful sync; retain seven verified copies.
- Projection rebuild before database restore.
- One concise local runbook.

## Acceptance Gates

Detailed decision: [Define MVP Acceptance Gates](issues/13-mvp-acceptance-gates.md).

Must pass:

- clean full sync for both Sources;
- exact fixture correctness across search, geography, grouping, lifecycle, and overrides;
- every visible listing fresh with safe destination checked within 24 hours;
- at 500k listings/300k opportunities: search p95 <500 ms, first 50 <1 s, detail <300 ms;
- keyboard core journey, visible focus, semantic controls, list equivalent, WCAG AA contrast, 200% zoom, reduced motion, no color-only state;
- current Chromium/Firefox desktop and 390 px narrow viewport;
- loopback-only access and data-minimization checks;
- IGN outage leaves list/search/detail usable; manual fallback switches attribution;
- latest verified backup <24 hours and successful restore preserving local decisions;
- zero mandatory paid services;
- five real owner searches, application destinations, local correction, and backup restore feel usable.

## Implementation Sequence

Implement and verify one vertical slice at a time:

1. Local runtime foundation: one package, Compose, PostGIS, migrations, backups, fixture harness, module interfaces.
2. France Travail vertical: Adapter through canonical storage to trustworthy list/detail.
3. Geography and search: official reference imports, geocoding, normalization, filtering, radius, ranking.
4. Atlas split UI: list/map sync, IGN basemap, responsive switch, precision/remote/broad behavior.
5. La bonne alternance vertical: ingestion, provenance, Source overlap, grouping, Possible Duplicate review.
6. Lifecycle and local operations: freshness, link validation, local overrides, status, retries, backup/restore/runbook.
7. Hardening: performance dataset, accessibility, browser/narrow viewport, outage behavior, complete acceptance suite, five owner journeys.

Each slice includes module-interface tests, database integration tests, and one runnable owner journey before next slice. Do not pre-create speculative full backlog; implementation planning creates first executable slice and near-term blockers only.

## Definition of Done

MVP implementation is done when every acceptance gate passes and owner confirms local journey is useful. Out-of-scope features remain absent even when easy to add.
