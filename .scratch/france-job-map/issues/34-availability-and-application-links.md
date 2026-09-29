# 34: Listing availability and application-link safety

**What to build:** Promote real listings to Available only on supported Source and application-destination evidence; withdraw or suppress them without turning job validity checks into an MVP v1 gate.

**Blocked by:** 24/Fixture Source through trustworthy catalog; 25/France Travail complete synchronization or 28/La bonne alternance Source synchronization for live exercise. Builds on the URL validator from issue 24.

**Status:** ready-for-agent (post-MVP)

- [ ] Wire bounded safe destination-check results into persisted Application Destination state and atomic Job Listing lifecycle. Validate at ingest and daily; at click/detail time never expose a stale or unsafe link. URL-shape safety is required regardless of remote probe results.
- [ ] Apply Suppressed > Withdrawn > Stale > Available. Explicit close/delete, expiry, or absence from successful complete Source view withdraws listing; incomplete view cannot prove absence. Keep Source-specific deadlines (France Travail 24 hours since complete reconciliation; La bonne alternance 36 hours since export `lastUpdate`).
- [ ] Suppress malformed/unsafe URLs, HTTP 404/410, blocked hosts, and redirects beyond approved domains immediately. Retry timeout, rate-limit, and 5xx; suppress after three failures over at least 24 hours. Auto suppression clears only after two successes at least one hour apart; local suppression needs owner clearance.
- [ ] Upon withdrawal immediately remove public body/contact/projection while retaining minimal tombstone for 90 days. Reappearance with same Source ID may become Available after validation unless local suppression remains; no date/link checks on synthetic demo jobs.
- [ ] Tests cover unsafe redirects/DNS protections already in issue 24 plus persisted check outcomes, race at click, clock boundaries, retries/recovery, incomplete runs, expiry, reappearance, purge, and 90-day retention. Owner journey confirms factual `Source reports available`, never verified-job claims.

**Scope:** [spec: Synchronization and Lifecycle](../spec.md#synchronization-and-lifecycle), [Trust and Local Corrections](../spec.md#trust-and-local-corrections); decision tickets 08, 12, 17. France Travail scheduling/withdrawal overlaps issue 26; this issue supplies shared link and state transitions across Sources.
