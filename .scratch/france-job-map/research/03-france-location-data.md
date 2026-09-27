# France location data for Job Map MVP

Research date: 2026-09-26

## Decision

Use a local, versioned location dimension built from INSEE COG identifiers, La Poste postal-code mappings, and IGN ADMIN EXPRESS COG geometry; use the IGN Geoplateforme geocoder backed by BAN only to resolve listing text, then run job-radius queries in PostGIS while preserving and showing location precision.

## Why this stack

No single official service supplies canonical administrative identity, postal routing, geocoding, and radius search over our own Job Listings.

| Need | Primary source | What it supplies | MVP judgment |
| --- | --- | --- | --- |
| Commune, department, region identity and hierarchy | INSEE Code officiel geographique (COG) | Annual codes and labels for communes, departments, regions, other French territorial entities, plus commune changes/history | Canonical IDs and hierarchy. Import; do not key entities by mutable names. |
| Postal code to commune | La Poste Base officielle des codes postaux | Commune INSEE code, commune name, postal code, delivery label, optional locality/delegated-commune line | Canonical postal mapping. Model many-to-many; postal code is not an administrative ID or polygon. |
| Administrative geometry | IGN ADMIN EXPRESS COG | Administrative boundaries aligned with current-year COG for metropolitan France and overseas departments | Preferred Open Licence geometry for representative points, boundary display, and validation. |
| Address/street/locality/commune geocoding | IGN Geoplateforme geocoding API, address index from BAN | Direct/reverse geocoding; address result types and relevance score; postcode, commune code, department context; batch jobs | Suitable for ingestion and occasional interactive fallback. Cache results; do not make search availability depend on it. |
| Lightweight administrative lookup | `geo.api.gouv.fr` API Decoupage administratif | Commune lookup by name, postal code, code, or point; department/region links; center, contour, mairie, bbox output | Useful bootstrap/diagnostic API. Local imported dimension is safer for main search path. |
| Radius search over Job Listings | PostGIS `geography` and `ST_DWithin` | Meter-based spheroidal distance predicate using spatial indexes | Required local capability. Geocoding APIs search reference locations, not our Job Listings. |

