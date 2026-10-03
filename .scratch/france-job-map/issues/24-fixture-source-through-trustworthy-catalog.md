# 24: Fixture Source through trustworthy catalog

**What to build:** Let a deterministic in-memory Source flow through the deep Adapter seam, atomic ingestion, canonical catalog, and a basic Employment Opportunity list/detail journey. The slice establishes trustworthy Source evidence and provenance before live France Travail integration, while keeping search/map projection and Source-specific mechanics outside the core catalog.

**Blocked by:** 23/Local runtime foundation.

**Status:** in-progress; fixture core verified, trustworthy catalog detail and owner journey incomplete

- [x] One deep Adapter interface accepts a previous committed checkpoint and streams Source-neutral observations, manifest, completeness evidence, diagnostics, and proposed checkpoint while hiding retrieval and checkpoint mechanics.
- [x] The in-memory Adapter passes shared contract tests for deterministic output, checkpoint replay, complete and incomplete runs, malformed records with and without reliable Source identity, deletion evidence, duplicate observations, and retry/rate-limit diagnostics.
- [x] Core ingestion stages observations and atomically persists minimal Source, Ingestion Run, Job Listing, Employment Opportunity, Opportunity Membership, Application Destination, Location Claim, normalization metadata, and Change Log records.
- [x] A complete run advances its checkpoint and reconciles withdrawals only after successful commit; partial, failed, or invalid-identity runs preserve the prior checkpoint and withdraw nothing.
- [ ] A Job Seeker can browse basic Employment Opportunity cards and detail showing approved original values, per-Source Job Listings, lifecycle, Source and Upstream Publisher provenance, publication and last-checked dates, Location Precision, transformation version, attribution, license, and permitted application destination.
- [x] Raw fixture payloads remain transient; persisted and logged diagnostics exclude credentials, full descriptions, personal contacts, and tokenized application URLs.
- [ ] Module-interface tests, database integration tests, and a runnable owner journey prove fixture ingestion, list/detail visibility, idempotent replay, atomic failure behavior, and provenance display.

## Current evidence (2026-10-01)

Current files, not historical worktree/main claims, determine this checklist. Earlier repeated comments are condensed here.

- [Adapter seam](../../../src/modules/source-ingestion/adapter.ts) streams Source-neutral observations, deletion/rejection evidence, diagnostics and terminal completeness/checkpoint manifest. [Fixture contract tests](../../../src/modules/source-ingestion/fixture-adapter.test.ts) pass deterministic replay, complete/incomplete runs, identity failures, deletion, duplicates, retry/rate-limit and cancellation.
- [Fixture ingestion](../../../src/modules/source-ingestion/ingest-fixture.ts) bounds transient staging, requires offline registration and commits run, canonical records and checkpoint in one transaction. [Canonical writer](../../../src/modules/source-ingestion/canonical-ingestion.ts) stores listings, opportunities, memberships, destinations, locations, normalization and history. [Database tests](../../../src/modules/source-ingestion/ingest-fixture.test.ts) pass replay, withdrawal gating, invalid identities, dry-run, rollback and prepared-field privacy. Incomplete fixture runs may upsert safe observations; they do not advance checkpoint or withdraw absent listings.
- Privacy checkbox concerns persisted/logged **diagnostics**: strict code/numeric records and sanitized exceptions exclude raw payloads, credentials, descriptions, contacts and tokenized URLs. Approved original description/contact text may remain in canonical fields; this is not proof of blanket content redaction. Raw fixture envelopes remain transient.
- [Catalog reader](../../../src/modules/catalog/read-catalog.ts), HTTP routes and [catalog panel](../../../src/client/CatalogPanel.tsx) provide guarded list/detail with source/publisher and safe Apply-domain data. Missing visible lifecycle, publication/last-checked dates, Location Precision, transformation version and license link prevent full detail acceptance. Current permission gate ignores accepted terms; historical claims of terms-mismatch filtering are obsolete.
- Fixture listings stay suppressed and excluded from verified catalog by default. Explicit [demo command](../../../src/server/commands/ingest-fixture-demo.ts) creates/replays three synthetic jobs; separate offline preview exposes no Apply links or verified badges. [Owner journey](../../../scripts/owner-journey.sh) verifies preview and empty verified catalog, not fixture-to-trusted list/detail/provenance. No automatic persisted destination checking or Available promotion; synthetic `example.org` must not be represented as live-validated.

## Verification / next gaps

Fixture contract, ingestion and catalog database tests pass in full-suite run; overall `npm test` has 557 passing and one generic checkpoint failure (see [issue 25](25-france-travail-complete-synchronization.md#verification)). Typecheck, production build and real Compose owner journey pass.

Next: complete provenance-rich detail and honest trusted-destination/list-detail owner acceptance. Basic preview does not close this ticket.
