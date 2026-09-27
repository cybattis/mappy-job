# Define Source Ingestion Boundaries

Type: grilling
Status: resolved
Blocked by: 08, 09

## Question

What source-adapter, reconciliation, validation, transformation, provenance, failure-isolation, and canonical-output boundaries should keep France Travail and La bonne alternance integration deep, testable, and replaceable without leaking Source-specific rules across the product?

## Comments

- Architecture rationale: [`../../../docs/adr/0001-deep-source-adapters.md`](../../../docs/adr/0001-deep-source-adapters.md).

## Answer

Place Source seam at deep Adapter interface. Adapter hides authentication, endpoints, pagination/export retrieval, Source-specific parsing, quota signals, and checkpoint mechanics. One operation collects changes or complete view from prior committed checkpoint and streams Source-neutral observations plus manifest, completeness, diagnostics, and proposed next checkpoint. No Source-specific mechanics cross seam.

Adapter maps Source payload shape into Source-neutral observation envelope while preserving original values and provenance. Core ingestion owns shared validation, atomic reconciliation, lifecycle, vocabulary normalization, geocoding, Employment Opportunity grouping, persistence, and downstream search projection.

Stage runs before commit. Advance checkpoint and apply withdrawals only after every required partition/export step and core validation commits atomically. Partial or failed run keeps prior checkpoint and cannot withdraw records.

Malformed record with reliable Source ID is quarantined with sanitized evidence while prior state carries forward. Rejected record without reliable Source ID makes run incomplete. This prevents silent withdrawal while allowing valid records to proceed.

Do not persist raw payload archives. Process transiently; delete after successful commit. Failed run retains only sanitized error sample and run metadata for 24 hours. Persist approved Source fields, necessary original values, provenance, transformation version, and content hash.

Run identity, Source identity, checkpoint, and content hashes make retries idempotent. Sources commit independently; one Source failure never rolls back another. UI reports degradation.

Versioned Source Registry owns permission status, terms version, allowed operations, attribution, retention, permitted domains, cadence, quotas, and owner. Runtime secret provider supplies credentials separately. Scheduler refuses unapproved Source and pauses uncertain terms changes pending review.

Core scheduler invokes Adapters. Adapter reports retry/rate-limit hints; scheduler applies bounded backoff and jitter without violating freshness deadline. Scheduled runs, manual runs, dry runs, and backfills use same module interface. Dry-run returns diff/diagnostics without commit; backfill cannot withdraw unless explicitly complete and approved.

Every run reports run ID, Source, mode, checkpoint, timings, fetched/accepted/quarantined/updated/withdrawn counts, partition coverage, retries, rate limits, freshness deadline, completeness, commit result, and sanitized errors.

Shared contract suite exercises real Adapters and in-memory fake through same interface: completeness, checkpoint replay, quota handling, deletion evidence, malformed records, duplicates, and deterministic output. Each Adapter adds sanitized fixture replay.
