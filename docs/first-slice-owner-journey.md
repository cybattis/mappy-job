# First-slice owner journey

Run the complete repeatable acceptance proof from the repository root:

```sh
pnpm test:owner-journey
```

The command requires Node 24+, pnpm, Docker with Compose, Chromium's system libraries, and unused local ports 3097 and 3098. It installs the Playwright-required Chromium revision first, reusing an existing cached installation; first setup requires network access. It then typechecks and builds the application, runs the complete module/database/HTTP/UI suite and Chromium journeys, followed by the disposable Compose foundation and credential-exclusion proofs. Those scripts own and clean up their containers, volumes, temporary files, and proof images. The command disables automatic Source synchronization in the Compose proofs and disables Compose's implicit `.env` discovery. France Travail HTTP responses, credentials, DNS answers, and destination checks in the acceptance journey are authored fixtures. No real Source API or application destination is contacted, and the owner's database and credentials are not selected.

For standalone browser checks, install Chromium with `pnpm exec playwright install chromium` before running `pnpm test:browser`. If Playwright reports missing Linux libraries, install them with `pnpm exec playwright install-deps chromium` using your system's administrative setup. Browser downloads do not install system packages.

For a focused repeat of the new owner journey after building the application, run `pnpm test:first-slice-journey`. The nationwide 3,201-record collector proof remains available as `pnpm test:france-travail-journey` and also runs in the complete suite.

## Starting the real local application

Supply backend credentials in a private environment file using the variable names documented in `.env.example`, then run:

```sh
docker compose --project-name mappy-job-first-slice --env-file /absolute/path/to/private.env up --build
```

A new project starts with a clean private database and backup volume. Startup applies migrations only after a verified backup and starts the France Travail scheduler when credentials and Source approval permit it. Open `http://127.0.0.1:3081` (or the configured `APP_PORT`). Select **France Travail synchronization**, or open `http://127.0.0.1:3081/#france-travail`, for Source health, counts, freshness deadlines, run details and **Run now**. Manual, CLI and scheduled jobs currently fetch only listings published yesterday between Europe/Paris midnights, under the owner’s 2026-10-16 override. The catalog becomes usable after a completed bounded day collection; nationwide coverage remains explicitly incomplete. Inspect synchronization evidence before selecting **Job catalog**. The catalog keeps a compact degradation warning linking to the synchronization page; background status polling continues across pages and clears selected Apply links when evidence changes. **Run now** uses the same previous-day synchronization boundary, including when complete reconciliation is overdue.

This live startup writes the project's configured database and contacts the France Travail API and permitted application destinations. It is documented for the owner to run; the repeatable acceptance proof does not run it. Keep `FRANCE_TRAVAIL_SYNC_ENABLED` enabled for live collection. Setting it to `false` disables automatic scheduling; explicit manual synchronization remains available when credentials and Source approval permit it. Mounted credentials use the `_FILE` alternatives documented in `.env.example` with a local Compose override.

To apply application fixes to an existing project, keep the same project name and private environment file and rebuild its application service:

```sh
docker compose --project-name mappy-job-first-slice --env-file /absolute/path/to/private.env up -d --build app
```

Application-link checks use four concurrent workers and a private reusable HTTPS
connection pool per synchronization run. Set `FRANCE_TRAVAIL_LINK_CHECK_CONCURRENCY`
in the private environment file to any integer from `1` to `16`, then recreate the
application service to apply it. For the default Compose project, a one-off
configuration override is:

```sh
FRANCE_TRAVAIL_LINK_CHECK_CONCURRENCY=8 docker compose up -d --no-deps app
```

Start with the default `4`; reduce the value if application destinations rate-limit
checks. The setting bounds active checks and pooled HTTPS sockets. A destination
429 imposes a per-host cooldown: short hints are awaited, while long or unsupported
hints leave subsequent checks pending without sending more requests during that
run. Pending listings remain suppressed and can be checked by a later collection.

An exact approved application URL for the same Source listing can reuse a stored
successful check less than 24 hours old. Reuse keeps its original check time;
changed URLs, expired/future checks, pending checks and failures need a new check.
Publication revalidates cached evidence inside the write transaction, so an
intervening invalidation cannot make a listing available. Source approval,
DNS/IP pinning, certificate verification and redirect restrictions still apply.

After a failed manual synchronization, inspect **Last sanitized error** and expand **Last synchronization run** on the France Travail page. Authentication and API-access errors identify credential or application-access failures and stop after one attempt. Temporary network, timeout, retryable HTTP and incomplete-coverage failures retain bounded retries. The run's optional `failure` records only a validated reason and HTTP status; provider bodies, credentials and exception text remain excluded. Existing generic failure codes may describe runs made before this fix; retry after rebuilding to obtain current evidence. Failed collection preserves the previously committed catalog and checkpoint.

