# Local basemap for France Job Map MVP

Researched: 2026-09-27

## Recommendation

Use **IGN Geoplateforme PLAN.IGN vector tiles with IGN's `standard.json` style** for MVP. Keep **OpenStreetMap Standard raster tiles** as emergency/configurable fallback for this private, single-user app only, subject to its strict tile policy. Do not make MapTiler Cloud default: it adds account/API-key, plan-quota, attribution/logo, and non-French processor dependencies without solving an MVP need that IGN already covers.

Why IGN wins:

- Native MapLibre Style Specification v8 JSON, vector PBF source, glyphs, and sprite assets work directly with MapLibre GL JS.
- Public HTTPS endpoints currently work without account, API key, or query credential.
- IGN documents WMTS and TMS as exceptions to per-IP rate limiting; no numeric request quota is published for these tile services.
- PLAN.IGN metadata explicitly contains metropolitan France (`FXX`) and all five required DROM codes: Guadeloupe (`GLP`), Martinique (`MTQ`), French Guiana (`GUF`), Reunion (`REU`), and Mayotte (`MYT`). Live z10 requests returned HTTP 200 PBF tiles for one point in each territory on 2026-09-27.
- One French public-service host family serves style, tiles, glyphs, and sprites. Requests still leave local machine and expose network metadata to IGN; basemap is not offline/private in network sense.

## MVP configuration

MapLibre `style` URL:

```text
https://data.geopf.fr/annexes/ressources/vectorTiles/styles/PLAN.IGN/standard.json
```

Style source resolves to:

```text
https://data.geopf.fr/tms/1.0.0/PLAN.IGN/{z}/{x}/{y}.pbf
```

Metadata:

```text
https://data.geopf.fr/tms/1.0.0/PLAN.IGN/metadata.json
```

Keep provider configuration replaceable. Add persistent visible attribution such as `© IGN — PLAN IGN` linked to PLAN IGN metadata/catalogue, plus applicable dataset licence notice. Do not infer that absence of an `attribution` property in current style JSON waives attribution: Geoplateforme CGU require compliance with each dataset licence/metadata.

Use normal browser HTTP caching. Sample PLAN.IGN PBF responses across all six required territories returned `Cache-Control: private, max-age=1814400` (21 days) on 2026-09-27. Do not prefetch or build an offline archive absent explicit provider permission. IGN documentation does not publish a separate TMS bulk-download/caching grant; provider CGU require documented, non-disruptive use.

## Option comparison

| Option | MapLibre access | Account/key | Quota/availability | Attribution and caching | Privacy/network | Required coverage | Decision |
| --- | --- | --- | --- | --- | --- | --- | --- |
| IGN PLAN.IGN TMS vector | Direct Style Spec v8 JSON; XYZ-scheme PBF, z0-18; HTTPS style/sprite/glyph/tile URLs | None for current public endpoints | IGN usage-limits page exempts WMTS and TMS from per-IP rate limiting; CGU permit blocking misuse and terms can change; service-status page exists | Show IGN/PLAN IGN and dataset-licence credit. Browser responses currently cache 21 days; no explicit offline/bulk right found | Browser contacts `data.geopf.fr`; IP, requested tile coordinates, and normal HTTP metadata reach IGN. No account data when anonymous. IGN privacy page does not state retention for raw anonymous API logs, so do not claim zero tracking | Metadata layer values include `FXX`, `GLP`, `MTQ`, `GUF`, `REU`, `MYT`; live tile probes passed | **MVP** |
| IGN PLAN.IGN WMTS raster | MapLibre raster source can use expanded WMTS `GetTile` URL; less convenient than ready vector style | None for public endpoint | Same documented exemption from rate limiting | Same data/CGU duties; server-rendered PNG/JPEG removes client styling | Same direct IGN requests | WMTS catalogue must be checked per selected layer/style; PLAN IGN intended French coverage | Backup IGN transport, not primary |
| OSM Standard raster (`tile.openstreetmap.org`) | Direct raster XYZ source; MapLibre compatible | None | No numeric quota or SLA; best effort; access may be blocked without notice | Visible `© OpenStreetMap contributors` linked to copyright required. Must honor cache headers or cache at least 7 days; no bulk, prefetch, or offline use; valid Referer on web | Direct requests expose IP, tile coordinates, Referer, and browser UA; OSM publishes anonymized aggregate tile usage; do not send personal/confidential data | Global OSM data includes required territories in principle; no completeness guarantee | **Fallback only**, private low-volume interactive use |
| MapTiler Cloud Streets | Hosted Style JSON/vector and raster/WMTS options; MapLibre-compatible service | Account plus own API key mandatory | Free plan limited to non-commercial/R&D and current plan limits; over-limit use may be suspended. Pricing is plan-dependent and can change; account dashboard/price page is control source | Free tier requires MapTiler logo; map/data attribution applies. Cloud terms govern caching/content use; no broad offline right assumed | Direct requests disclose IP and usage to Swiss MapTiler and its subprocessors; privacy policy says IP and service-use data are processed, security-check IP up to 2 months, and analytics may last until account cancellation | Global hosted streets data should span DROM, but provider material reviewed gives no France+DROM completeness commitment | Viable paid/provider fallback later, not MVP |

