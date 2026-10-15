# Source Registry contracts, local snapshot v2

Snapshot identifier: `source-registry-contracts-v2`, recorded 2026-10-04. This
extends [snapshot v1](source-registry-contracts-v1.md) for the France Travail
application gateway implemented in ticket 25. It does not establish an upstream
terms revision or legal acceptance. The recorded
[owner policy override](mvp-v2-progress.md#owner-policy-override) remains in effect.

The maintained France Travail domains are now `api.francetravail.io`,
`francetravail.fr`, and `candidat.francetravail.fr`. The last domain is restricted
to Source-supplied HTTPS URLs whose exact path is
`/offres/recherche/detail/<Source listing ID>`. Credentials, query strings,
fragments, mismatched IDs, and partner application destinations are not accepted.
The local [OpenAPI contract](catalog/france-travail.json), schema version 2.01,
documents `Contact.courriel` as the France Travail listing link for learning how
to apply. The adapter uses that actual supplied link or the same exact supplied
`urlPostulation`. If neither contact field has an approved link, it also accepts
the same exact official gateway supplied in `origineOffre.urlOrigine`. Partner
origins, mismatched listing IDs and query-bearing URLs remain excluded. It never
invents a destination when evidence is absent; every accepted gateway still
requires the existing pinned DNS and active HTTP checks before publication.

Migration `004_france_travail_destinations` extends only the original domain
string from migration 001. It preserves approval status and every other registry
field, including owner-modified domains, paused status, and revoked status. A
custom registry that omits the gateway remains blocked for synchronization until
its policy is deliberately updated. Migration rollback removes the gateway only
from the exact maintained expanded string. Existing migration backup and lock
protection applies; no listing or checkpoint data is changed by this migration.

The fixed OAuth host `entreprise.francetravail.fr` remains a separate credential
authority. It is not a data or application domain. Source approval, required API
operation, current registry domains, positive URL rules, public DNS, pinned TLS,
manual redirects, freshness, suppression, and atomic revision fencing remain
mandatory. Catalog reads recheck the current gateway domain and listing URL.

La bonne alternance's scope remains as recorded in snapshot v1. Accepted terms
versions remain informational. No additional Source approval or legal clearance
is asserted.
