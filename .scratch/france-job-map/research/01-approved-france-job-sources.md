# Approved France Job Sources

Research date: 2026-09-26

## Decision

Use two documented, nationwide government APIs for MVP ingestion:

1. **France Travail API Offres d'emploi** as broad primary Source.
2. **La bonne alternance API** as narrower second Source for apprenticeship and professional-training contracts.

Both explicitly support third-party job-search products. They do not justify scraping their websites. France Travail carries a specific database license with strict display, synchronization, attribution, and stale-data rules. La bonne alternance supports user-facing white-label display and a complete daily export, but its CGU prohibit commercializing received data and onward communication outside legally permitted cases. Treat La bonne alternance as approved for a free, user-facing MVP; get written confirmation before any paid, ad-funded, lead-sale, or raw-feed use.

This pair meets the literal requirement for two nationwide Sources, but not a fully independent broad-market portfolio: La bonne alternance is limited to alternance and includes France Travail listings among its inputs. Deduplicate by upstream Source and upstream listing ID. Seek a third direct Source before claiming broad independent coverage.

## Approval matrix

| Channel | Coverage | Access | Quota | Freshness | Reuse and attribution | Application destination | Decision |
|---|---|---|---|---|---|---|---|
| France Travail API Offres d'emploi | Current listings across France from France Travail plus partners that consented to API diffusion | Free account, application registration, OAuth 2 client credentials; scopes `api_offresdemploiv2` and `o2dsoffre` | 10 calls/second in current data.gouv.fr catalog; 150 listings/response and result index ceiling 3,149 | API describes active listings in real time; license requires synchronization at least every 24 hours | Specific France Travail database license; show `France Travail`, last update date, license link; preserve dates, full listing content, and logo; publish transformation method; no fee to Job Seekers or sale of listings | `origineOffre.urlOrigine` always points to France Travail; partner listings also expose partner URL; `contact.urlPostulation` can point to partner form | **Approved, primary** |
| La bonne alternance API `/job/v1/*` | Apprenticeship/professionalization opportunities across France from La bonne alternance, France Travail, and partners | Free account and Bearer API key; sandbox and production keys | Search 60/min; detail 120/min; export 2/min, per key | Search described as real time; full export rebuilt daily at 03:00 Europe/Paris | OpenAPI names Licence Ouverte 2.0, but service CGU additionally prohibit commercialization and unauthorized onward communication; show DGEFP/La bonne alternance, update date, and upstream `partner_label` | Required `apply.url` redirects to application form; optional `recipient_id` enables API/widget application | **Approved for free MVP, narrow scope** |
| France Travail listings widget / WordPress plugin | Same France Travail portfolio | Documented embed/plugin | Not stated | Same underlying API | Same specific France Travail license | Source-controlled flow | **Permitted display fallback; not suitable for custom synchronized map/list ingestion** |
| La bonne alternance search/application widgets | Alternance opportunities | Free iframe; mandatory `caller` identifies integrator | Not stated | Source-controlled | Official docs explicitly permit exposure; identify caller | Dedicated application widget requires compatible listing/contact | **Permitted display fallback; not suitable for canonical ingestion** |
| Choisir le service public website | Nationwide public-service jobs | Public website only; no current official listing API/feed found | None documented | Live website | Site footer licenses site text under Licence Ouverte 2.0, but legal terms frame use as viewing/applying; no explicit bulk listing extraction channel or database terms found | Website/application account flow | **Not approved for extraction; request official feed/API permission** |
| Les emplois de l'inclusion API | Inclusion-employer structures and positions | Restricted API; access route in official docs | Not stated | Position creation/modification/open status available | No reuse license stated in current data.gouv.fr service record | Specialized eligibility/application workflow | **Not MVP-approved; request access and written display/reuse terms first** |

## 1. France Travail API Offres d'emploi

### Why it qualifies

