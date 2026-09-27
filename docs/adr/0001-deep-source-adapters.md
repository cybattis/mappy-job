# Deep Source Adapters for Job Listing Ingestion

France Travail and La bonne alternance differ in authentication, retrieval, quotas, checkpoints, freshness, and legal duties. Each Source therefore uses a deep Adapter that hides those mechanics behind one interface returning Source-neutral observations, completeness evidence, diagnostics, and a proposed checkpoint; core ingestion owns atomic reconciliation, validation, lifecycle, normalization, geocoding, deduplication, and persistence.

## Considered Options

- Thin HTTP Adapters were rejected because Source rules would leak into core callers and tests.
- Adapters owning storage and lifecycle were rejected because shared rules would be duplicated and Source failures could bypass atomic reconciliation.

## Consequences

A new Source requires one Adapter, an approved Source Registry entry, and shared contract-suite compliance. Checkpoints advance and withdrawals apply only after complete atomic commit. Raw payloads are processed transiently and not persisted; failed runs keep only sanitized diagnostics for 24 hours. Backfills, dry runs, scheduled runs, and manual runs use the same module interface.
