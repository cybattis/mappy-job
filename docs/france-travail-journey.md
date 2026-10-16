# France Travail synchronization journey

## Current live collection policy

The owner's latest 2026-10-16 override limits manual, CLI and scheduled fetches
to listings published yesterday, from midnight to midnight in Europe/Paris.
The frozen half-open bounds include the final fractional second and exclude the
following midnight; daylight-saving days contain 23 or 25 hours as appropriate.
Every request retains those bounds. Out-of-window and unknown dates remain
excluded. A complete traversal is a completed incremental day collection, with
one completed publication-window partition and no nationwide coverage claim.
Its checkpoint and the last nationwide reconciliation remain unchanged, and
omitted listings are not withdrawn. A completed day waits until the next Paris
calendar day before automatic collection; manual Run now remains available.

A transient application-link failure no longer aborts an observation import or
replays successful checks. That listing is stored with pending destination
evidence and remains suppressed, with a sanitized failure code. Successfully
checked listings can be Available when the batch commits. Missing Source pages,
coverage anomalies and malformed records still cannot be declared complete.
The Source page distinguishes day completion from nationwide coverage. The
lower-level nationwide capability is covered by the isolated proof below.

Run the isolated offline journey from the repository root:

```sh
pnpm test:france-travail-journey
```

The journey requires Node.js, installed project dependencies, Docker, and the `postgis/postgis:16-3.4-alpine` image. It starts a disposable PostGIS database on a randomly selected loopback port, runs the production migrations, and destroys the database when the test finishes. It does not read the owner's `.env`, use the owner's database, or contact France Travail.

The replay contains 3,201 authored records, exceeding the provider's 3,150-result offset window. It includes metropolitan Paris and Réunion. The production synchronization function runs the production OAuth and search transport against a sanitized fetch replay. The replay validates the fixed OAuth authority, fixed data API authority, requested scope, authorization header, explicit range, and disabled redirects. It returns HTTP 200, 206, and 204 responses with production-shaped content ranges. The exhaustive collector must conserve identities across its date partitions and complete two matching walks before ingestion can publish the records.

The production destination checker receives a simulated public DNS result and HEAD response. The test checks the destination hostname, selected public address, official listing URL, and manual redirect policy. Synchronization itself makes the listings available and their destinations valid; the journey does not manually promote database rows.

The test then starts the actual HTTP server and renders `CatalogPanel` against that server. It selects a catalog entry and checks the description, employer information, salary, experience, working time, normalized codes, publication/update/observation/check dates, Source attribution, license, local France Travail logo, and official Apply link. The Apply link opens a new tab with `noopener noreferrer`. Contact names are omitted from display.

Reusing the same run key must make zero additional upstream or destination requests and leave every canonical row and receipt unchanged. A new run with identical records must preserve listing identities and hashes, opportunities, memberships, and history. Collection failure, an unresolved previous listing detail, and a SQL trigger failure must preserve the entire canonical snapshot and checkpoint. Under the latest owner override, transient destination-check failures instead retain pending destinations and suppress affected listings without aborting other validated observations. Each failed attempt may create only its sanitized failure receipt.

The test allows 180 seconds for Docker startup, migrations, repeated collection, and real SQL transactions. This is an offline integration proof, not evidence that live provider credentials, current live responses, or live destination availability work.

## Collection evidence and bounds

Manual and scheduled synchronization retry a short HTTP 429 or transient 5xx
response at the affected request, at most twice, respecting `Retry-After` up to
two seconds. A recovered request retains already prepared observations and
does not repeat collection or destination checks. Exhausted HTTP retries do
not start another whole collection. Remaining Source cooldown hints are
persisted and also block early manual retries after restart. Longer supported
hints defer collection immediately; unsupported hints retain the existing pause
behavior. Network and other eligible collection failures keep their separate
bounded whole-run retries. The report's `attempts` and `retries` count whole
collections; `rateLimits` counts observed rate-limit diagnostics.

Search results are partitioned by creation time, then by origin, occupation, and
contract when a time bucket remains overloaded. Partitions within the 3,150-result
window use validated 150-row pages rather than discarding overloaded single-second
buckets. Each partition must conserve its
parent's unique identities and record hashes. Adjacent-second buckets remain
intact during categorical partitioning so fractional timestamps are not lost.
Complete reconciliation requires two full traversals with exactly the same
identities and content hashes. Root counts must match between unfiltered search
and the full creation-date range. Separate requests that disagree are retried
using at most three fresh pairs. Short responses and responses containing one
extra row are likewise retried with the identical query up to three times.

At the owner's request, a remaining one-record count difference permits a
partial import of validated observed listings. This applies to page lengths,
root totals, paginated totals and traversal counts. Aggregate partition counts
can differ by more than one because individual gaps accumulate across pages and
child partitions. Any aggregate partition count mismatch marks the import
partial rather than discarding validated observations. Pagination
advances by the advertised range, keeping valid extra rows and deduplicating
identical overlaps. Larger per-page or request-total gaps, malformed ranges,
duplicate identities within a page, and conflicting content still fail. Present
parent samples retain their content validation even during partial collection.

