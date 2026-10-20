# Backlog

This is the entry point for remaining post-MVP implementation work. Each linked
issue owns its status, acceptance checklist, dependencies, and completion evidence.
Resolved decision tickets 01–22 describe agreed rules; they do not prove that the
implementation is complete. The synthetic map was the MVP v1 journey; the current
app opens Job catalog.

Run `pnpm backlog` for the current view directly from issue files. Run
`pnpm backlog:update` after changing a ticket to refresh this document, then
`pnpm backlog:check` to detect a stale index or inconsistent completion claims.
Only mark an acceptance criterion checked after verifying the whole criterion;
record the evidence in the ticket. Close a ticket with `Status: resolved` only
when every criterion passes. Partial code and historical comments are not closure.
`ready-for-agent` describes triage readiness; the listed dependencies still apply.

## Current implementation

Job catalog is the home page. Sample atlas and Offline fixture preview are removed
from navigation. A compact status badge opens System status, which holds detailed
Source warnings, lifecycle counts and location-resolution status. Map navigation
is bounded around France, switching to a supported overseas region when its
listing is selected. The moon button switches between light and dark themes;
the browser remembers the choice and otherwise follows system appearance.

The first post-MVP slice, issues 23–27, is complete: local runtime, trustworthy
catalog, France Travail complete and incremental synchronization, lifecycle
recovery, Source status, and the repeatable owner journey. Verification uses
authored Source responses; no live nationwide synchronization is claimed.

France Travail status and controls now have a dedicated page. Synchronization
currently fetches only listings published yesterday in Europe/Paris. Manual, CLI
and scheduled runs use fixed midnight boundaries, including daylight-saving
changes. A fully collected day is complete for that bounded scope; it never
withdraws omitted listings or advances nationwide reconciliation. Completed days
wait until the next calendar day before automatic collection runs again. An
application-link timeout, 429 or 5xx now leaves that listing pending/suppressed
instead of aborting and replaying the entire batch. MapLibre's worker
is bundled explicitly so production maps can render tiles instead of a flat color.
Synchronization
accepts valid terminal HTTP 206 pages and headerless empty HTTP 204 responses;
specific safe failure reasons replace generic errors when evidence is available.
Owner-authorized one-record count discrepancies and accumulated partition gaps
save validated observations as partial imports, without withdrawals or
checkpoint/freshness advancement.
Validated partial France Travail observations remain searchable for 24 hours
with checked application links and an incomplete-coverage warning. Missing and
rejected listings are not refreshed; full reconciliation remains separate.
Short HTTP rate limits, API timeouts and network failures retry the affected request, preserving
prepared work. API requests have a bounded 30-second deadline and at most two
retries; exhausted HTTP, timeout or network retries defer or fail without replaying the
whole collection.
Malformed France Travail records are quarantined without discarding valid
observations; rejected payloads are not stored or published.
Running synchronization reports current-attempt counts, collection/save phase
and the last observed activity time; retries reset counts and receipt identity.

Application-link checks now run in parallel, defaulting to four workers. Configure
`FRANCE_TRAVAIL_LINK_CHECK_CONCURRENCY` from 1 to 16 and recreate the app service.
Each run reuses bounded, hostname/IP-pinned HTTPS connections. Fresh successful
checks for the same Source listing and exact approved URL are reused without
refreshing their original timestamps; expired, changed or failed evidence is checked
again. Cached evidence is revalidated before publication. A 12-link live sample
passed every check and took 2.529 seconds with serial, separate connections versus
0.578 seconds with four pooled workers (12 versus four HTTPS connections). This
measures destination checking only, not a complete synchronization.

The most recent full `pnpm test:owner-journey` run passed typecheck, production
build, 1,043 tests across 59 files, all four Chromium journeys, disposable Compose
startup/restart/private networking and credential exclusion. The CLI collection
regression now verifies bounded same-page network retries without replaying the
first page. See the [real search journey](docs/real-search-journey.md) and
[owner runtime guide](docs/first-slice-owner-journey.md).

The live 2026-10-16 previous-day run committed 38,857 validated observations in
one attempt, without quarantines, withdrawals or whole-run retries. Coverage
remains incomplete; nationwide reconciliation and its checkpoint remain
unchanged. After publication the catalog contains 37,926 Available and 1,081
Suppressed listings, including the earlier bounded import. Automatic scheduling
remains enabled.

Read-only live Chromium checks confirm 100 distinct real opportunities across
two pages, card/marker synchronization, checked official application links,
Source/geography detail, explicit pan behavior and usable 390 px layout/focus.
An IGN network error produced the expected warning while the catalog remained
usable. The owner explicitly confirmed all applicable real-data journeys and
actual 200% browser zoom on 2026-10-16. Tickets 29–31 are resolved; all their
acceptance criteria are checked with current evidence.