For `FRANCE_TRAVAIL_COVERAGE_INCOMPLETE`, newer runs also report
`failure.coverage.check` and optional bounded `expected`/`observed` numbers.
The page explains whether pagination, date-filter counts, partition membership,
changing records or differing traversals prevented coverage proof. These details
contain no listing identities, provider bodies or credentials. Older failed runs
lack this check: rebuild the existing application service, run synchronization
again, and share the sanitized run report to diagnose the live cause. A coverage
failure retains the previous catalog and checkpoint.

## What the acceptance journey proves

The small first-slice journey starts an isolated real PostGIS database, applies the production migrations with verified backup hooks, serves the built client and real HTTP endpoints, and invokes the production operations manager and Source Ingestion interface. It verifies four exact authored listings, stable identities, content hashes, original and normalized values, normalization provenance, commune precision (including Réunion), supplied official application URLs, checked destinations, curated details, omitted contacts, and attribution.

The browser component journey inspects a France Travail Job Listing, its dates, license and location disclosure, and its permitted `Apply on candidat.francetravail.fr` link with a separate browsing context and `noopener noreferrer`. It asserts factual Source evidence without a claim that jobs were verified live.

Replaying a completed operation leaves canonical state and ingestion receipts unchanged and makes no upstream requests. A previous-day update reobserves eligible authored records, preserves the committed checkpoint and complete-reconciliation freshness, and retains unseen identities. Malformed records are quarantined; a valid terminal partial import may save other observed records without advancing the complete checkpoint or withdrawing missing jobs. Failed retrieval and unexpected provider exceptions preserve canonical records and checkpoint; failed operation status contains only sanitized error codes.

The separate nationwide module proof confirms deletions through detail responses and removes body, normalized values, destinations, and location projection while retaining a minimal tombstone. The current previous-day live workflow never treats omitted listings as deletions. France Travail listings become stale after 24 hours without a validated observation, disappear from list/detail, and cause the mounted status poll to clear a selected Apply link. A new checked observation can restore its listing during an incremental or partial import; missing and rejected jobs are not refreshed. Incomplete Source coverage remains degraded. Recovery preserves explicit owner suppression, and a listing without a permitted, successfully checked application gateway remains suppressed.

A verified post-recovery backup restores canonical and checkpoint evidence without fixture credentials, raw provider exception text, or omitted contact data. Restarting PostgreSQL, the HTTP server, and the operations manager preserves canonical state, committed checkpoint, operation report, and scheduling cooldown. The separate Compose proof verifies real application-process restart and private database networking. The credential-exclusion proof scans actual builder context, served browser assets, HTTP responses, database, application logs, and decoded backups with credential sentinels.

## Limits

Authored replay is implementation evidence, not evidence of a live nationwide France Travail run. Two matching traversals prove stable observed coverage; the API supplies no atomic snapshot token. Mutable, inconsistent, malformed, or unsplittable views fail closed. Explicit absence is confirmed through detail retrieval before withdrawal.

The API exposes creation-date partition filters. Live collection now sends a UTC minimum and maximum creation date on every request, limited to yesterday in Europe/Paris. It locally rejects older, future or undated observations, does not refresh the complete-reconciliation clock, and never infers deletions from unseen records.

Scheduling checks once per minute and collects the previous calendar day at startup and after the next Paris midnight once a day completes; incomplete or failed collection retains its 15-minute recovery cadence. Full reconciliation is not attempted under the current owner override. One advisory lock spans retrieval, publication, and bounded retry backoff. Eligible collection failures receive at most two whole-run retries with exponential backoff and jitter. Short HTTP 429/5xx responses, API timeouts and network failures are retried at the affected request up to twice, preserving prepared observations. Each API request attempt has a 30-second deadline, including authorization and response-body reading. Exhausted HTTP, timeout or network retries do not replay collection; they fail the run, preserve the previously committed catalog, and retain the recovery cadence. A later scheduled or manual run starts a new collection; prepared work is not a durable resume checkpoint across failed runs or process restarts. Remaining cooldown hints after exhausted HTTP retries also defer manual and scheduled work. Source retry delays longer than two seconds defer future collection without a blocking wait; that deadline survives restart and also guards Run now. Delays beyond the supported 24-hour range pause synchronization for operator review rather than retrying before the Source permits it.

The app now opens Job catalog directly. Sample atlas and Offline fixture preview
were removed from navigation; authored fixtures remain available to automated proofs.
A small status badge opens System status for Source warnings and location-resolution counts. Geography and real search/map interaction are now documented in the [real search journey](real-search-journey.md). After opening **Job catalog**, enter a role, select a commune/postal pair or apply a facet, then select **Search**; the real catalog no longer loads an unconstrained list. Live La bonne alternance synchronization and the broader operations dashboard remain governed by their own tickets.
