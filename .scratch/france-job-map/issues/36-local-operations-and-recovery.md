# 36: Local Source operations, backup restore, and recovery

**What to build:** Give the private owner observable, bounded maintenance for real Source data and tested restoration. Synthetic map stays usable when operational dependencies degrade.

**Blocked by:** 23/Local runtime foundation, 24/Fixture Source through trustworthy catalog; current live Source controls integrate 25 and 26. Ticket 28 is deferred and is not an acceptance dependency.

**Status:** resolved

- [x] Local System status page and persistent degradation banners show Source health, latest complete run, freshness deadline, counts, sanitized failures, disk usage, and 10 GB soft warning. No secret or raw payload disclosure.
- [x] Owner can Run now, Dry run, Retry Source, and Reset previous-day France Travail collection under the recorded scope override through the same ingestion boundaries as scheduled runs; Rebuild search, Reprocess normalization, and Restore backup use the shared maintenance boundaries. Guard concurrent jobs with advisory locks; Source failure must not block another Source's supported maintenance. Production La bonne alternance collection and scheduling are deferred to Ticket 28 and excluded from this acceptance criterion.
- [x] Validate credentials and explicit Source approval at startup and before sync; accepted terms versions remain informational under the recorded owner override; enforce Source Registry operations/domains/cadence/quotas and outbound attribution/retention obligations. Keep secrets server-only.
- [x] Use bounded three-attempt exponential backoff/jitter and Source retry hints. Store structured sanitized logs for 14 days under size cap; retain failed-run sanitized metadata/sample for 24 hours, no persistent raw Source payload archive.
- [x] Run verified custom-format `pg_dump` before migrations and daily after successful sync; keep seven verified copies. Prefer projection rebuild before full database restore. Test real disposable restore, persistent Compose restart, permission/secret isolation, and failure recovery; do not infer restorability from `pg_restore -l` alone.
- [x] Publish concise local runbook for launch, degraded/no-credential mode, backup, restore, Source pause/reset, and recovery; test owner actions and interruption at each commit boundary.

**Scope:** [spec: Local Operations](../spec.md#local-operations), [Runtime Architecture](../spec.md#runtime-architecture), [Sources](../spec.md#sources). Decision tickets 04, 17, 19, 20. Complete unfinished real restore/restart gates in issue 23; do not duplicate migration mechanics.


## Implementation audit (2026-10-17)

Work uses the existing ingestion, catalog, grouping, search, HTTP origin guard and
backup/migration boundaries. The earlier owner overrides remain authoritative:
France Travail observation freshness is 24 hours per validated listing; terms
versions are informational. No checklist item is checked without matching proof.

## Implemented controls and proof (2026-10-17)

System status reports both Sources, permission/domains/operations/cadence,
reconciliation deadlines, current lifecycle counts, bounded failures, application
host cooldowns, backup evidence and local disk usage with a decimal 10 GB soft
warning. Persistent degradation notices keep the catalog usable while explaining
missing or incomplete evidence. API keys remain server-side.

France Travail Run now, Dry run, Retry and Reset reuse the existing ingestion
boundary. Reset explicitly restarts yesterday's collection from its first page;
it preserves saved listings, owner choices and nationwide evidence under the
existing owner override. It does not fetch historical data. Dry run leaves
canonical facts, ingestion receipts, checkpoints and freshness unchanged.
Both Sources support approved stored-data normalization and pause/resume;
search rebuild remains derived-data maintenance. Per-Source advisory locks retain
independence, and full replacement/rebuild uses a global maintenance boundary.
Canonical owner mutations share that boundary.

Collection permits three total attempts; individual API HTTP/network/timeout
attempts retry the same request up to twice rather than replaying prepared pages.
Application-host Retry-After hints are persisted in migration 010 and remain in
force across new runs and process restarts. Unsupported hints require operator
review. Closed structured log fields exclude exception text, Source bodies,
URLs, credentials and owner reasons; logs retain at most fourteen days and two
MiB. Failed/interrupted details expire after 24 hours while durable provider
pauses remain effective.

Backups use matching PostgreSQL 16 clients. Acceptance requires restoring the
custom archive into a fresh disposable database and reading its relations, then
removing that database. A SHA-256 receipt records the actual restore and schema
version. Archive listing alone cannot create verification evidence. Publication
is atomic; failed or partial copies cannot prune accepted archives. Retention
preserves seven verified copies even when corrupt/legacy files have newer dates.
Daily backup is idempotent across restart and runs after committed Source import;
failure preserves the import and prior backups. Native dump/restore processes
have deadlines.

The owner confirms a selected snapshot before replacement. A verified pre-restore
copy is created first, and replacement uses a single PostgreSQL transaction.
Browser restore rejects older schemas and points to the offline recovery path.
The disposable Compose proof exercises the actual HTTP restore: an event trigger
rejects table replacement, rollback preserves newer private data, a later restore
succeeds, owner choices match the snapshot, and temporary databases are removed.
It also proves daily-backup restart behavior, seven-copy retention and post-proof
corruption rejection. No full restore was run against the owner's database.

The complete gate passes typecheck/build, 1,029 tests across 59 files, four Chromium
journeys, persistent Compose restart and credential exclusion. The final extended
daily-backup/restart proof also passes independently in
`.scratch/france-job-map/36-daily-backup-runtime-final.log`. The runbook is
[Local operations](../../../docs/local-operations.md).

An additional 501-listing normalization interruption proof passes: a forced
failure in the second transaction retains the first 500 derived updates, rolls
back the failed batch, preserves Source originals/hashes/observation clocks and
the private correction, then safely completes on retry. All eleven combined
private-change/operations integration cases pass in
`.scratch/france-job-map/36-batch-interruption-proof.log`. This is additional proof
after the 1,029-test complete gate; production behavior did not change for the test.

### Deferred production integration

Production LBA Run now/Dry run/Retry/Reset
and its 03:00 export scheduler require Ticket 28's missing production downloader
and Adapter integration. System status explicitly reports that limitation; it does
not claim an export has run. The live LBA registry currently approves only
`labonnealternance.apprentissage.beta.gouv.fr`. A production integration must
resolve the actual API and signed-export authorities within explicit Source
approval; credential presence does not authorize an unlisted host. Existing
approved stored LBA listings can still receive lifecycle, destination,
normalization and private-owner maintenance independently of FT failure.

## Owner decisions (2026-10-17)

The owner explicitly confirmed “Keep Reset limited to yesterday.” This matches
the deployed reset behavior and does not authorize historical collection.

The owner chose “Leave Ticket 36 open until Ticket 28 is implemented.” Production
LBA integration is therefore deferred to Ticket 28; it is not added to this work.
The remaining Source-control criterion stays unchecked and this ticket stays open.

## Revised owner acceptance scope and closure (2026-10-19)

The owner subsequently directed: “Put issue 28 - la bonne alternance for an other
time, remove it for mvp acceptance in issue 36.” This supersedes the earlier
decision to keep Ticket 36 open for Ticket 28. Production LBA download, live
collection controls and export scheduling remain incomplete work in Ticket 28,
outside this ticket's current acceptance. Existing LBA status, permission checks,
stored-data maintenance and Source isolation remain supported.

The revised Source-control criterion is satisfied by the implemented France
Travail actions and shared maintenance controls, with the complete owner gate,
daily-backup/restart and 501-listing interruption proofs recorded above. All six
criteria in the revised scope are checked. Ticket 36 is resolved; this closure
does not claim production LBA integration or completion of Ticket 37.
