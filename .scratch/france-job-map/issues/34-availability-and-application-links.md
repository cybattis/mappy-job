# 34: Listing availability and application-link safety

**What to build:** Promote real listings to Available only on supported Source and application-destination evidence; withdraw or suppress them without turning job validity checks into an MVP v1 gate.

**Blocked by:** 24/Fixture Source through trustworthy catalog; 25/France Travail complete synchronization or 28/La bonne alternance Source synchronization for live exercise. Builds on the URL validator from issue 24.

**Status:** resolved

- [x] Wire bounded safe destination-check results into persisted Application Destination state and atomic Job Listing lifecycle. Validate at ingest and daily; at click/detail time never expose a stale or unsafe link. URL-shape safety is required regardless of remote probe results.
- [x] Apply Suppressed > Withdrawn > Stale > Available. Explicit close/delete, expiry, or absence from successful complete Source view withdraws listing; incomplete view cannot prove absence. Keep Source-specific deadlines (France Travail 24 hours since each validated observation under the owner override; La bonne alternance 36 hours since export `lastUpdate`).
- [x] Suppress malformed/unsafe URLs, HTTP 404/410, blocked hosts, and redirects beyond approved domains immediately. Retry timeout, rate-limit, and 5xx; suppress after three failures over at least 24 hours. Auto suppression clears only after two successes at least one hour apart; local suppression needs owner clearance.
- [x] Upon withdrawal immediately remove public body/contact/projection while retaining minimal tombstone for 90 days. Reappearance with same Source ID may become Available after validation unless local suppression remains; no date/link checks on synthetic demo jobs.
- [x] Tests cover unsafe redirects/DNS protections already in issue 24 plus persisted check outcomes, race at click, clock boundaries, retries/recovery, incomplete runs, expiry, reappearance, purge, and 90-day retention. Owner journey confirms factual `Source reports available`, never verified-job claims.

**Scope:** [spec: Synchronization and Lifecycle](../spec.md#synchronization-and-lifecycle), [Trust and Local Corrections](../spec.md#trust-and-local-corrections); decision tickets 08, 12, 17. France Travail scheduling/withdrawal overlaps issue 26; this issue supplies shared link and state transitions across Sources.


## Implementation audit (2026-10-17)

Work uses the existing ingestion, catalog, grouping, search, HTTP origin guard and
backup/migration boundaries. The earlier owner overrides remain authoritative:
France Travail observation freshness is 24 hours per validated listing; terms
versions are informational. No checklist item is checked without matching proof.

### Destination evidence and click guard

The first implementation slice adds migration 008 with bounded check/recovery
history and due times. Ingestion preserves history for an unchanged exact URL,
including when Source content changes. Permanent failures suppress immediately;
transient failures require three attempts over at least 24 hours. Prior successful
evidence can remain usable only until its original deadline. Auto suppression
requires two successful checks at least one hour apart to clear; rapid Source
resyncs cannot bypass it. Cached checks do not advance recovery or timestamps.

Daily maintenance checks approved stored destinations in bounded batches through
the existing pinned transport and per-Source advisory lock. Sources progress
independently; synthetic jobs are excluded. Availability and observation clocks
remain separate. France Travail and LBA clock maintenance share Source-specific
rules, and elapsed ninety-day withdrawal tombstones can be purged.

Real Apply actions now use a local redirect endpoint. It re-reads exact-listing
permission, lifecycle, owner hiding, freshness, URL shape and destination evidence
at click time, returns no URL when denied, and sends no-store/no-referrer headers.
The Source detail still exposes the approved Source destination and factual
availability wording. Fixture behavior remains separate.

Focused proof: 172 canonical/health/lifecycle/synchronization/migration tests and
46 safety/catalog/UI tests pass. Both catalog journeys, including the 3,201-row
HTTP/replay/rollback proof, pass with guarded Apply redirects. The isolated
PostGIS/schema and readiness fixtures are updated for schema 8; the remaining
readiness assertion now follows the declared schema version. Typecheck passes.
The ticket remains in progress until cross-issue override retention, full gates
and the owner journey are complete.

### Current proof and remaining owner acceptance (2026-10-17)

The complete owner gate now passes typecheck, production build, 1,029 tests across
59 files, four Chromium journeys, disposable Compose startup/restart, actual
restore and rollback, seven-copy retention and credential exclusion. The current
owner worktree includes the owner's two local migration-safety tests; their
assertions were extended for migrations 008–010 without changing their safety
logic or adding the owner file to version control.

Private listing hides, corrections and manual pair decisions survive withdrawal,
ninety-day purge and reappearance by Source identity. Opportunity hides retain
their scope through regrouping; reversing a hide clears its linked copies rather
than allowing synchronization to recreate it. Source withdrawal still removes the
body immediately, while a retained owner hide takes precedence over public
visibility. Shared maintenance locks prevent a full restore from racing canonical
or private-owner writes. Persistent application-host cooldowns survive new runs
and process restarts; unsupported hints are never shortened automatically.

Migrations 008–010 are deployed to the existing live Compose project after an
actual disposable-restore-verified pre-migration backup. The startup snapshot
retains 37,779 Available, 147 Stale and 1,081 Suppressed FT listings, with no
withdrawals. A read-only live Chromium probe loads 50 real results, checks the
factual availability wording and new correction control, receives a guarded
HTTP 303 for Apply, and confirms detail/System layout at 390 px with no JavaScript
errors. It does not perform a private owner mutation or replace owner acceptance.

The final criterion remains unchecked pending the owner's current real-listing
inspection. Ticket 31's earlier acceptance does not establish acceptance of these
new trust controls. Proof logs are under `.scratch/france-job-map/34-36-*.log` and
`36-daily-backup-runtime-final.log`; live screenshots are under
`test-results/live-trust-2026-10-17/` and are excluded from version control.

Owner response on 2026-10-17: “Not checked yet.” The real-listing acceptance
criterion remains unchecked; the ticket remains open.

Subsequent owner acceptance on 2026-10-17: “34-35 issue validated.” This confirms
the requested real-listing trust inspection. Together with the recorded complete
gate and live proof above, all acceptance criteria are now satisfied. Resolved.
