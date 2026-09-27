# France employment vocabularies

Research date: 2026-09-26

## Decision

Use ROME 4.0 as France-first Occupation Category authority, but store every external value as `(scheme, release, code, label_at_ingest)` and keep source-native values beside product mappings. Use France Travail offer referentials for contracts and source fields for experience, not as timeless cross-source standards. Define Work-Location Mode locally as `on_site | hybrid | fully_remote | unspecified`: no authoritative French vocabulary found expresses those four listing-level states. Use INSEE COG for commune identity. Add ESCO URIs only as a versioned interoperability crosswalk.

## Recommended vocabulary stack

| Facet | Authority and identifiers | Update mechanism | MVP use | Main gap or constraint |
| --- | --- | --- | --- | --- |
| Occupation Category | France Travail ROME 4.0. A fiche uses five-character `code_rome` values such as `A1101`; appellations and other ROME objects use numeric `code_ogr` values. The official package also links appellations to `code_rome_parent`. [France Travail ROME open data](https://www.francetravail.org/opendata/repertoire-operationnel-des-meti.html?type=article), [official XML package](https://api.francetravail.fr/api-nomenclatureemploi/v1/open-data/xml) | France Travail says ROME is updated at least twice yearly. Download package carries release metadata; observed package was version 61, release `26M06`, dated 2026-06-15. Current release notes describe a ChangeLog and API substitution service for renames, re-indexing, creation, deletion, substitution, and reactivation. APIs expose latest referentials. [ROME page](https://www.francetravail.org/opendata/repertoire-operationnel-des-meti.html?type=article), [ROME API catalog](https://www.data.gouv.fr/dataservices/api-repertoire-operationnel-des-metiers-et-des-emplois-rome-4-0) | Canonical Occupation Category, labels, synonyms/appellations, skills, and optional work-context facets. Match precise appellation first; roll up to fiche or domain for UI. | Code alone is not immutable meaning. Version 61 notes show existing fiche codes receiving new labels and appellations moving between fiches. Never key only by label or assume code semantics across releases. |
| Cross-border occupation/skills | ESCO concepts use persistent URIs, for example `http://data.europa.eu/esco/occupation/<uuid>`, with French labels and ISCO hierarchy. [ESCO classification](https://esco.ec.europa.eu/en/classification), [ESCO web-service API](https://esco.ec.europa.eu/en/use-esco/use-esco-services-api/esco-web-service-api) | Versioned bulk downloads plus CSV delta files distinguish major semantic/model changes from minor quality changes. Download site lists v1.2.1; web-service page exposes selectable versions and documents a different default. [ESCO downloads and deltas](https://esco.ec.europa.eu/en/use-esco/download) | Optional secondary identifier for EU interoperability, multilingual search, and future cross-border use. | Do not make ESCO primary for France. Commission-published France mapping tables currently target older ESCO versions (v1.0.9 and v1.1), so mappings lag current classification and must carry both source and target releases. [EURES mapping tables](https://esco.ec.europa.eu/en/use-esco/eures-countries-mapping-tables) |
| Contract type | France Travail Offres d'emploi API supplies its own contract referential and returns source fields such as `typeContrat`, `typeContratLibelle`, and `natureContrat`; API catalog explicitly says its referentials include contracts. [API Offres d'emploi catalog](https://www.data.gouv.fr/dataservices/api-offres-demploi), [technical documentation](https://francetravail.io/produits-partages/catalogue/offres-emploi/documentation#/) | Treat live API referential as current authority for France Travail ingestion. Snapshot and diff codes/labels because catalog provides no permanence or release promise. | Preserve source code/label, then map into small product groups: permanent, fixed-term, temporary, apprenticeship/professionalization, internship, independent/other, unspecified. Keep duration and alternance separate. | No single national job-search contract vocabulary covers every Source. DSN/NEODeS has authoritative payroll contract rubrics, but it is declaration-oriented, much finer-grained, and not a drop-in UI taxonomy. [DSN norm](https://www.net-entreprises.fr/declaration/norme-et-documentation-dsn/) |
| Work-Location Mode | Product-owned enum: `on_site`, `hybrid`, `fully_remote`, `unspecified`. Preserve evidence and original Source value/text. French official material defines telework, but not this four-state listing vocabulary. [Service Public telework definition](https://www.service-public.gouv.fr/particuliers/vosdroits/F13851) | Mapping rules are versioned application data. Reprocess only when evidence/rules change; retain prior classification provenance. | Required cross-source filter. Structured Source field wins; explicit listing text may classify; absent or ambiguous evidence becomes `unspecified`. | ROME contains only occupation-level context `Possibilité de télétravail` (`code_ogr` 300799), not listing-level on-site/hybrid/fully-remote state. Law distinguishes regular and occasional telework, not hybrid versus fully remote. Never infer `on_site` from a workplace coordinate or infer `fully_remote` from telework being possible. [ROME open-data package](https://api.francetravail.fr/api-nomenclatureemploi/v1/open-data/xml), [Service Public](https://www.service-public.gouv.fr/particuliers/vosdroits/F13851) |
| Experience | No shared national controlled vocabulary found for listing requirements. France Travail carries an experience label/comment in offer payloads and exposes search criteria, but this remains Source-specific. [API Offres d'emploi](https://www.data.gouv.fr/dataservices/api-offres-demploi) | Preserve raw fields on every ingest. Version parser/mapping rules; do not rewrite source evidence in place. | Normalize to `minimum_months`, optional `maximum_months`, and `requirement = required | preferred | accepted_beginner | unspecified`; retain raw label/comment. | Labels mix duration, domain, and prose; “débutant accepté”, preference, and hard requirement are different semantics. Do not turn an unparseable label into zero experience. |
| Commune / search geography | INSEE Code officiel géographique (COG), especially commune `code` plus label; postal codes remain aliases, not entity IDs. [INSEE COG](https://www.insee.fr/fr/information/2560452), [official dataset](https://www.data.gouv.fr/datasets/code-officiel-geographique-1), [API Découpage administratif](https://geo.api.gouv.fr/decoupage-administratif/communes) | Annual millésime at 1 January, movement/history files, and Metadata API. Dataset records annual frequency and supplies code-label history since 1943. | Canonical place key for location search, radius origins, and display. Keep geocoding precision separate from place identity. | Commune codes and boundaries can change; postal codes can span multiple communes. Store COG millésime and movement lineage. |
| Skills and work context | ROME `code_ogr` skills, knowledge, professional qualities, and 191 normalized work contexts, linked to ROME fiches. [ROME page](https://www.francetravail.org/opendata/repertoire-operationnel-des-meti.html?type=article), [ROME API catalog](https://www.data.gouv.fr/dataservices/api-repertoire-operationnel-des-metiers-et-des-emplois-rome-4-0) | Same twice-yearly release and ChangeLog/substitution process as ROME occupations. | Later search facets or explanation, not MVP's main navigation. Preserve requirement flag from each listing where available. | ROME describes occupation norms; it does not prove a particular Job Listing requires a skill or context. Listing evidence must stay separate. |
| Certification / qualification | France compétences RNCP and Répertoire spécifique. Use published fiche IDs (`RNCP…` / `RS…`), status, level, validity dates, and links. [Official RNCP/RS dataset](https://www.data.gouv.fr/datasets/repertoire-national-des-certifications-professionnelles-et-repertoire-specifique) | Official dataset declares daily frequency and publishes current XML/CSV plus schemas; current resources expose format versions. | Optional structured requirement and link, mainly when Source gives an exact certification. | Certifications expire, renew, or are replaced. Similar free-text diploma names cannot be safely assigned an RNCP ID without strong evidence. |
| Employer activity | INSEE NAF code with explicit revision, sourced from listing or SIRENE where authorized. [INSEE NAF](https://www.insee.fr/fr/information/2406147) | Versioned statistical nomenclature; ingest must retain revision alongside code. | Optional sector facet or employer context. | NAF classifies employer activity, not occupation. Never use it as substitute for ROME. |

## Contract normalization detail

France Travail API codes should remain Source-scoped IDs, for example `source_scheme = france_travail_contract_type`; canonical product values should remain deliberately coarse. `typeContrat`, `natureContrat`, alternance, expected duration, and working time represent separate dimensions and must not be compressed into one string.

DSN offers stronger legal/payroll codification when validation or analytics later needs it. NEODeS publishes a normally annual cahier technique, differential notes between versions, and maintenance journals; downloadable CSV nomenclature tables can be followed through update subscriptions. However, DSN documentation says only referentials with clear code-management responsibility appear as downloadable tables, and the norm models payroll declarations rather than Job Seeker search. Use DSN as a versioned cross-reference, not canonical MVP filter values. [DSN norm/version process](https://www.net-entreprises.fr/declaration/norme-et-documentation-dsn/), [DSN nomenclature tables](https://www.net-entreprises.fr/declaration/tables-de-nomenclatures/)

## Work-Location Mode classification

Use conservative, auditable rules:

1. Structured Source mode maps through a Source adapter and wins over text heuristics.
2. `fully_remote` requires explicit evidence that attendance at a specific workplace is not required, matching project domain language.
3. `hybrid` requires explicit regular combination of remote work and workplace attendance; “télétravail possible” alone is insufficient.
4. `on_site` requires explicit no-telework/on-premises evidence. Presence of a workplace or map point alone is insufficient.
5. Conflicts, occasional telework without a stable pattern, and missing data produce `unspecified` plus preserved evidence.

Recommended stored evidence:

```text
work_location_mode
work_location_mode_source       # structured | description | none
work_location_mode_source_value # exact Source value or quoted evidence
work_location_mode_rule_version
work_location_mode_confidence
```

French official guidance defines telework as work that could be done in employer premises but is voluntarily performed outside them using information and communication technologies; it separately describes regular and occasional frequency. That supports a telework signal, not the product's full mode taxonomy. [Service Public](https://www.service-public.gouv.fr/particuliers/vosdroits/F13851)

## Identifier and update policy

Persist vocabulary concepts with these fields:

```text
scheme                 # ROME, ESCO, INSEE_COG, RNCP, source-specific scheme
scheme_version         # 26M06, ESCO 1.2.1, COG 2026, etc.
code                    # opaque string; preserve leading zeroes and punctuation
label_at_ingest
valid_from / valid_to   # when publisher supplies them
status                  # current, deprecated, substituted, unknown
replacement_codes[]
source_url
retrieved_at
```

Operational rules:

- Pin releases in the search index; update through staged imports and diffs, not silent live lookups.
- Keep old concepts for already-ingested Job Listings; add replacements rather than mutating history.
- Treat labels as display data, never keys.
- Record crosswalk provenance as `(source_scheme, source_version, target_scheme, target_version, mapping_relation, publisher)`.
- Run ROME updates at least twice yearly, COG annually, RNCP daily or on-demand, ESCO per release/delta, and Source referentials on scheduled diff checks.
- Alert on reused codes with changed labels or parentage, deleted values without replacements, and crosswalk version mismatch.

## Licensing and reuse

- **ROME data:** France Travail's ROME open licence permits worldwide, perpetual, free reproduction, redistribution, adaptation, derivative information, and commercial use. Required attribution is at least publisher name and last-update date; reuse must not mislead about content, source, or update date. The licence explicitly covers trees, fiches, data files, and ROME/NAF and ROME/ISCO mappings, but says third-party ROME/Formacode and FAP/PCS/ROME tables remain under their owners' conditions. [ROME licence PDF](https://www.francetravail.org/files/live/sites/peorg/files/documents/Statistiques-et-analyses/Open-data/ROME/rome_licence_ouverte.pdf)
- **French open datasets:** Licence Ouverte 2.0 permits commercial and non-commercial reproduction, adaptation, extraction, transformation, and redistribution. It requires source/publisher and last-update date and prohibits misleading reuse. Apply this where catalog explicitly marks LO2.0, including RNCP/RS; do not infer it for an API whose catalog has no license field. [Licence Ouverte 2.0](https://www.data.gouv.fr/pages/legal/licences/etalab-2.0)
- **France Travail Offres API:** catalog requires registration, documents a 10 requests/second rate limit, and says partner listings appear only where partners consented. Its data.gouv API record does not state a data licence. Treat access terms and each approved Source's reuse rights as controlling; do not assume API contract/experience labels are independently redistributable under ROME's licence. [API catalog](https://www.data.gouv.fr/dataservices/api-offres-demploi)
- **ESCO dataset versus software:** bulk classification is free to download. Commission default reuse policy licenses EU-owned website content under CC BY 4.0 unless a specific notice says otherwise, requiring credit and indication of changes; third-party content can need separate clearance. ESCO API software is separately EUPL 1.2, with named components under Apache 2.0. Keep dataset attribution and software notices distinct. [ESCO downloads](https://esco.ec.europa.eu/en/use-esco/download), [Commission legal notice](https://commission.europa.eu/legal-notice_en), [ESCO API licences](https://esco.ec.europa.eu/en/use-esco/use-esco-services-api)
- **COG:** official data.gouv catalog marks the dataset with Licence Ouverte and annual frequency. Attribute INSEE and update date, and keep millésime. [COG dataset](https://www.data.gouv.fr/datasets/code-officiel-geographique-1)
- **DSN:** public technical documentation is not presented on cited pages with an open-data licence. Link and use codes for interoperability only; do not bulk republish tables until terms are confirmed. [Net-entreprises legal terms](https://www.net-entreprises.fr/declaration/mentions-legales/)

## Known gaps and safeguards

1. **No authoritative four-state Work-Location Mode vocabulary.** Local enum required; `unspecified` must remain first-class.
2. **No cross-source experience authority.** Numeric parsing loses required/preferred/domain nuance unless raw evidence stays attached.
3. **ROME IDs are versioned, not timeless.** Current release notes document reused fiche codes, moved appellations, and substitutions.
4. **ROME work contexts describe occupations, not listings.** `Possibilité de télétravail` cannot classify individual Employment Opportunities.
5. **Contract systems serve different purposes.** France Travail supports search; DSN supports payroll/legal declarations. Mapping is many-to-many and versioned.
6. **ESCO crosswalks lag.** France mapping versions trail current downloadable ESCO; never join across unrecorded versions.
7. **Location codes change.** Postal code is not commune identity; COG movement history is needed for old listings.
8. **Publisher and licence differ by layer.** ROME data licence does not automatically cover Job Listings, partner content, API access, third-party crosswalks, or ESCO API software.

## Primary sources

- [France Travail: ROME open data, structure, cadence, downloads, licence](https://www.francetravail.org/opendata/repertoire-operationnel-des-meti.html?type=article)
- [France Travail/data.gouv.fr: ROME 4.0 APIs](https://www.data.gouv.fr/dataservices/api-repertoire-operationnel-des-metiers-et-des-emplois-rome-4-0)
- [France Travail/data.gouv.fr: Offres d'emploi API](https://www.data.gouv.fr/dataservices/api-offres-demploi)
- [European Commission: ESCO classification and downloads](https://esco.ec.europa.eu/en/use-esco/download)
- [European Commission: France/ESCO mapping tables](https://esco.ec.europa.eu/en/use-esco/eures-countries-mapping-tables)
- [Service Public: French telework definition and frequencies](https://www.service-public.gouv.fr/particuliers/vosdroits/F13851)
- [INSEE/data.gouv.fr: Code officiel géographique](https://www.data.gouv.fr/datasets/code-officiel-geographique-1)
- [France compétences/data.gouv.fr: RNCP and Répertoire spécifique](https://www.data.gouv.fr/datasets/repertoire-national-des-certifications-professionnelles-et-repertoire-specifique)
- [Net-entreprises: DSN norm and version process](https://www.net-entreprises.fr/declaration/norme-et-documentation-dsn/)
- [Etalab: Licence Ouverte 2.0](https://www.data.gouv.fr/pages/legal/licences/etalab-2.0)
