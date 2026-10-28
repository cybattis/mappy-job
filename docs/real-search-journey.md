# Real search and geography journey

The moon button switches between light and dark themes. The app follows your
system appearance until you choose a theme, then remembers that choice in this
browser. Theme changes preserve the current search and selected page. The compact
status dot uses a fixed slot beside the theme switch; hover or keyboard focus
reveals its label. Dark mode also darkens the basemap canvas while keeping
application markers, controls and attribution separate.

Open `http://127.0.0.1:3081/#catalog` after a committed Source import containing
current listings with checked application links. Validated France Travail
partial imports are searchable with an incomplete-coverage warning; they do not
claim complete reconciliation or refresh missing and rejected listings.
The sample atlas remains explicitly synthetic. The real catalog starts empty:
enter text, select an official commune/postal pair, or apply a category/filter,
then select **Search**. Filters are drafts until **Apply filters** and **Search**.
Map navigation stays within mainland France and Corsica by default. Selecting a
mapped listing in Guadeloupe, Martinique, French Guiana, Réunion or Mayotte switches
to that region’s navigation bounds. Zooming out does not open a world map. These
viewport limits do not change listing coordinates or their stated precision.

Changing the map viewport never changes the query. **Search this area** explicitly
uses its center and retains the selected radius.

## Geography and refresh

The checked-in reference contains 34,920 INSEE commune/municipal-arrondissement
identities and 35,359 official La Poste postal pairs. It covers metropolitan
France and all 129 communes in Guadeloupe, Martinique, French Guiana, Reunion and
Mayotte. Commune representatives come from IGN ADMIN EXPRESS COG 2026 chef-lieu
points. Six destroyed Verdun communes have no chef-lieu; their representative is
`ST_PointOnSurface` of the official IGN polygon. Both methods remain approximate
commune locations, never addresses or employer headquarters.

