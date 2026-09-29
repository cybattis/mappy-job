# 28: La bonne alternance Source synchronization

**What to build:** Add approved La bonne alternance jobs (not recruiter leads) to the private catalog through its deep Adapter and daily full export. Keep the synthetic sample map usable without credentials; never treat this Source as a prerequisite for it.

**Blocked by:** 23/Local runtime foundation, 24/Fixture Source through trustworthy catalog. Independent of France Travail availability.

**Status:** ready-for-agent (post-MVP; owner terms acceptance and API key required before any live call)

- [ ] Require explicit owner acceptance of an identifiable current terms version and approved permitted domains, operations, attribution, retention, and non-commercial use before any network request. Keep API key server-side; fail closed on missing or changed terms.
- [ ] Adapter fetches the jobs export after 03:00 Europe/Paris, follows only an approved signed export URL without leaking the key, parses `jobs` only, retains Upstream Publisher and its stable ID, and emits Source-neutral observations plus complete-view evidence. Search-result caps must not masquerade as complete export coverage.
- [ ] Handle quota/rate-limit, expired export URL, partial download, malformed records, and unstable identities; incomplete runs preserve committed checkpoint and existing listings and prove no absence withdrawals. Replays remain idempotent.
- [ ] Commit a successful export atomically for this Source only; reconcile withdrawn IDs, calculate freshness from export `lastUpdate` (Stale after 36 hours), and retain only permitted evidence. Avoid claiming application links valid until issue 34 validates them.
- [ ] Shared Adapter contract tests, sanitized offline export fixtures, database tests, and an owner journey prove full sync, replay, incomplete-run safety, attribution, publisher provenance, freshness, and independence from France Travail failure.

**Scope:** [spec: Sources](../spec.md#sources), [Ingestion](../spec.md#ingestion), [Synchronization and Lifecycle](../spec.md#synchronization-and-lifecycle). Decision tickets 01, 04, 05, 08, 17. Deferred by revised [MVP acceptance gates](13-mvp-acceptance-gates.md).