France Travail's current catalog says the API returns, in real time, active Job Listings collected by France Travail plus partner listings whose publishers consented to API availability. It explicitly invites public or private digital job-search services to expose the listings on websites or apps. Current docs were modified 2026-03-20. Sources: [France Travail catalog metadata](https://francetravail.io/api-peio/v2/pages/page?slug=produits-partages/catalogue/offres-emploi), [certified data.gouv.fr API record](https://www.data.gouv.fr/api/1/dataservices/api-offres-demploi/).

Nationwide retrieval is possible because geography filters are optional and include commune, department, region, and country/continent. Search supports free text, ROME, contract type, publication recency, location/radius, and many other filters. Source: [France Travail machine-readable catalog documentation](https://francetravail.io/api-peio/v2/pages/page?slug=produits-partages/catalogue/offres-emploi).

### Access and quota

- Create a francetravail.io account and application, associate API, then use issued client ID and secret with OAuth 2 `client_credentials`; required scopes are `api_offresdemploiv2` and `o2dsoffre`. Source: [France Travail catalog metadata](https://francetravail.io/api-peio/v2/pages/page?slug=produits-partages/catalogue/offres-emploi).
- Production endpoint: `GET https://api.francetravail.io/partenaire/offresdemploi/v2/offres/search`; detail endpoint: `GET https://api.francetravail.io/partenaire/offresdemploi/v2/offres/{offerId}`. Source: [France Travail machine-readable catalog documentation](https://francetravail.io/api-peio/v2/pages/page?slug=produits-partages/catalogue/offres-emploi).
- Current certified data.gouv.fr metadata states **10 calls/second**. Source: [data.gouv.fr API record](https://www.data.gouv.fr/api/1/dataservices/api-offres-demploi/).
- `range` returns at most 150 listings per request; first index cannot exceed 3,000 and last cannot exceed 3,149. Large nationwide queries therefore need stable partitioning by geography/date/other filters plus ID deduplication; a single unfiltered walk is incomplete. Source: [France Travail machine-readable catalog documentation](https://francetravail.io/api-peio/v2/pages/page?slug=produits-partages/catalogue/offres-emploi).

### Reuse and display obligations

France Travail publishes a dedicated license, not Licence Ouverte 2.0, for this listing database. It grants free, non-exclusive worldwide extraction, reproduction, adaptation, integration, and public distribution rights, including substantial or total extraction, subject to its conditions. Source: [France Travail listing-database license](https://francetravail.io/api-peio/v2/pages/page?slug=produits-partages/documentation/conditions-dutilisation-api/licence-offres-emploi).

Required product behavior:

- Put **France Travail**, source data's last-update date, and a link to the specific license where Job Seekers can easily reach them.
- Publish a file describing every transformation or the algorithm used to transform data.
- Preserve each listing's original publication/update date.
- Refresh continuously and call API at least once every 24 hours; create, update, and remove local listings as Source does.
- Show complete API-provided content, including logo, for each listing. A compact result card should lead to a complete detail representation rather than becoming only retained representation.
- Do not charge Job Seekers directly or indirectly for placement; do not sell listings.
- Do not sublicense database or let users extract/exploit raw content. Public search/display is licensed; raw API/feed onward access is not.
- Keep personal-data processing tied to job matching, data-minimized, secured, and stored in EU or equivalent-protection territory.
- If retaining removed listings for analytics, first anonymize fields enumerated by license, including employer/contact names and URLs, application/contact URLs, telephone data, and work-location postal/INSEE/commune fields.
- Monitor license changes: France Travail can publish new version; absent express refusal within 15 calendar days after notice, it becomes accepted. Access can be suspended for breach and license ends after 12 consecutive months without API calls.

Source for all obligations: [France Travail listing-database license](https://francetravail.io/api-peio/v2/pages/page?slug=produits-partages/documentation/conditions-dutilisation-api/licence-offres-emploi).

### Freshness and availability rule

Use API's active-set semantics, not local expiry guesses. A France Travail Job Listing is Available only when returned by most recent successful partition sweep and still has application destination. Schedule full partition sweep within 24 hours, with faster incremental searches by `minCreationDate`/`maxCreationDate` or `publieeDepuis`; reconcile deletions against full sweep. API fields include `dateCreation` and `dateActualisation`. Sources: [France Travail catalog](https://francetravail.io/api-peio/v2/pages/page?slug=produits-partages/catalogue/offres-emploi), [France Travail license, Article 5.2](https://francetravail.io/api-peio/v2/pages/page?slug=produits-partages/documentation/conditions-dutilisation-api/licence-offres-emploi).

### Application-link handling

Detail responses expose:

- `origineOffre.urlOrigine`: URL on France Travail;
- `origineOffre.partenaires[].url`: original partner listing URL;
- `contact.urlPostulation`: partner application form when supplied;
- contact redirects through France Travail when direct email is masked.

Retain all Source links when deduplicating. Prefer `contact.urlPostulation` for Apply when present, otherwise partner URL, otherwise France Travail `urlOrigine`. France Travail license says listings lacking direct employer contact redirect to France Travail or partner site. Neither API docs nor license guarantee no account wall on every partner destination, so test destination policy separately and reject/flag links requiring account creation if MVP requires account-free outbound application. Sources: [France Travail response documentation](https://francetravail.io/api-peio/v2/pages/page?slug=produits-partages/catalogue/offres-emploi), [France Travail listing-database license](https://francetravail.io/api-peio/v2/pages/page?slug=produits-partages/documentation/conditions-dutilisation-api/licence-offres-emploi).

## 2. La bonne alternance API

### Why it qualifies

Official docs describe free, real-time access to apprenticeship opportunities across France and explicitly say integrators may offer them to users in white-label form. Search without longitude/latitude covers all France. Returned listings come from La bonne alternance collection, France Travail, partner API publication, and partner-specific feeds. Sources: [La bonne alternance OpenAPI](https://api.apprentissage.beta.gouv.fr/api/swagger.json?lang=fr), [certified data.gouv.fr API record](https://www.data.gouv.fr/api/1/dataservices/api-la-bonne-alternance/).

API also returns `recruiters`: businesses predicted likely to hire but without a published listing. These are spontaneous-application leads, not Job Listings under project language. Exclude them from listing count, availability, and map markers unless domain model later adds separate concept. Source: [La bonne alternance OpenAPI](https://api.apprentissage.beta.gouv.fr/api/swagger.json?lang=fr).

### Access and quotas

- Create account/API key. Same base URL serves sandbox and production; key type selects environment. Use Bearer key in `Authorization`. Sandbox write permissions are automatic; production write permissions require support approval. Read-only search/detail/export need normal API key. Source: [OpenAPI introduction and security scheme](https://api.apprentissage.beta.gouv.fr/api/swagger.json?lang=fr).
- Search `GET /api/job/v1/search`: 60 calls/minute/key. Detail `GET /api/job/v1/offer/{id}`: 120 calls/minute/key. Full export `GET /api/job/v1/export`: 2 calls/minute/key. Source: [OpenAPI paths](https://api.apprentissage.beta.gouv.fr/api/swagger.json?lang=fr).
- Responses expose `x-ratelimit-limit`, `x-ratelimit-remaining`, `x-ratelimit-reset`, and `retry-after`; HTTP 429 requires waiting `retry-after`. Source: [OpenAPI introduction](https://api.apprentissage.beta.gouv.fr/api/swagger.json?lang=fr).
- Search caps results at 150 per Source and cannot return every matching listing. Use full export for ingestion; it exposes all offers plus recruiters through a signed JSON URL valid for two minutes. Source: [OpenAPI search and export paths](https://api.apprentissage.beta.gouv.fr/api/swagger.json?lang=fr).

### Reuse, attribution, and commercial limit

OpenAPI declares `Etalab-2.0`, whose baseline permits reproduction, adaptation, redistribution, publication, and commercial use if Source and last-update date are credited. Sources: [La bonne alternance OpenAPI](https://api.apprentissage.beta.gouv.fr/api/swagger.json?lang=fr), [Licence Ouverte 2.0 text](https://raw.githubusercontent.com/etalab/licence-ouverte/master/LO.md).

Account CGU add stricter service promises: keep token secret; do not commercialize received data; do not communicate them to third parties outside cases allowed by law. At same time, endpoint docs specifically authorize proposing opportunities to users free in white-label form. Conservative operating rule: display listings to Job Seekers through documented search use; never sell, resyndicate, or expose raw export/API data; obtain written DGEFP confirmation before monetization. Source: [La bonne alternance CGU](https://api.apprentissage.beta.gouv.fr/fr/cgu), [OpenAPI search description](https://api.apprentissage.beta.gouv.fr/api/swagger.json?lang=fr).

Attribute **DGEFP / La bonne alternance**, last export update, and link to Licence Ouverte 2.0. Also retain and display upstream `identifier.partner_label`; attribution avoids presenting partner listings as La bonne alternance originals. Source and date attribution comes from [Licence Ouverte 2.0](https://raw.githubusercontent.com/etalab/licence-ouverte/master/LO.md); upstream identification comes from [JobOfferRead schema](https://api.apprentissage.beta.gouv.fr/api/swagger.json?lang=fr).

### Freshness and availability rule

Search is described as real time. Export is rebuilt once daily at 03:00 Europe/Paris and returns `lastUpdate`; listing schema supplies `offer.publication.creation` and nullable `expiration`. Run export after 03:00, ingest only `jobs`, and reconcile deletions daily. Available means present in latest export, not expired when expiration exists, and has required `apply.url`. Source: [OpenAPI search, export, and JobOfferRead schema](https://api.apprentissage.beta.gouv.fr/api/swagger.json?lang=fr).

### Application-link handling

`JobOfferRead.apply.url` is required and documented as redirect URL to application form. Optional `apply.recipient_id` enables direct application API/widget; if null, those in-product mechanisms are unavailable. The dedicated application API needs production `applications:write`, contact data, and CV, but project scope says Job Seekers leave to original Source, so use `apply.url` instead. Docs do not promise every redirect is account-free; test destination policy before marking a listing eligible for MVP's account-free outbound application requirement. Source: [OpenAPI JobOfferRead and `/job/v1/apply`](https://api.apprentissage.beta.gouv.fr/api/swagger.json?lang=fr).

## Explicitly permitted non-ingestion channels

- France Travail officially offers its listings API as a widget and WordPress plugin. Same database-license duties apply. This proves authorized display, but widget output cannot provide project's unified canonical index, cross-Source deduplication, synchronized map/list behavior, or retained Source links. Source: [France Travail API catalog](https://francetravail.io/api-peio/v2/pages/page?slug=produits-partages/catalogue/offres-emploi).
- La bonne alternance publishes free search and application iframes. Search widget requires `caller`, supports location/radius/ROME filters, and can expose jobs only. Application widget requires listing ID/type and compatible contact data. Use as fallback or prototype, not extraction. Source: [La bonne alternance data.gouv.fr documentation](https://www.data.gouv.fr/api/1/dataservices/api-la-bonne-alternance/).

## Channels not approved by this research

### Choisir le service public

Official site claims nationwide listings across all three public-service branches. Footer says site texts use Licence Ouverte 2.0 unless stated otherwise, but current legal page describes Site as intended for people to view listings and submit applications. No current official listing API/feed, quota, lifecycle contract, database attribution terms, or explicit automated extraction permission was found. `robots.txt` only communicates crawler exclusions (`/wp-admin/` and offer PDFs); robots allowance is not a reuse license or extraction grant. Do not scrape. Ask DGAFP for documented API/feed and permission covering listing bodies, update/deletion cadence, application URLs, attribution, and quotas. Sources: [official site](https://choisirleservicepublic.gouv.fr/), [legal terms](https://choisirleservicepublic.gouv.fr/mentions-legales/), [robots.txt](https://choisirleservicepublic.gouv.fr/robots.txt).

A user-published data.gouv.fr dataset contains daily snapshots only through January 2022 and has no specified license; it is stale and not authoritative for MVP. Source: [data.gouv.fr dataset record](https://www.data.gouv.fr/datasets/fiche-de-poste-exploitation-de-donnees-place-de-lemploi-public).

### Les emplois de l'inclusion

Official API record is restricted and focuses professional inclusion workflows. It can return nearby inclusion structures and positions with creation/modification/open-recruitment fields, but current service record states no reuse license or quota and does not grant general public listing-display access. Do not count it as approved until team grants credentials and confirms nationwide discovery, public display, attribution, refresh, and application terms in writing. Source: [certified data.gouv.fr API record](https://www.data.gouv.fr/api/1/dataservices/api-les-emplois-de-linclusion/).

### General scraping rule

Public accessibility, a permissive `robots.txt`, or discoverable private JSON endpoints do not establish permission to extract and republish Job Listings. Approve only an official API/feed, a licensed downloadable dataset that contains current listings, or written Source permission identifying allowed fields and operational terms. No commercial job-board scraper qualifies from evidence gathered here.

## MVP ingestion guardrails

1. Store `source`, upstream Source/partner, upstream listing ID, source URL, application URL, first publication, last source update, local `last_seen_at`, and license version per record.
2. Poll France Travail incrementally but complete a partitioned nationwide reconciliation within 24 hours. Pull La bonne alternance full export after daily 03:00 rebuild.
3. Remove unseen listings from public results after successful complete Source reconciliation; do not infer removal during partial/failing run.
4. Filter La bonne alternance `recruiters` out of Job Listings.
5. Preserve all upstream Source links through deduplication; expose per-Source attribution and application destination.
6. Validate outbound application URLs for HTTP reachability, safe redirect target, and account-wall policy without submitting forms. API presence alone does not guarantee account-free application.
7. Make France Travail attribution/license/update visible, preserve full detail/logo, and publish transformation-method file before launch.
8. Do not provide raw download/API passthrough. Do not monetize La bonne alternance data without written confirmation.
9. Recheck terms at implementation and before launch; both services may change docs/terms.

## Primary sources

- [France Travail current API catalog and machine documentation](https://francetravail.io/api-peio/v2/pages/page?slug=produits-partages/catalogue/offres-emploi)
- [France Travail specific listing-database license](https://francetravail.io/api-peio/v2/pages/page?slug=produits-partages/documentation/conditions-dutilisation-api/licence-offres-emploi)
- [France Travail certified data.gouv.fr API record](https://www.data.gouv.fr/api/1/dataservices/api-offres-demploi/)
- [La bonne alternance OpenAPI](https://api.apprentissage.beta.gouv.fr/api/swagger.json?lang=fr)
- [La bonne alternance CGU](https://api.apprentissage.beta.gouv.fr/fr/cgu)
- [La bonne alternance certified data.gouv.fr API record](https://www.data.gouv.fr/api/1/dataservices/api-la-bonne-alternance/)
- [Licence Ouverte 2.0](https://raw.githubusercontent.com/etalab/licence-ouverte/master/LO.md)
- [Choisir le service public legal terms](https://choisirleservicepublic.gouv.fr/mentions-legales/)
- [Choisir le service public robots policy](https://choisirleservicepublic.gouv.fr/robots.txt)
- [Les emplois de l'inclusion certified data.gouv.fr API record](https://www.data.gouv.fr/api/1/dataservices/api-les-emplois-de-linclusion/)