Sources: [INSEE COG dataset](https://www.data.gouv.fr/datasets/code-officiel-geographique-1), [La Poste postal-code dataset](https://www.data.gouv.fr/datasets/base-officielle-des-codes-postaux), [IGN ADMIN EXPRESS dataset](https://www.data.gouv.fr/datasets/admin-express-admin-express-cog-admin-express-cog-carto-admin-express-cog-carto-pe-admin-express-cog-carto-plus-pe), [BAN dataset](https://www.data.gouv.fr/datasets/base-adresse-nationale), [Geoplateforme geocoding guide](https://cartes.gouv.fr/aide/fr/guides-utilisateur/utiliser-les-services-de-la-geoplateforme/geocodage/), [API Geo commune documentation](https://geo.api.gouv.fr/decoupage-administratif/communes), [PostGIS `ST_DWithin`](https://postgis.net/docs/ST_DWithin.html).

## Source findings

### 1. INSEE COG: canonical administrative identity

INSEE publishes COG each year for the state at 1 January. It includes codes and labels for communes, cantons, arrondissements, departments, regions, territorial collectivities with departmental powers, overseas collectivities/territories, and other entities. It also publishes commune movements and historical code-label pairs. Files use CSV and UTF-8. The dataset is under Licence Ouverte. [INSEE COG dataset and description](https://www.data.gouv.fr/datasets/code-officiel-geographique-1)

Implications:

- Store INSEE codes as strings, not numbers. Codes can have leading zeroes, letters, or three digits depending on entity (for example Corsica and overseas cases).
- Persist source vintage. Annual commune mergers, creations, deletions, and renames can otherwise detach old Job Listings from current search facets.
- Keep raw Source location text beside normalized fields. Normalization may need replay after a COG update.
- COG has identity and hierarchy, not postal semantics and not sufficient point geometry for map/radius behavior.

### 2. La Poste: postal routing is a many-to-many lookup

La Poste's official postal-code dataset maps postal codes to commune INSEE codes and includes commune name, delivery label, and an optional locality or delegated-commune field. Its stated coverage includes metropolitan France, DOM, COM, and Monaco. The publisher explicitly says postal-code contours are not provided in open data. Dataset licence is Licence Ouverte 2.0. [La Poste Base officielle des codes postaux](https://www.data.gouv.fr/datasets/base-officielle-des-codes-postaux)

A postal code must not be treated as a unique commune. Current API Geo data for `01400`, for example, returns ten communes. Conversely, one commune can carry many postal codes: Paris commune `75056` returns 21 postal codes in API Geo. [Official `01400` response](https://geo.api.gouv.fr/communes?codePostal=01400&fields=nom,code,codesPostaux,centre,departement,region&format=json), [official Paris response](https://geo.api.gouv.fr/communes/75056?fields=nom,code,codesPostaux,centre,departement,region&format=json)

MVP behavior:

- Build a join table `(postal_code, commune_code, delivery_label, line_5)`.
- For Job Seeker input, show one option per commune/postal-code pair. Never silently select the most populous commune for an ambiguous postal code.
- For a Job Listing containing only an ambiguous postal code, keep it searchable by postal code but mark it `postal_ambiguous`; do not invent an exact point or postal polygon.

### 3. IGN ADMIN EXPRESS COG: official boundary geometry

IGN describes ADMIN EXPRESS as administrative information for metropolitan France and overseas departments at extraction time. COG variants align codes and labels with current-year INSEE COG. The data.gouv record lists Licence Ouverte 2.0. [IGN ADMIN EXPRESS dataset](https://www.data.gouv.fr/datasets/admin-express-admin-express-cog-admin-express-cog-carto-admin-express-cog-carto-pe-admin-express-cog-carto-plus-pe)

Recommended use:

- Import only needed COG layers: communes/municipal arrondissements, departments, and regions.
- Derive a representative point with `ST_PointOnSurface`, not a geometric centroid that can fall outside a concave or multi-part polygon.
- Retain simplified polygons only if boundary display or point-in-commune checks need them. Radius search over listings needs point geography, not all polygons.
- Validate intended overseas coverage before launch. COG identity extends beyond metropolitan France and DROM, while ADMIN EXPRESS's dataset description explicitly names metropolitan France and overseas departments. COM geometry therefore needs an explicit product-scope decision and source audit.

API Geo's downloadable `Contours administratifs` dataset combines ADMIN EXPRESS with OpenStreetMap and territory-specific sources for COM and is licensed ODbL. This is convenient and used by API Decoupage administratif, but it adds a different licence and mixed provenance. Prefer direct ADMIN EXPRESS COG for MVP geography unless COM coverage requires the aggregate. [Contours administratifs dataset](https://www.data.gouv.fr/datasets/contours-administratifs), [generation-source documentation](https://github.com/datagouv/contours-administratifs)

### 4. IGN Geoplateforme geocoder and BAN

BAN is the administration-recognized national address reference, distributed as files, streams, and APIs under Licence Ouverte 2.0. [BAN dataset](https://www.data.gouv.fr/datasets/base-adresse-nationale), [BAN downloads](https://adresse.data.gouv.fr/outils/telechargements)

Current official address geocoding is provided through the IGN Geoplateforme service:

- Direct and reverse endpoints are `https://data.geopf.fr/geocodage/search` and `/reverse`.
- Address result types are `housenumber`, `street`, `locality`, and `municipality`.
- Results include point geometry plus fields such as `postcode`, `citycode`, `depcode`, `city`, `context`, and a relevance `score` from 0 to 1.
- Search supports postcode, commune-code, department-code, commune-name, type, and coordinate bias filters. Maximum returned results are 50, reduced to 20 when true geometry is requested.
- Address index is refreshed weekly from BAN.
- Public usage is limited to 50 requests per second per source IP.
- Synchronous CSV batch geocoding accepts files below 50 MB or 200,000 rows. Asynchronous projects support larger recurring files, documented up to 1 GB, with authenticated quota increases arranged through IGN.

Sources: [official geocoding guide](https://cartes.gouv.fr/aide/fr/guides-utilisateur/utiliser-les-services-de-la-geoplateforme/geocodage/), [official OpenAPI](https://data.geopf.fr/geocodage/openapi.yaml), [live capabilities](https://data.geopf.fr/geocodage/getCapabilities).

Important distinction: geocoder `score` is match relevance, not geographic precision or guaranteed correctness. `type` expresses granularity. Preserve both separately and apply acceptance rules using input fields, returned commune/postal codes, result type, score, and gap to the next candidate.

MVP suitability judgment: 50 requests/second and 200,000-row synchronous batches exceed likely MVP ingestion needs. Still queue, retry with backoff, cache by normalized input, and keep last successful coordinates because availability and quotas belong to an external service.

### 5. API Decoupage administratif

API Geo supports:

- commune lookup by postal code, name, code, or latitude/longitude;
- commune-to-department and commune-to-region relations;
- department and region lists/lookups;
- output fields including `centre`, `contour`, `mairie`, `bbox`, `codesPostaux`, population, and surface;
- JSON or GeoJSON output with selectable main geometry.

[API Geo overview](https://geo.api.gouv.fr/decoupage-administratif), [commune documentation](https://geo.api.gouv.fr/decoupage-administratif/communes), [department documentation](https://geo.api.gouv.fr/decoupage-administratif/departements), [region documentation](https://geo.api.gouv.fr/decoupage-administratif/regions).

Official FAQ states 10 requests per second per IP for API Decoupage administratif. The service CGU says uninterrupted/error-free service is not guaranteed and access may be refused for abusive use. [API Geo FAQ](https://geo.api.gouv.fr/faq), [API Geo CGU](https://geo.api.gouv.fr/cgu)

MVP suitability judgment: good for prototypes, admin tools, and reconciliation; weak as a synchronous dependency on every Job Seeker query. Importing a small commune/department/region dimension provides lower latency, stable behavior, and version control.

### 6. Radius search belongs in our datastore

Geoplateforme reverse geocoding accepts a circle/polygon for intersecting address/POI/parcel reference records, but its search-geometry bounding box may not exceed 1,000 metres. It does not search our Job Listings. [Geoplateforme OpenAPI `reverse`](https://data.geopf.fr/geocodage/openapi.yaml)

Store normalized listing points as `geography(Point, 4326)` with a GiST index. Query `ST_DWithin(listing_point, search_anchor, radius_metres)`. For `geography`, PostGIS uses metres and spheroidal distance by default; `ST_DWithin` includes an index-aware bounding-box comparison. [PostGIS geography documentation](https://postgis.net/docs/using_postgis_dbmanagement.html#PostGIS_Geography), [PostGIS `ST_DWithin`](https://postgis.net/docs/ST_DWithin.html)

This supports arbitrary product radii and ranking independently of third-party request quotas. Geocoders produce/canonicalize points; they are not the radius-query engine.

## Precision contract

Recommended normalized fields per Job Listing:

```text
raw_location_text
commune_code
postal_code
department_code
region_code
longitude
latitude
location_precision
location_source
geocoder_score
normalized_label
resolved_at
reference_vintage
```

Recommended `location_precision` values, ordered from strongest to weakest:

1. `source_point` - Source supplied trustworthy coordinates for stated workplace.
2. `address` - geocoder result type `housenumber`.
3. `street` - geocoder result type `street`.
4. `locality` - geocoder result type `locality`.
5. `commune` - commune result or locally derived commune representative point.
6. `postal_ambiguous` - postal code maps to multiple communes and Source gives no disambiguator.
7. `department` or `region` - only broad administrative area known.
8. `remote` - Fully Remote Job Listing with no meaningful workplace point.
9. `unknown` - unresolved or rejected geocode.

Rules:

- Never promote precision. A point returned for a commune remains commune-level, even though its coordinates contain decimal digits.
- Show precision labels on map/list, for example `Adresse`, `Rue`, `Commune (position approximative)`, or `Lieu non cartographiable`.
- Keep `geocoder_score` separate from `location_precision`; score ranks textual matches.
- Reject or review results whose returned `citycode`/`postcode` contradict supplied structured fields.
- Broad and ambiguous records remain visible in list/France-wide searches. Fully Remote Job Listings without a workplace remain outside map, matching current product direction.

## Radius semantics for MVP

Define behavior explicitly because coarse points create false certainty:

- `source_point`, `address`, `street`, `locality`: include when stored point is within radius; disclose non-address granularity.
- `commune`: include when representative point is within radius, but label match/location approximate and never present it as exact. Preserve commune polygon so a later policy can test radius/polygon intersection.
- `postal_ambiguous`, `department`, `region`, `remote`, `unknown`: do not claim an exact radius match. Keep in France-wide results and provide a separate coarse/remote section if product wants recall over certainty.
- Search anchors must be a selected commune/postal-code pair with one INSEE commune code. If one postal code maps to several communes, require selection or visibly run a union query; never choose silently.

This policy favors honest precision over false map certainty. Product acceptance should test border communes, large rural communes, islands, municipal arrondissements, Corsica, DROM, and any included COM.

## Import and operating plan

1. Import current INSEE COG, La Poste postal mappings, and selected ADMIN EXPRESS COG layers into versioned staging tables.
2. Build `location_commune`, `location_postal_commune`, `location_department`, and `location_region`; retain source URLs, source update dates, imported-at time, and checksums.
3. Generate normalized labels/aliases and representative commune points locally. Serve autocomplete from this table.
4. During Source ingestion, trust valid Source coordinates first; otherwise resolve structured address text through queued Geoplateforme batch or direct calls. Cache normalized-input results.
5. Store precision and raw evidence with each result. Re-geocode only when input changes, reference vintage changes materially, or prior result is low confidence.
6. Build GiST index on listing geography and use `ST_DWithin` for radius filters.
7. Monitor geocoder failure/rate-limit responses, retain last known good results, and expose unresolved counts per Source.
8. Refresh COG/ADMIN EXPRESS around annual boundary changes and postal/BAN data on a scheduled cadence driven by published resource versions. Use atomic table/version swaps.

## Licensing and attribution

The COG record lists Licence Ouverte; La Poste postal codes, BAN, and ADMIN EXPRESS list Licence Ouverte 2.0. Licence Ouverte 2.0 allows copying, adaptation, redistribution, and commercial use, but requires attribution with at least source/producer and last-update date; reuse must not mislead about content, source, or freshness. Confirm exact licence/version from each imported resource manifest rather than assuming one version across all feeds. [COG licence record](https://www.data.gouv.fr/datasets/code-officiel-geographique-1), [Licence Ouverte 2.0 text](https://github.com/etalab/licence-ouverte/blob/master/LO.md)

Implementation requirements:

- Publish a data-credits page naming INSEE, La Poste, IGN/BAN, exact dataset URLs, and imported update dates.
- Keep attribution/version metadata in deployment artifacts so UI credits cannot drift from imported data.
- If using data.gouv `Contours administratifs`, add its ODbL attribution and review share-alike/database obligations; easiest MVP path is direct ADMIN EXPRESS COG instead.
- Treat base-map tiles and styles as a separate licensing decision. These geographic reference licences do not grant a basemap tile licence.

## Key risks and open product choices

- **Overseas scope:** confirm whether "France-wide" means DROM only or also COM. Identity, postal, BAN, and geometry coverage differ; add explicit fixtures for each included territory.
- **Municipal arrondissements:** Paris/Lyon/Marseille Job Listings can carry arrondissement postal codes while parent commune identity differs. Decide whether search anchors expose arrondissement and parent commune separately.
- **Historical listings:** commune mergers can invalidate current-code joins. Keep raw text and reference vintage; use COG movement history during refresh.
- **Coarse radius behavior:** approve whether commune-point matches count as approximate radius hits or appear in a separate section.
- **Geocode acceptance:** calibrate score thresholds on real Source payloads. No official score threshold establishes correctness.

## Primary sources

- INSEE COG: https://www.insee.fr/fr/information/2560452
- COG data.gouv record: https://www.data.gouv.fr/datasets/code-officiel-geographique-1
- La Poste postal codes: https://www.data.gouv.fr/datasets/base-officielle-des-codes-postaux
- IGN ADMIN EXPRESS: https://www.data.gouv.fr/datasets/admin-express-admin-express-cog-admin-express-cog-carto-admin-express-cog-carto-pe-admin-express-cog-carto-plus-pe
- BAN: https://www.data.gouv.fr/datasets/base-adresse-nationale
- BAN downloads: https://adresse.data.gouv.fr/outils/telechargements
- Geoplateforme geocoding guide: https://cartes.gouv.fr/aide/fr/guides-utilisateur/utiliser-les-services-de-la-geoplateforme/geocodage/
- Geoplateforme OpenAPI: https://data.geopf.fr/geocodage/openapi.yaml
- API Decoupage administratif: https://geo.api.gouv.fr/decoupage-administratif
- API Geo limits: https://geo.api.gouv.fr/faq
- Contours administratifs: https://www.data.gouv.fr/datasets/contours-administratifs
- Licence Ouverte 2.0: https://github.com/etalab/licence-ouverte/blob/master/LO.md
- PostGIS radius predicate: https://postgis.net/docs/ST_DWithin.html
