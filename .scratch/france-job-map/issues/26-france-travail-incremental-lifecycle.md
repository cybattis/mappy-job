# 26: France Travail incremental lifecycle

**What to build:** Keep France Travail Job Listings current through scheduled and manual collection. The owner's 2026-10-16 override temporarily limits live fetches to listings published yesterday in Europe/Paris; complete nationwide reconciliation remains a separately tested module capability. Job Seeker sees only listings whose lifecycle and freshness remain supported by successful Source evidence, while basic local status makes degradation visible and actionable.

**Blocked by:** 25/France Travail complete synchronization.

**Status:** resolved; owner-approved partial availability and lifecycle verified

- [x] Under the owner's 2026-10-16 override, startup, manual and scheduled collection fetch yesterday between Europe/Paris midnights. Every page and partition retains those bounds, including daylight-saving transitions. A completed day waits until the next calendar day before automatic collection; incomplete/failed runs retain bounded recovery. Complete incremental day coverage never advances nationwide reconciliation or withdraws omitted listings. An advisory lock prevents concurrent jobs.
- [x] Manual `Run now` and automatic scheduling use the same Source Ingestion interface, preserve idempotency, and report run identity, mode, checkpoint, timings, counts, partition coverage, retries, rate limits, completeness, commit result, and sanitized errors.
- [x] Explicit Source closure, expiry, deletion, or absence from a successful complete view marks a Job Listing Withdrawn; partial or failed collection never proves withdrawal.
- [x] Under the owner's 2026-10-15 partial-availability override, France Travail Job Listings become Stale after 24 hours without a validated observation. A committed validated partial observation may return a listing to Available when approved active application evidence and suppression permit it; Source coverage stays degraded until complete reconciliation, and missing or rejected listings are not refreshed.
- [x] Withdrawal immediately removes body, contact, and public projection data while retaining only permitted minimal lifecycle tombstone evidence.
- [x] System status shows last successful complete reconciliation, next freshness deadline, health, counts, last sanitized error, and `Run now`; persistent banner reports failed, degraded, or stale Source state.
- [x] Three bounded retries use exponential backoff, jitter, and Source retry/rate-limit hints; exhaustion marks Source degraded without an infinite retry loop or damage to prior committed state.
- [x] Module-interface tests, database integration tests, and a runnable owner journey prove incremental updates, complete-view withdrawals, failed-run preservation, stale hiding, recovery, status reporting, and concurrency protection.

## Completion evidence (2026-10-05)

The application runs one scheduler with immediate startup catch-up, a 15-minute
incremental cadence and complete reconciliation at the 24-hour deadline. Manual
CLI, HTTP Run now and scheduling use the same operations manager and atomic
Source Ingestion boundary. A reserved PostgreSQL advisory lock covers collection,
publication and backoff across processes. Migration 005 persists reports and
scheduling deadlines without credentials or raw provider payloads.

Incremental selection uses the committed checkpoint with a one-second overlap.
The checked API contract has creation-date partition filters, so the adapter
validates a nationwide view before selecting changed records locally. Incremental
collection preserves the complete-reconciliation clock and never infers deletion
from unseen identities. Complete withdrawal requires positive detail evidence;
known expiry also withdraws independently of collection. Shared withdrawal removes
body, normalization, destinations and location projection, and recomputes the
opportunity publication date, retaining stable identity, membership and minimal lifecycle
history. Explicit owner suppression survives withdrawal and reappearance.

Source status exposes closed, validated reports and fixed error codes. Following
the owner's UI request, reports and synchronization controls live on the dedicated
France Travail page. The catalog retains a compact persistent degradation warning;
polling continues across pages and changed Source evidence clears selected catalog
detail and Apply links. Failed recovery remains degraded until complete commit.
Default manual and scheduled recovery select complete reconciliation. Credentials,
Source approval, API domain and maintained application gateway remain required.