Remaining implementation is tracked in deferred issue 28. Issue 28 has
offline La bonne alternance groundwork; production synchronization is deferred
by the owner and excluded from Tickets 36 and 37's current acceptance.
Geography, real search/map interaction, ranking and grouping are verified in
issues 29–33. Trust controls, private corrections, System status and verified
backup/recovery are implemented and deployed. Tickets 34–35 are resolved with
explicit owner acceptance. Ticket 36 is resolved under the owner's revised scope;
La bonne alternance production controls remain future Ticket 28 work.
Ticket 37 is resolved: the owner accepted MVP performance at a revised 350,000-row
scale, requested wrap-up and confirmed native 200% browser zoom on 2026-10-20.
The current-code 501,000-row search recheck and final 1,043-test/four-browser
owner gate are recorded in the [acceptance report](docs/full-discovery-acceptance.md). See the [local runbook](docs/local-operations.md).

## Remaining work

<!-- backlog:start -->
1 open issues; 5 unchecked acceptance criteria; 14 closed issues.

Counts reflect recorded acceptance, not a fresh implementation audit. Follow each issue link for all remaining criteria and verification gaps.

### In progress

None.

### Pending

| Issue | Status | Unchecked / total | Dependencies |
| --- | --- | --- | --- |
| [28: La bonne alternance Source synchronization](.scratch/france-job-map/issues/28-la-bonne-alternance-source-sync.md) | needs-info (deferred by owner; outside current MVP acceptance; resume only on owner request); offline groundwork only, no production synchronization | 5 / 5 | 23/Local runtime foundation, 24/Fixture Source through trustworthy catalog. Independent of France Travail availability. |

### Closed

| Issue | Status | Unchecked / total | Dependencies |
| --- | --- | --- | --- |
| [23: Local runtime foundation](.scratch/france-job-map/issues/23-local-runtime-foundation.md) | resolved | 0 / 7 | None (can start immediately). |
| [24: Fixture Source through trustworthy catalog](.scratch/france-job-map/issues/24-fixture-source-through-trustworthy-catalog.md) | resolved | 0 / 7 | 23/Local runtime foundation. |
| [25: France Travail complete synchronization](.scratch/france-job-map/issues/25-france-travail-complete-synchronization.md) | resolved; complete synchronization and trustworthy catalog journey verified with sanitized replay | 0 / 7 | 24/Fixture Source through trustworthy catalog. |
| [26: France Travail incremental lifecycle](.scratch/france-job-map/issues/26-france-travail-incremental-lifecycle.md) | resolved; owner-approved partial availability and lifecycle verified | 0 / 8 | 25/France Travail complete synchronization. |
| [27: First-slice owner journey verification](.scratch/france-job-map/issues/27-first-slice-owner-journey-verification.md) | resolved; repeatable combined owner journey and all required gates pass | 0 / 7 | 26/France Travail incremental lifecycle. |
| [29: France geography reference and location resolution](.scratch/france-job-map/issues/29-geography-reference-and-geocoding.md) | resolved | 0 / 6 | 24/Fixture Source through trustworthy catalog. Issue 30 consumes the resulting location claims. |
| [30: Real catalog search, filters, and geographic results](.scratch/france-job-map/issues/30-real-search-and-facets.md) | resolved | 0 / 6 | 24/Fixture Source through trustworthy catalog, 29/France geography reference and location resolution. Live Source population can follow 25 and 28 independently. |
| [31: Real search and map interaction](.scratch/france-job-map/issues/31-search-map-ui.md) | resolved | 0 / 7 | 30/Real catalog search, filters, and geographic results; 32/Deterministic ranking for sort controls; 33/Grouping for grouped markers and review drawer. |
| [32: Deterministic result ranking](.scratch/france-job-map/issues/32-deterministic-result-ranking.md) | resolved | 0 / 6 | 30/Real catalog search, filters, and geographic results; 33/Opportunity grouping for group recency. |
| [33: Opportunity grouping and duplicate review](.scratch/france-job-map/issues/33-opportunity-grouping-and-review.md) | resolved | 0 / 5 | 24/Fixture Source through trustworthy catalog. Test cross-Source grouping after 25 and 28; issue 30 consumes group membership. |
| [34: Listing availability and application-link safety](.scratch/france-job-map/issues/34-availability-and-application-links.md) | resolved | 0 / 5 | 24/Fixture Source through trustworthy catalog; 25/France Travail complete synchronization or 28/La bonne alternance Source synchronization for live exercise. Builds on the URL validator from issue 24. |
| [35: Provenance, detail, and private local corrections](.scratch/france-job-map/issues/35-provenance-and-local-corrections.md) | resolved | 0 / 6 | 24/Fixture Source through trustworthy catalog, 33/Opportunity grouping and duplicate review, 34/Listing availability and application-link safety. |
| [36: Local Source operations, backup restore, and recovery](.scratch/france-job-map/issues/36-local-operations-and-recovery.md) | resolved | 0 / 6 | 23/Local runtime foundation, 24/Fixture Source through trustworthy catalog; current live Source controls integrate 25 and 26. Ticket 28 is deferred and is not an acceptance dependency. |
| [37: Post-MVP real-discovery acceptance and performance](.scratch/france-job-map/issues/37-full-discovery-acceptance.md) | resolved (owner-accepted MVP scope, 2026-10-20) | 0 / 5 | 25-26/France Travail, 29-36/real geography, search/map, ranking, grouping, lifecycle, trust, and operations. Ticket 28 is deferred and is not an acceptance dependency. |
<!-- backlog:end -->