## IGN evidence and constraints

### Compatibility and endpoint

IGN's TMS documentation defines metadata, PBF tile, and vector-style URL templates. Current PLAN.IGN style declares Style Spec `version: 8`, a vector source using the public tile URL with `scheme: "xyz"`, plus public glyph and sprite URLs. This is the native input shape MapLibre expects; no protocol adapter or API key is needed.

The metadata reports EPSG:3857, PBF, z0-18. Its vector-layer territory enumerations repeatedly include all required codes. A live point probe at z10 returned `200 application/x-protobuf` for Paris, Guadeloupe, Martinique, French Guiana, Reunion, and Mayotte. This verifies endpoint presence, not cartographic completeness at every zoom.

### Terms, quota, and availability

Geoplateforme CGU apply to API use and require following API docs plus each dataset licence. IGN may block access for breach/misuse. Current limits documentation says most APIs are rate-limited per IP but expressly excludes tiled WMTS and vector TMS. Thus quota is **no published numeric rate limit**, not “unlimited.” Design graceful basemap failure and a switchable fallback.

The service-status page publishes current/90-day availability and incident feeds. CGU/service documentation, not a commercial SLA for this anonymous MVP, controls access.

### Attribution

Current PLAN.IGN style has no top-level `attribution` field. Geoplateforme CGU say data retain the licence selected in API metadata and reusers must follow it. Keep visible IGN/PLAN IGN credit and link to provider metadata/licence. Confirm exact catalogue licence and update-date wording again during implementation because catalogue metadata and terms can change.

### Caching and privacy

Current tile responses advertise private browser caching for 1,814,400 seconds. Honor response headers; do not add cache-busting. No primary IGN text reviewed grants bulk prefetch/offline packaging, so exclude those behaviors.

Local/private app does not mean local basemap data. MapLibre fetches style, tiles, sprites, and glyphs over HTTPS from IGN. Tile URLs reveal viewed map cells; IP and HTTP metadata reach provider. Do not put Job Listing, Job Seeker, search text, or coordinates in basemap query parameters/referrers. Use a strict referrer policy compatible with provider operation, and document external network dependency.

## OSM fallback policy evaluation

OSM data openness does not approve OSMF tile-server use. Official policy separately limits `tile.openstreetmap.org`:

- exact HTTPS URL only;
- visible licence attribution on-map;
- valid browser Referer; do not suppress it with restrictive `Referrer-Policy`;
- honor HTTP cache headers, or at least seven days if client cannot;
- interactive viewport requests only; no bulk download, pre-seeding, offline mode, or cache bypass;
- best effort, no SLA, policy may change, blocking can occur without notice;
- OSMF warns not to submit personal/confidential data and publishes anonymized aggregate usage.

Private, one-person, normal browser use likely fits published permitted examples, but service fragility makes it fallback rather than default. Keep URL configurable and show `© OpenStreetMap contributors` linked to `https://www.openstreetmap.org/copyright`.

## Primary sources

- IGN TMS documentation: https://cartes.gouv.fr/aide/fr/guides-utilisateur/utiliser-les-services-de-la-geoplateforme/diffusion/tms/
- IGN WMTS documentation: https://cartes.gouv.fr/aide/fr/guides-utilisateur/utiliser-les-services-de-la-geoplateforme/diffusion/wmts/
- IGN API usage limits: https://cartes.gouv.fr/aide/fr/guides-utilisateur/utiliser-les-services-de-la-geoplateforme/limites-d-usage/
- Geoplateforme CGU, version shown 2024-10-15: https://cartes.gouv.fr/cgu/
- IGN service status: https://cartes.gouv.fr/aide/fr/niveau-de-service/
- IGN personal-data notice: https://cartes.gouv.fr/donnees-personnelles/
- PLAN.IGN style: https://data.geopf.fr/annexes/ressources/vectorTiles/styles/PLAN.IGN/standard.json
- PLAN.IGN metadata: https://data.geopf.fr/tms/1.0.0/PLAN.IGN/metadata.json
- Geoplateforme WMTS capabilities: https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetCapabilities
- OSMF Tile Usage Policy: https://operations.osmfoundation.org/policies/tiles/
- OSM copyright/licence: https://www.openstreetmap.org/copyright
- MapTiler pricing: https://www.maptiler.com/cloud/pricing/
- MapTiler Cloud terms: https://www.maptiler.com/terms/cloud/
- MapTiler general terms: https://www.maptiler.com/terms/
- MapTiler privacy policy: https://www.maptiler.com/privacy-policy/
- MapTiler API-key guide: https://docs.maptiler.com/guides/credentials/api-key/