Eligible collection failures receive an initial attempt and at most three
whole-run retries, with exponential backoff and jitter. Short HTTP 429/5xx
failures instead receive at most two retries of the same request, preserving
prepared observations. Exhausted HTTP retries never multiply into whole-run
retries, and remaining Source cooldown hints defer further manual or scheduled
work. Supported Source delays longer than two seconds
defer collection durably, including manual attempts and restart. Delays beyond
24 hours pause synchronization for operator review instead of truncating the
Source minimum. Failure cooldown never advances a checkpoint or withdraws prior
committed records; stale catalog hiding remains effective during degradation.

`pnpm test:owner-journey` passes typecheck, production build, **754 tests across
48 files**, disposable Compose startup/restart and credential-exclusion proofs.
Focused manager tests cover catch-up, distributed locking, bounded retry,
deferred hints, replay conflicts, recovery and corrupt persisted state. Lifecycle
database tests and the combined HTTP/React journey prove purge, stale hiding,
incomplete-run isolation, suppression and restart persistence. `git diff --check`
passes. See [the runnable journey](../../../docs/first-slice-owner-journey.md).
No live Source requests or owner database mutation were used for this proof.

## Comments

2026-10-16 owner override: manual, CLI and scheduled collection now use only
listings published in the last three days (rolling 72 hours UTC, frozen per run).
Every page/partition retains both creation-date bounds; unknown and out-of-window
rows are quarantined locally. Recent collection deliberately commits incomplete
coverage and never advances the full checkpoint/reconciliation timestamp, looks
up omitted older IDs, or authorizes withdrawals from absence. Status exposes the
window. Complete collection remains available as a separately tested module
capability; startup and failure recovery no longer widen the live fetch.
Verification: 32 operations tests, 119 focused collector/production/CLI/status
tests and the updated HTTP/UI owner journey pass, plus typecheck/build. The
updated criterion records this explicit owner override, not a claim that the
recent window covers the nationwide inventory.

2026-10-05 synchronization failure follow-up: fixed terminal HTTP 206 and
headerless empty HTTP 204 handling without weakening range, partition, matching
traversal or deletion evidence. Validated Source-neutral failure reasons and
optional HTTP status now survive ingestion into receipts and operation reports;
the dedicated page explains fixed errors. Permanent authentication, authorization,
request and response failures stop after one attempt. Temporary failures retain
bounded retries and durable Source delay handling. The complete owner gate passes
typecheck, build, 785 tests across 49 files, disposable restart and credential
exclusion checks. The owner's localhost is unreachable from this workspace;
the original live failure cause remains unconfirmed.

Owner rate-limit follow-up (2026-10-15): a 16-minute run discarded 160,969
accepted observations after a final HTTP 429 with a one-second retry hint.
The operations manager now uses the existing request-level HTTP retry path
instead of restarting collection. Verification: 115 transport/operations tests,
typecheck and server build pass. The late-page regression completes in one
collection attempt, checks every destination once, and creates no failed receipt.
Persistent HTTP limits remain bounded and preserve durable cooldown across
restart; consumed hints do not delay later unrelated network retries.

Live progress follow-up (2026-10-15): the owner reported attempt 3 displaying
22,822 fetched for at least ten minutes. The report previously persisted counts
only after an attempt ended and carried the failed attempt's counts and receipt
into its retry. A fresh owner-authorized Compose run reproduced the discrepancy:
the HTTP report remained at zero while its private prepared spool grew from
5,716 to 116,598 observations. PostgreSQL showed no blocked work. This proves
stale progress reporting in the fresh run, not the state of the owner's earlier
run on another runtime.

The operations manager now publishes current-attempt counts and a bounded phase
and activity timestamp. Core ingestion reports prepared observations and entry
to atomic commit; successful transport requests report activity during coverage
validation without exposing request parameters, credentials or record bodies.
Writes are throttled to five seconds except phase changes and terminal reports.
The report uses a separate pooled connection so its callback cannot wait on the
nested reserved synchronization connection. Retries clear counts and receipt
identity. Existing stored reports remain compatible; canonical commit,
checkpoint, withdrawal and partial-import policy remain unchanged.