The [manifest](../src/modules/geography/data/manifest.json) records the editions,
download URLs and byte hashes, payload hash, counts, ignored out-of-scope IGN
identities, and polygon exceptions. References originate from
[INSEE COG 2026 commune CSV](https://www.insee.fr/fr/statistiques/fichier/8740222/v_commune_2026.csv),
[La Poste postal metadata](https://data.laposte.fr/data-fair/api/v1/datasets/laposte-hexasmal), and
[IGN ADMIN EXPRESS COG](https://geoservices.ign.fr/adminexpress).
La Poste metadata identifies its data edition separately from metadata updates;
the builder checks that edition before and after downloading the postal file.

To refresh the current 2026 edition, run `pnpm geography:bundle`. This requires
Python 3, public reference network access and Docker for a disposable PostGIS
container. It does not access the application database. A new COG year needs an
explicit update to the builder's year, input URLs/layers and expected coverage;
review the generated manifest and counts before accepting new data.

Rebuild the application, then run `pnpm geography:rebuild` against the configured
private database during maintenance. The transaction loads the pinned reference,
recomputes claims from original evidence, clears the derived geocoding cache,
reconciles groups, and rebuilds search. Source originals, content hashes and
checkpoints remain unchanged. Failure rolls back the transaction. Reference
loading also occurs in migration 006, using the existing verified pre-migration
backup workflow. Restore a verified backup with its matching application version
when rolling back a schema migration; do not run older code against schema 7.

PostGIS stores longitude before latitude and measures geography in meters.
Radii are 1, 2, 5, 10, 25, 50 and 100 km, with 10 km as the default. Decision 07
allows approximate commune radius matches with an explicit label. Department,
region, ambiguous postal and unresolved claims remain broad. Paris/Lyon/Marseille
postal pairs retain their official arrondissement identity; explicit parent
commune evidence resolves through COG parent relationships.

The maintenance worker geocodes only approved Source address/street/locality
evidence through the fixed IGN Geoplateforme address endpoint. It checks Source
permission, processes at most 100 claims per batch, waits one second between
network requests, and bounds each request to ten seconds and 512 KiB. Temporary
failures receive at most four attempts with deferred backoff. Candidate acceptance
requires score at least 0.7 and a gap at least 0.1; score never upgrades Source
precision. Cache entries contain evidence hashes and validated results/versions,
not Source address text or provider bodies. Pending and failed counts appear in
search. Queue completion rejects changed evidence or reference versions.

## Search and grouping

Search uses stored, currently Available members and checked application evidence.
It performs no Source retrieval or destination checks. French text normalizes
case, accents and punctuation before stemming. Each meaningful term must match;
suggestions never change the query automatically. ROME hierarchy and appellations
come from the pinned official release documented in
[the search module](../src/modules/search/README.md).

Facets use OR within a facet and AND between facets and text. Missing fields
survive inactive facets; explicit Unspecified selects missing/unclassified data.
Fully remote requires explicit Source evidence. Hybrid uses its stated workplace.
Local, remote and broad sections count an opportunity once, and one Available
listing must independently satisfy every selected condition.

Primary selection considers every qualifying Available member, then prefers
evidenced direct publisher application, a complete listing, newest Source update
and stable listing ID. The selected member determines the group's single section
and marker; geography never substitutes fields from another member. Positive direct-publisher
evidence currently uses an explicit France Travail publisher/job identity and its
maintained official job URL. Unknown publisher/domain ownership receives no
preference. For this display choice, complete means an approved title plus
nonempty description/employer and parsed publication/update dates. This does not
add a completeness score to opportunity ranking. Details retain each Source's
values, links, dates, geography evidence and transformations; no fields are mixed.

Ranking follows lexical tiers, selected distance/recency order and stable
opportunity ID. Commune approximation adds 25 m only after relevance in Best
match/Newest; Nearest uses approximation as a tie-break after distance and
relevance. Remote and broad sections rank independently. Historic earliest
publication survives withdrawal and reappearance. Pages contain at most 50,
with explicit section-specific **Load 50 more** controls. Cursors bind query,
facets, sort, frozen cutoff, projection version and mutation generation. Expired
or changed evidence requires **Restart search**. `createSearch.rebuild()` and the
geography maintenance command rebuild the projection without remote requests.

Automatic grouping requires authoritative shared publisher/job identity or a
safeguarded job-specific URL with supporting agreement. Contract disagreement
remains a visible Source conflict for authoritative identity. Similarity alone
creates a Possible Duplicate. The separate review sheet requires a reason for
Merge/Keep separate; durable pair overrides survive reprocessing and sync churn.
All coincident-marker offsets are screen pixels; Source coordinates never move.

IGN PLAN.IGN attribution and normal browser caching remain visible. Tile failure
keeps search, lists and details usable and offers a manual OSM Standard fallback.
The app does not silently switch providers, download offline tiles or prefetch.

## Reproducible checks

Run `pnpm typecheck`, `pnpm build`, and `pnpm test`. The existing
`pnpm test:owner-journey` also runs Chromium, Compose restart/private-network and credential
exclusion checks. All database proof containers and volumes are disposable.

The owner command installs the required Chromium revision before running the
other checks and reuses its cached installation. First setup needs network
access. For standalone browser checks, run `pnpm exec playwright install chromium`,
then `pnpm build:client` and `pnpm test:browser`. If Playwright reports missing
Linux libraries, run `pnpm exec playwright install-deps chromium` using your
system's supported administrative setup. Playwright starts a real isolated
PostGIS database, production migrations and HTTP routes, and ingests authored
Source records.
The owner command downloads browsers without installing system packages. External
requests are blocked; a tile-free style exercises real MapLibre without
contacting IGN, OSM or job hosts. This is implementation proof, not a live Source
population claim. Browser checks cover desktop map/card focus, explicit pan,
coincident markers, 50-result pagination, 390 px layout, keyboard focus/trapping,
draft facets, unavailable tiles, Source detail and reasoned duplicate review.
Zoom proof uses native Chromium CSS zoom at 200% and a separate 640 px reflow
case. Owner acceptance still checks the actual browser zoom setting on real data.

For owner acceptance, use synchronized real data in **Job catalog**:

1. Search a known role with a commune/postal anchor and inspect an approximate
   commune result plus a precise Source point when supplied. Compare original
   and normalized coordinates, precision and reference version in Source detail.
2. Apply a ROME parent, contract, Work-Location Mode and Source filter. Confirm
   the displayed primary listing independently matches every selected condition.
3. Switch sorting, load another page and inspect remote/broad sections. Pan or
   zoom and confirm results stay unchanged until **Search this area**.
4. Check keyboard navigation, narrow List/Map switching and 200% browser zoom.
   Confirm map failure preserves the list, details and application links.
5. Inspect a Possible Duplicate and submit a reasoned decision only when the
   evidence supports it. Confirm Source differences remain visible.

The owner confirmed all applicable real-data checks, including actual 200%
browser zoom, on 2026-10-16. Ticket 31 is resolved; retain these steps for future
manual regression checks. Its closure audit records the current automated and
live-data evidence.

## Ticket 37 acceptance

The later France Travail full-discovery milestone has separate
[approved thresholds and current evidence](full-discovery-acceptance.md).
Run `pnpm test:discovery-live` against the loopback deployment for read-only real
search/detail/guarded-Apply, geography, duplicate review and basemap outage proof.
Run `pnpm benchmark:discovery` for the isolated authored 500k dataset, HTTP timing,
ingestion/replay, rebuild, restart and actual restore. Reports remain outside
Playwright's cleaned output directory. Historical Ticket 31 and Tickets 34–35
owner acceptance do not replace the new native zoom and final Ticket 37 signoff.