## Scope map

| Area | Implementation issues | Design / acceptance anchors |
| --- | --- | --- |
| Live Source permissions, credentials, safe contracts, ingestion, catalog and first real journey | [23](.scratch/france-job-map/issues/23-local-runtime-foundation.md), [24](.scratch/france-job-map/issues/24-fixture-source-through-trustworthy-catalog.md), [25](.scratch/france-job-map/issues/25-france-travail-complete-synchronization.md), [27](.scratch/france-job-map/issues/27-first-slice-owner-journey-verification.md), [28](.scratch/france-job-map/issues/28-la-bonne-alternance-source-sync.md) | [Sources](.scratch/france-job-map/spec.md#sources), [Ingestion](.scratch/france-job-map/spec.md#ingestion), [Data](.scratch/france-job-map/spec.md#canonical-data-contract) |
| Incremental/daily sync, completeness, checkpoint, freshness, withdrawal, expiration and job/application-link checks | [26](.scratch/france-job-map/issues/26-france-travail-incremental-lifecycle.md), [28](.scratch/france-job-map/issues/28-la-bonne-alternance-source-sync.md), [34](.scratch/france-job-map/issues/34-availability-and-application-links.md) | [Lifecycle](.scratch/france-job-map/spec.md#synchronization-and-lifecycle) |
| France reference locations, geocoding, precision, radius, remote/broad matching | [29](.scratch/france-job-map/issues/29-geography-reference-and-geocoding.md), [30](.scratch/france-job-map/issues/30-real-search-and-facets.md) | [Geography](.scratch/france-job-map/spec.md#geography) |
| Search, facets, ROME, full-text, paging, map controls, clustering, outage and sorted results | [30](.scratch/france-job-map/issues/30-real-search-and-facets.md), [31](.scratch/france-job-map/issues/31-search-map-ui.md), [32](.scratch/france-job-map/issues/32-deterministic-result-ranking.md) | [Search](.scratch/france-job-map/spec.md#search-and-filters), [Interaction](.scratch/france-job-map/spec.md#search-and-map-interaction), [Ranking](.scratch/france-job-map/spec.md#ranking) |
| Cross-Source grouping, Possible Duplicate review, retained source evidence, local override | [33](.scratch/france-job-map/issues/33-opportunity-grouping-and-review.md), [35](.scratch/france-job-map/issues/35-provenance-and-local-corrections.md) | [Grouping](.scratch/france-job-map/spec.md#grouping-and-deduplication), [Trust](.scratch/france-job-map/spec.md#trust-and-local-corrections) |
| Detail, attribution, safe Apply, local Hide/Correct, About the data | [24](.scratch/france-job-map/issues/24-fixture-source-through-trustworthy-catalog.md), [34](.scratch/france-job-map/issues/34-availability-and-application-links.md), [35](.scratch/france-job-map/issues/35-provenance-and-local-corrections.md) | [Trust](.scratch/france-job-map/spec.md#trust-and-local-corrections), [Data](.scratch/france-job-map/spec.md#canonical-data-contract) |
| Status, scheduler, owner maintenance, sanitization, backup/restore, restart, runbook | [23](.scratch/france-job-map/issues/23-local-runtime-foundation.md), [26](.scratch/france-job-map/issues/26-france-travail-incremental-lifecycle.md), [36](.scratch/france-job-map/issues/36-local-operations-and-recovery.md) | [Runtime](.scratch/france-job-map/spec.md#runtime-architecture), [Operations](.scratch/france-job-map/spec.md#local-operations) |
| Full-discovery evidence: five real searches, 500k-row load, link/freshness/duplicate quality, restore and owner signoff | [27](.scratch/france-job-map/issues/27-first-slice-owner-journey-verification.md), [37](.scratch/france-job-map/issues/37-full-discovery-acceptance.md) | [MVP gates](.scratch/france-job-map/issues/13-mvp-acceptance-gates.md), [post-MVP acceptance](.scratch/france-job-map/issues/37-full-discovery-acceptance.md) |

Not backlog items: public or LAN service, accounts/saved jobs/alerts, recruiter/admin/moderation workflows, in-product applications, monetization, scraping, countries outside specified France territory, commute/transit routing, salary filtering, persistent raw Source archives, or LinkedIn/Indeed/Welcome to the Jungle ingestion without written permission. These remain [non-goals](.scratch/france-job-map/spec.md#non-goals), not merely postponed MVP features. Owner must resolve any change to these boundaries before implementation.
