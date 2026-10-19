# 28: La bonne alternance Source synchronization

**What to build:** Add approved La bonne alternance jobs (not recruiter leads) to the private catalog through its deep Adapter and daily full export. Keep the synthetic sample map usable without credentials; never treat this Source as a prerequisite for it.

**Blocked by:** 23/Local runtime foundation, 24/Fixture Source through trustworthy catalog. Independent of France Travail availability.

**Status:** needs-info (deferred by owner; outside current MVP acceptance; resume only on owner request); offline groundwork only, no production synchronization

## Owner deferral (2026-10-19)

The owner postponed La bonne alternance production integration and explicitly
removed Ticket 28 from Tickets 36 and 37's current acceptance requirements. Keep this
ticket open for later work; its five production criteria remain unchecked.
Existing offline groundwork and stored-data safeguards remain in place. This
deferral does not claim production synchronization or authorize additional hosts.

- [ ] Require explicit Source approval and approved permitted domains, operations, attribution, retention, and non-commercial use before any network request. Keep the API key server-side; accepted terms versions remain informational under the recorded owner override.
- [ ] Adapter fetches the jobs export after 03:00 Europe/Paris, follows only an approved signed export URL without leaking the key, parses `jobs` only, retains Upstream Publisher and its stable ID, and emits Source-neutral observations plus complete-view evidence. Search-result caps must not masquerade as complete export coverage.
- [ ] Handle quota/rate-limit, expired export URL, partial download, malformed records, and unstable identities; incomplete runs preserve committed checkpoint and existing listings and prove no absence withdrawals. Replays remain idempotent.
- [ ] Commit a successful export atomically for this Source only; reconcile withdrawn IDs, calculate freshness from export `lastUpdate` (Stale after 36 hours), and retain only permitted evidence. Avoid claiming application links valid until issue 34 validates them.
- [ ] Shared Adapter contract tests, sanitized offline export fixtures, database tests, and an owner journey prove full sync, replay, incomplete-run safety, attribution, publisher provenance, freshness, and independence from France Travail failure.

## Current evidence (2026-10-01)

- [Offline export adapter](../../../src/modules/source-ingestion/lba-export-adapter.ts) excludes `recruteurs_lba` leads, preserves publisher and composite partner identity, rejects identities over 512 characters, preserves geopoint precision and enforces export freshness (36 hours; five-minute future clock skew). Parsed arrays alone remain incomplete.
- [Incremental JSON-array parser](../../../src/modules/source-ingestion/parse-json-array.ts) caps total bytes at 256 MiB, elements at 512 KiB, records at 250,000 and depth at 64. Complete evidence requires same `VerifiedJsonArrayStream`, injected official-export HTTP 200 JSON identity provenance, exact declared uncompressed `Content-Length`, closing bracket and EOF. This is offline trusted-transport evidence, not production downloader or publisher-wide completeness guarantee.
- [Generic ingestion](../../../src/modules/source-ingestion/ingest-source.ts) can atomically commit an injected attested LBA row with stable composite identity, pending destinations and Source-local withdrawals; [database tests](../../../src/modules/source-ingestion/ingest-source.test.ts) cover this groundwork. Separate [staging](../../../src/modules/source-ingestion/stage-source-run.ts) remains bounded ID/hash-only, not finalization.
- No LBA runtime downloader, signed-URL/key handling, 03:00 Paris scheduler, live quota/expired-URL recovery, full export canonical replay or owner journey. Offline safety tests cannot close these production criteria. Available promotion/destination validation remains issue 34 scope.
- [Permission gate](../../../src/modules/source-ingestion/permission.ts) checks minimum registry/domain/operation approval but ignores accepted terms version. Required owner acceptance/change detection is absent; key configuration is server-side groundwork, not proof of secure production transport.

## Contract constraints

Pinned [SDK route](https://raw.githubusercontent.com/mission-apprentissage/api-apprentissage/2b51e7bf2240274a26ee42cb497078668c3347e4/sdk/src/docs/routes/jobsExport/jobsExport.route.doc.ts) documents daily 03:00 Europe/Paris export, 2 calls/minute/consumer, and postings **plus unsolicited-application companies**. [Model](https://github.com/mission-apprentissage/api-apprentissage/blob/2b51e7bf2240274a26ee42cb497078668c3347e4/sdk/src/models/job/job.export.model.openapi.ts) returns `{url,lastUpdate}`. [API route](https://github.com/mission-apprentissage/api-apprentissage/blob/2b51e7bf2240274a26ee42cb497078668c3347e4/server/src/server/routes/job/job.routes.ts) is API-key-protected `GET /job/v1/export`, forwards `/v3/jobs/export`; URL expires after two minutes. [Producer](https://github.com/mission-apprentissage/labonnealternance/blob/a786bd6456885069b6547e8626933ddd3df94743/server/src/jobs/partenaire-export/export-jobs-to-s3-v2.ts) writes one JSON array of offers and leads, **not `jobs[]`**; [labels](https://github.com/mission-apprentissage/labonnealternance/blob/a786bd6456885069b6547e8626933ddd3df94743/shared/src/constants/lbaitem.ts) distinguish `recruteurs_lba` and `offres_emploi_lba`. Historical 2026-09-30 contract findings retained, not re-fetched during this audit; checklist jobs-only intent stays unchanged.

## Verification / next gaps

Offline LBA adapter/parser/staging tests pass. Full `npm test`: 557 passed, 1 generic checkpoint failure (see [issue 25](25-france-travail-complete-synchronization.md#verification)); typecheck/build and foundation/fixture journey pass. No live Source calls. All original LBA acceptance boxes remain incomplete.

Next: reviewed terms gate, authorized export transport, complete-sync integration/freshness/replay/withdrawal proof and independent LBA owner journey.

**Scope:** [spec: Sources](../spec.md#sources), [Ingestion](../spec.md#ingestion), [Synchronization and Lifecycle](../spec.md#synchronization-and-lifecycle). Decision tickets 01, 04, 05, 08, 17. Deferred by revised [MVP acceptance gates](13-mvp-acceptance-gates.md).

## Applicable owner policy (2026-10-17)

The root progress document’s owner override supersedes the historical custom-terms
acceptance/change-detection gap above. Missing or changed terms metadata alone is
not an authorization blocker. Explicit Source approval, exact data/authentication
authorities, positive destination rules and the remaining production transport,
export, quota and completeness criteria still apply. This policy reconciliation
checks no acceptance box and makes no production LBA synchronization claim.
