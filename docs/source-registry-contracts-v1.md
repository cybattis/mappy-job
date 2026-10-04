# Source Registry contracts, local snapshot v1

Snapshot identifier: `source-registry-contracts-v1`, recorded 2026-10-04 from
the [approved-Source research](../.scratch/france-job-map/research/01-approved-france-job-sources.md)
dated 2026-09-26 and migration `001_runtime_foundation`.

This versions the application's existing approved scope, not the upstream terms.
No upstream terms revision or legal acceptance is established by this document.
Legal metadata review remains deferred under the
[owner policy override](mvp-v2-progress.md#owner-policy-override). The seeded
`terms_version = owner-confirmed-at-runtime` is historical informational metadata;
it does not mean the owner has accepted a specific upstream terms revision.
Missing or mismatched optional accepted-terms values do not authorize or deny a
Source. No new Source approval, migration, or live API call is introduced here.

## Shared runtime boundary

The registry must contain explicit `approved` status and nonblank display name,
terms metadata, cadence, retention policy, attribution, allowed operations, and
permitted domains. Paused, revoked, unknown, and structurally invalid Sources are
denied. Domain entries are literal DNS names, not URLs, wildcards, credentials,
or ports. Each Source must retain its required ingestion operation and data
domain. The registry does not prove that a scheduler, retention cleanup,
attribution rendering, or live synchronization has been implemented.

Source credentials remain backend runtime inputs. They are not registry fields.
Application destinations require separate positive URL validation; an upstream
publisher or partner URL is not automatically an approved Source or destination.
Collection, normalization, and lifecycle remain subject to the adapter and
canonical-ingestion boundaries in [ADR 0001](adr/0001-deep-source-adapters.md).

## France Travail

- Registry key and display name: `france-travail`, `France Travail`.
- Permission: `approved`, authenticated government API ingestion only.
- Allowed operations: `authenticated API ingestion, normalization, local display, application linking`.
- Permitted domains: `api.francetravail.io, francetravail.fr`.
- Cadence: `incremental and complete every 24 hours`.
- Retention policy: `approved fields only; raw payload transient`.
- Attribution: `France Travail name, logo, update date, and license link`.
- Informational terms metadata: `owner-confirmed-at-runtime`.

Research identifies the specific France Travail listing-database license,
requires preserving dates, full listing content and logo, and publishing the
transformation method. It excludes selling listings or charging Job Seekers.
These research obligations are not a claim that every publication requirement
is already implemented. Bounded retrieval does not prove complete nationwide
reconciliation within 24 hours.

Primary references captured by the research:

- [Official API catalog](https://francetravail.io/api-peio/v2/pages/page?slug=produits-partages/catalogue/offres-emploi).
- [Specific listing-database license](https://francetravail.io/api-peio/v2/pages/page?slug=produits-partages/documentation/conditions-dutilisation-api/licence-offres-emploi).
- [Certified API record](https://www.data.gouv.fr/api/1/dataservices/api-offres-demploi/).

The backend's fixed OAuth credential host `entreprise.francetravail.fr` is
separately trusted for authentication only. It does not expand data domains or
approve arbitrary redirects or endpoints.

## La bonne alternance

- Registry key and display name: `la-bonne-alternance`, `La bonne alternance`.
- Permission: `approved`, restricted to the free, non-commercial MVP scope.
- Allowed operations: `jobs API ingestion, normalization, local non-commercial display, application linking`.
- Permitted domain: `labonnealternance.apprentissage.beta.gouv.fr`.
- Cadence: `daily after 03:00 export rebuild` (Europe/Paris).
- Retention policy: `approved fields only; raw payload transient`.
- Attribution: `La bonne alternance name, logo, update date, and license link`.
- Informational terms metadata: `owner-confirmed-at-runtime`.

Research distinguishes Licence Ouverte 2.0 in the OpenAPI from service CGU that
also prohibit commercialization and unauthorized onward communication. The
approved scope does not include raw downloads, API passthrough, commercialization,
or recruiter records presented as Job Listings. Preserve upstream `partner_label`
and identify DGEFP/La bonne alternance where the research requires attribution.
Do not infer permission for a different API host from documentation links.

Primary references captured by the research:

- [Official OpenAPI](https://api.apprentissage.beta.gouv.fr/api/swagger.json?lang=fr).
- [Service CGU](https://api.apprentissage.beta.gouv.fr/fr/cgu).
- [Certified API record](https://www.data.gouv.fr/api/1/dataservices/api-la-bonne-alternance/).
- [Licence Ouverte 2.0](https://raw.githubusercontent.com/etalab/licence-ouverte/master/LO.md).

## Updating this snapshot

Record a new local snapshot version when the documented scope changes. Recheck
primary terms before publication; do not invent an upstream revision or imply
legal approval from a local version. A future registry change must preserve
owner-modified metadata and paused/revoked status, use a forward migration when
needed, and retain fail-closed approval, operation, and domain checks. Do not
restore a custom accepted-terms runtime gate contrary to the owner override.