Malformed listing records are quarantined rather than aborting the collection.
Missing, unsafe or oversized identities produce anonymous `invalid-record`
observations; missing titles retain only the safe identity and a fixed rejection
code. Rejected payloads are never stored or published. The run reports
`quarantined` counts and commits valid observations as partial evidence,
preserving existing listings represented by rejected records. Only France
Travail opts into this partial-write policy; failed retrieval, invalid terminal
evidence and other Sources retain their existing atomic rejection behavior.

Partial imports commit atomically with `complete=false`, no coverage proof and
no proposed checkpoint. Missing listings remain unchanged; previous-ID deletion
checks are skipped. The database revision advances to fence concurrent writers,
but checkpoint, last complete reconciliation and its deadline do not. Under the
owner's partial-availability override, individually validated observations can
remain searchable for 24 hours after observation when active application checks,
territorial rules and suppression permit it. Missing and rejected listings keep
their prior observation time and expire normally. The Source page and catalog
warning disclose incomplete coverage; Source health remains degraded until
complete coverage is restored. Other Sources retain their existing freshness
and incomplete-run persistence policies.

During a running attempt, the Source page shows fetched, accepted and quarantined
counts, the collection or save phase, and `progress.updatedAt`. Progress is
persisted at most once every five seconds during collection, and immediately on
entry to the save phase; the page polls every 30 seconds. Successful coverage
requests update activity even when they produce no new observations. Counts
restart at zero on each retry, and no previous attempt's receipt is presented as
the current receipt. Counts do not indicate committed catalog changes: writes
remain atomic at the end. Older reports without progress remain readable. An
unchanged fetched count alone does not prove that collection has stopped.

A complete committed receipt retains the sanitized collection manifest, approved policy
fingerprint, traversal count, verified partition count, record count, and a
deterministic digest of the complete identity/content evidence.
This proves stable observed nationwide coverage; the API supplies no documented
atomic snapshot token. Conflicting or unsplittable views fail without publication.
Absence from search never proves withdrawal. Previously committed IDs missing
from search require the documented detail endpoint's 204 response; an available
detail is retained, and an unknown detail result fails the run.

The private SQLite proof index stores only identities, hashes, and partition
membership. Source bodies remain transient. The first traversal streams curated
observations to core ingestion, which validates and redacts them before writing a
private prepared spool. No canonical transaction remains open during retrieval or
destination checks. Both paths enforce 2,000,000-record and 8 GiB disk budgets;
the proof index uses an 8 MiB SQLite cache. These are explicit bounds, not a claim
of constant total process memory or a measured production synchronization time.
The final atomic transaction includes all approved records, destination checks,
Source evidence, and the captured UTC checkpoint. Cancellation, incomplete
evidence, content drift, unknown identity, approval changes, and SQL failures
cannot advance that checkpoint. Only authorized partial imports with valid
terminal evidence can update observed listings; failed runs preserve the catalog.

Failed run receipts contain fixed codes and counts. The application removes
failed diagnostics older than 24 hours at startup and once per minute, and manual
ingestion performs the same cleanup. Completed replay receipts are preserved.
Cleanup resumes at startup after downtime. Private staging files are removed on
success, failure, cancellation, and iterator termination; a process crash or a
persistent filesystem error can require cleanup of private temporary files.

## Runtime secrets and Source display

Supply `FRANCE_TRAVAIL_CLIENT_ID` and `FRANCE_TRAVAIL_CLIENT_SECRET` in the backend
runtime environment, or omit those variables and set
`FRANCE_TRAVAIL_CLIENT_ID_FILE` and `FRANCE_TRAVAIL_CLIENT_SECRET_FILE` to mounted
secret paths. Do not set both a value and a file for the same credential. Files
must contain a complete UTF-8 secret, with at most one trailing newline. Values
are bounded to 4,096 characters and validated without returning paths or contents
in errors. Missing credentials permit offline startup with degraded readiness,
but synchronization requires a complete credential pair and valid Source approval.
Mount files only into the running container; do not copy secrets into its build
context. For Compose, use a local override to mount files and replace the default
value environment entries with the file environment entries.

The [v2 Source policy](source-registry-contracts-v2.md) documents the exact
application gateway and the reversible default-domain upgrade. The application
action can use the exact Source-supplied official gateway in `origineOffre.urlOrigine`
when contact fields omit an approved link; no destination is synthesized and
active application checks remain mandatory. Full functional
detail includes description, employer, salary, qualifications, training, languages,
licences, skills, working time, working conditions, accessibility, industry,
positions, and publisher evidence when supplied. Contact details, external
images, external links, and unsupported fields are explicitly omitted. Ordinary
multiline descriptions are preserved. Unsafe embedded URLs are redacted with
field-level transformation disclosures.

The local logo is the official France Travail mark retrieved from the homepage's
[maintained favicon asset](https://cdn.francetravail.fr/studio/logos/marque/favicon/favicon.svg).
It contains only static SVG paths and does not fetch an ingested image URL.

## Explicit live synchronization

For a deliberate live run, first configure the intended database and France Travail credentials through the documented secret configuration. Apply migrations and confirm that the source registry authorizes France Travail synchronization and its required domains. Then run:

```sh
pnpm exec tsx src/server/commands/synchronize-france-travail.ts --manual --run-id owner-ft-sync-001
```

This command performs real provider requests and writes the intended database. Keep the run ID when retrying a completed run to obtain its committed receipt without repeating collection. Use a new run ID for a new synchronization. Do not put credentials in the command line or commit them. The offline journey does not execute this live command.
