# 24: Fixture Source through trustworthy catalog

**What to build:** Let a deterministic in-memory Source flow through the deep Adapter seam, atomic ingestion, canonical catalog, and a basic Employment Opportunity list/detail journey. The slice establishes trustworthy Source evidence and provenance before live France Travail integration, while keeping search/map projection and Source-specific mechanics outside the core catalog.

**Blocked by:** 23/Local runtime foundation.

**Status:** ready-for-agent

- [ ] One deep Adapter interface accepts a previous committed checkpoint and streams Source-neutral observations, manifest, completeness evidence, diagnostics, and proposed checkpoint while hiding retrieval and checkpoint mechanics.
- [ ] The in-memory Adapter passes shared contract tests for deterministic output, checkpoint replay, complete and incomplete runs, malformed records with and without reliable Source identity, deletion evidence, duplicate observations, and retry/rate-limit diagnostics.
- [ ] Core ingestion stages observations and atomically persists minimal Source, Ingestion Run, Job Listing, Employment Opportunity, Opportunity Membership, Application Destination, Location Claim, normalization metadata, and Change Log records.
- [ ] A complete run advances its checkpoint and reconciles withdrawals only after successful commit; partial, failed, or invalid-identity runs preserve the prior checkpoint and withdraw nothing.
- [ ] A Job Seeker can browse basic Employment Opportunity cards and detail showing approved original values, per-Source Job Listings, lifecycle, Source and Upstream Publisher provenance, publication and last-checked dates, Location Precision, transformation version, attribution, license, and permitted application destination.
- [ ] Raw fixture payloads remain transient; persisted and logged diagnostics exclude credentials, full descriptions, personal contacts, and tokenized application URLs.
- [ ] Module-interface tests, database integration tests, and a runnable owner journey prove fixture ingestion, list/detail visibility, idempotent replay, atomic failure behavior, and provenance display.
