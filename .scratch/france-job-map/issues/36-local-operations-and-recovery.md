# 36: Local Source operations, backup restore, and recovery

**What to build:** Give the private owner observable, bounded maintenance for real Source data and tested restoration. Synthetic map stays usable when operational dependencies degrade.

**Blocked by:** 23/Local runtime foundation, 24/Fixture Source through trustworthy catalog; live Source controls integrate 25, 26, and 28.

**Status:** in-progress (post-MVP)

- [ ] Local System status page and persistent degradation banners show Source health, latest complete run, freshness deadline, counts, sanitized failures, disk usage, and 10 GB soft warning. No secret or raw payload disclosure.
- [ ] Owner can Run now, Dry run, Retry Source, Rebuild search, Reprocess normalization, Restore backup, and Reset Source from full reconciliation through the same ingestion/maintenance boundaries as scheduled runs. Guard concurrent jobs with advisory lock; source failure must not block another Source.
- [ ] Validate credentials and explicit Source approval at startup and before sync; accepted terms versions remain informational under the recorded owner override; enforce Source Registry operations/domains/cadence/quotas and outbound attribution/retention obligations. Keep secrets server-only.
- [ ] Use bounded three-attempt exponential backoff/jitter and Source retry hints. Store structured sanitized logs for 14 days under size cap; retain failed-run sanitized metadata/sample for 24 hours, no persistent raw Source payload archive.
- [ ] Run verified custom-format `pg_dump` before migrations and daily after successful sync; keep seven verified copies. Prefer projection rebuild before full database restore. Test real disposable restore, persistent Compose restart, permission/secret isolation, and failure recovery; do not infer restorability from `pg_restore -l` alone.
- [ ] Publish concise local runbook for launch, degraded/no-credential mode, backup, restore, Source pause/reset, and recovery; test owner actions and interruption at each commit boundary.

**Scope:** [spec: Local Operations](../spec.md#local-operations), [Runtime Architecture](../spec.md#runtime-architecture), [Sources](../spec.md#sources). Decision tickets 04, 17, 19, 20. Complete unfinished real restore/restart gates in issue 23; do not duplicate migration mechanics.


## Implementation audit (2026-10-17)

Work uses the existing ingestion, catalog, grouping, search, HTTP origin guard and
backup/migration boundaries. The earlier owner overrides remain authoritative:
France Travail observation freshness is 24 hours per validated listing; terms
versions are informational. No checklist item is checked without matching proof.