Verification: **252 tests across five files** pass (31 operations, 12 Source
page, 108 core ingestion, 86 transport, 15 production synchronization), plus
typecheck and production build. The two new operations regressions failed before
the fix. Tests observe persisted progress from a second manager while collection
is held, verify that catalog writes have not occurred, exercise activity during
the second coverage walk, and prove retry reset and the UI save phase. Live
collection was explicitly requested by the owner and uses the local private
environment without printing credentials or listing payloads. It remains active;
no live complete reconciliation is claimed by this evidence.

## Owner-approved partial availability verification (2026-10-16)

The owner explicitly chose **Allow validated partial listings**. The recorded
[override](../../../docs/mvp-v2-progress.md#owner-override-partial-france-travail-availability-2026-10-15)
reconciles the former Source-wide hiding rule. Current validated observations
can support availability for 24 hours, including partial imports and recovery
of observed stale records. Missing and rejected records retain prior evidence.
No partial run advances complete reconciliation, checkpoint or withdrawals.

Canonical ingestion, lifecycle recovery, catalog list/detail, geographic search
and status now apply that rule together. Stored stale recovery requires approved
Source permission, an exact permitted official gateway, a current successful
stored check, no expiry/suppression and no local hide. Public reads independently
exclude the exact observation deadline and future timestamps. Fixture and LBA
freshness gates remain unchanged. Current partial availability produces degraded
coverage, never healthy complete coverage. The catalog warning and Source page
disclose that distinction.

The complete `pnpm test:owner-journey` gate passes: typecheck, production build,
**928 tests across 53 files**, three Chromium journeys, disposable Compose
startup/restart/private networking and credential exclusion. Chromium used
temporary user-local shared libraries because this environment lacks system
dependencies; no system package installation was required. Proof projects reset
their own database port bindings and remain isolated alongside the live stack.
The shell harness also verifies that a published proof database fails closed.
Independent review found no actionable issues. Owner confirmation of the actual
real-data/native-browser-zoom journey remains a separate ticket-31 requirement.

Latest owner follow-up (2026-10-16): the three-day live run restarted after
`FRANCE_TRAVAIL_DESTINATION_CHECK_FAILED`, discarding prepared successful checks.
Collection now covers yesterday between Europe/Paris midnights, including 23/25
hour daylight-saving days. The inclusive provider end query is locally treated
as exclusive, preserving fractional final seconds without importing next-day
midnight records. A fully collected publication window is complete incremental
evidence, with a completed day partition and no nationwide checkpoint/clock
advance or omission-based withdrawal. A successful day schedules the next Paris
calendar day; incomplete/failed runs retain bounded recovery.

Observation imports retain transient failed destination checks as pending and
suppress those listings instead of replaying the entire collection. The existing
active-check gate still admits only valid checked links. Pending failures retain
closed codes and recover after a later successful check. Other callers that do
not opt into observation imports retain their fail/rollback behavior. Focused
proof includes destination 503/429/network failures, suppression, replay,
recovery, calendar/DST boundaries, scoped completeness, unchanged full
reconciliation, SQL rollback and the existing 3,201-record journey.


### Synchronization speed and configurable link checks (2026-10-16)

The owner requested the largest synchronization speed gains and a parameter for
concurrent link checks. `FRANCE_TRAVAIL_LINK_CHECK_CONCURRENCY` accepts integers
1–16 and defaults to 4. Compose forwards it; startup rejects invalid settings with
a sanitized configuration error. France Travail passes it to the ingestion worker
limit and the per-run HTTPS socket pool. Generic ingestion retains its serial
default unless a caller explicitly supplies a limit.

The transport reuses native keep-alive connections only within the same checked
hostname and pinned IP, preserving certificate, DNS, redirect and timeout guards.
It honors short destination 429 cooldowns; longer or unsupported hints defer
further checks for that host during the run. Deferred checks remain pending and
their listings stay suppressed. Owned pools close after success, failure or cancel.

Ingestion reuses only successful, failure-free checks less than 24 hours old for
the same Source identity and exact approved URL. Reuse preserves the original
check timestamp. Expired, future, changed, invalid or pending evidence requires a
new active check. Publication locks and revalidates cached evidence inside the
write transaction, preventing an intervening invalidation from republishing it.
Concurrent checks retain serial spool writes and atomic publication/rollback.

A read-only benchmark checked the same 12 already approved live application URLs.
All 12 passed in both modes. Serial checks with separate connections took 2,529 ms
and 12 HTTPS connections; four pooled workers took 578 ms and four connections.
This small sample measures link checking only and does not predict complete-sync
duration. No provider payloads or credentials were recorded.

Verification passes: 320 focused ingestion/transport/operations/config tests, then
47 tests covering the final transport and France Travail configuration changes
(including the two added cases), plus 19 tests across the two catalog journeys,
readiness and PostGIS harness. The unique focused total is 341 tests across 11
files. Typecheck and the production Docker build pass. The database volume and
147 previously available listings are preserved. The rebuilt live app runs with
concurrency 4 and automatic scheduling enabled; the new previous-day collection
is advancing on attempt 1 without retries. A completed live-day receipt has not
yet been observed, so full collection duration and final publication are unclaimed.


### API timeout recovery (2026-10-16)

The owner reported `FRANCE_TRAVAIL_REQUEST_TIMEOUT`. The local stack was stopped
when inspected, and its persisted report still showed a running collection at
23,215 observations; no persisted timeout receipt was available for that run.
Code inspection and failing authored regressions identified a recovery defect:
the API transport stopped immediately at its ten-second deadline, leaving the
operations manager to replay the entire collection instead of retrying that page.

The transport now allows thirty seconds per request attempt and retries a timeout
at the same URL up to twice, with fresh authorization and abort controllers and
bounded backoff. This includes response-body timeouts. Previous pages and link
checks stay prepared during those retries. Cancellation still stops immediately,
and timeout/cancellation cleanup aborts the request and body. Exhausted timeout
retries stop the operation without whole-collection replay; uncommitted data stays
unpublished, the prior committed catalog/checkpoint is preserved, and scheduled
recovery retains its fifteen-minute cadence. Application-link concurrency and
its separate five-second transport deadline are unchanged.

Verification: all 148 focused transport, operations and synchronization tests pass,
along with typecheck and the production Docker build. Regressions cover recovery
on a later page without repeated link checks, exactly three timeout attempts,
exhaustion without whole-run retries or publication, body cancellation, revoked
approval before retry, cancellation during backoff, acceptance of a fifteen-second
response, and cleanup of timers/abort signals. Existing HTTP hint, permission,
rollback and scheduling tests remain green.


### Network recovery without whole-sync reset (2026-10-16)

The owner reported that `FRANCE_TRAVAIL_NETWORK_FAILED` reset synchronization.
The network path still escaped immediately from `fetch`, unlike timeout/HTTP
request retries, so operations repeated collection up to three times and cleared
attempt progress. The shared transport now retries a network failure at the same
request up to twice, using the existing bounded backoff and fresh authorization
checks. Successful earlier pages and destination checks stay prepared; API-page
recovery retains its authentication token. Request retry budgets are shared across
network, HTTP and timeout failures, avoiding multiplied retry loops.

Exhausted network retries stop the operation without another whole-sync attempt.
The failed report retains its nonzero completed-work counts; canonical state and
checkpoint remain unchanged. Cancellation, rate-limit cooldowns and fifteen-minute
scheduled recovery remain effective. A later manual/scheduled operation still
starts a new collection: durable resumption across a failed operation or process
restart is not implemented by this fix. The local stack was stopped when inspected;
its persisted report had 3,352 observations and no completed network-failure
receipt, so provider connectivity itself has not been diagnosed from that report.

Verification passes: 152 focused transport, operations and synchronization tests,
typecheck, the production Docker build, and backlog consistency. Regression proofs
cover same-page recovery with one token and no repeated destination checks,
nonzero progress while retrying and after exhaustion, exactly three bounded
request attempts with no whole-sync replay, reauthorization before retry, disabled
request retries, cancellation, sanitized failures and restart cooldown. Existing
HTTP hint, timeout, permission and publication rollback checks remain green.
