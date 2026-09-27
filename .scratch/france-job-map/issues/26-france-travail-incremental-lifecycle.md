# 26: France Travail incremental lifecycle

**What to build:** Keep France Travail Job Listings current through scheduled and manual incremental collection plus daily complete reconciliation. Job Seeker sees only listings whose lifecycle and freshness remain supported by successful Source evidence, while basic local status makes degradation visible and actionable.

**Blocked by:** 25/France Travail complete synchronization.

**Status:** ready-for-agent

- [ ] Scheduler catches a missed freshness deadline at startup, runs France Travail incremental collection from the committed checkpoint, and performs complete nationwide reconciliation at least every 24 hours while an advisory lock prevents concurrent jobs.
- [ ] Manual `Run now` and automatic scheduling use the same Source Ingestion interface, preserve idempotency, and report run identity, mode, checkpoint, timings, counts, partition coverage, retries, rate limits, completeness, commit result, and sanitized errors.
- [ ] Explicit Source closure, expiry, deletion, or absence from a successful complete view marks a Job Listing Withdrawn; partial or failed collection never proves withdrawal.
- [ ] France Travail Job Listings become Stale and disappear from visible catalog results after 24 hours without successful complete reconciliation; Source recovery may return validated listings to Available unless suppression forbids it.
- [ ] Withdrawal immediately removes body, contact, and public projection data while retaining only permitted minimal lifecycle tombstone evidence.
- [ ] System status shows last successful complete reconciliation, next freshness deadline, health, counts, last sanitized error, and `Run now`; persistent banner reports failed, degraded, or stale Source state.
- [ ] Three bounded retries use exponential backoff, jitter, and Source retry/rate-limit hints; exhaustion marks Source degraded without an infinite retry loop or damage to prior committed state.
- [ ] Module-interface tests, database integration tests, and a runnable owner journey prove incremental updates, complete-view withdrawals, failed-run preservation, stale hiding, recovery, status reporting, and concurrency protection.
