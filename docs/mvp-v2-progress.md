# MVP v2 progress

## Owner policy override

Owner direction supersedes the old issue acceptance requirements for custom
accepted terms versions. Missing acceptance, placeholder terms metadata, version
mismatch, and changes to captured terms metadata are no longer runtime
authorization blockers in permission checks, readiness, catalog reads, or staging.
This is a runtime policy change, not a claim of legal clearance or new Source
approval. Historical issue/research conclusions remain unchanged; legal metadata
review is deferred.

Source Registry structural fields and explicit approval remain required. Revoked,
paused, unknown, or invalid Sources remain blocked. Credential checks, permitted
operations/domains, positive URL rules, freshness, suppression, and transaction
identity/revision checks remain fail-closed. Optional acceptance environment
variables/types remain compatible but do not authorize anything. Legacy staging
terms columns retain informational metadata; `not-required` means no accepted
version captured, not approval. No registry approvals or migrations changed.

## Verified slice

Baseline: `c5b4d9e`. This slice removes terms gates and adds regressions for missing,
blank, mismatched, placeholder, and changed terms; revoked/invalid registry and
URL-safety regressions remain in place. Owner-provided catalog JSON remains
untouched and excluded from staging. No network transports added.

Verification for this slice: 68 focused tests across 7 suites and all 406 tests
across 27 suites pass; typecheck, production build, and `git diff --check` pass.
Vite reports a nonblocking large-chunk warning; no dependencies changed.

Keep commits small and regularly verified: focused regressions, full tests,
typecheck, build, and `git diff --check` must pass before each implementation
commit. Record verification results with each progress update; Git history is the
canonical commit ledger.

## France Travail backend transport slice

Baseline: `36435ed`. Backend-only OAuth2 client-credentials and search transport
now feed the existing France Travail adapter. Fixed official endpoints and scope;
range validation permits at most 150 results, start <= 3000, end <= 3149. Current
Source Registry approval/domain/operation checks run before every token or search
request, including retries, cached-token pages, and the single 401 refresh. Tokens
stay in process memory; credentials come from runtime environment only. No client
exposure, DB/staging/checkpoint/canonical writes, or scheduler added.

Each attempt has a 10-second timeout covering approval, fetch and body reading.
Token bodies cap at 16 KiB; search bodies at 8 MiB, including streamed responses.
Redirects are rejected. Only 429/5xx retry, at most twice per HTTP operation, with
backoff/Retry-After capped at 2 seconds. A search 401 permits one approved token
refresh and GET replay. Network/provider errors and command output use fixed codes
or counts/flags, never raw listing values, tokens or credential values.

Explicit manual invocation, after separate owner authorization for a live run:

```sh
# Supply credentials securely in process environment, never as command arguments.
# Required: DATABASE_URL, FRANCE_TRAVAIL_CLIENT_ID, FRANCE_TRAVAIL_CLIENT_SECRET.
pnpm exec tsx src/server/commands/collect-france-travail.ts --manual
# Or, after pnpm build:
node dist/server/commands/collect-france-travail.js --manual
```

Command reads the registry only and prints a count-only sanitized summary on
successful bounded collection. `status=incomplete` and `complete=false` remain
unconditional. Any `retrievalFailures > 0`, including denied authorization or
missing credentials, rejects collection with `FRANCE_TRAVAIL_COLLECTION_FAILED`;
the CLI prints that fixed failure code and exits nonzero, never a success summary.
A covered bounded partition is not nationwide coverage or full synchronization.
No live API call or credentialed smoke probe performed. Owner catalog JSON remains
unchanged/untracked.

Verification: 61 focused tests across 2 suites and all 467 tests across 29 suites
pass; typecheck, production build, and `git diff --check` pass. Vite retains its
nonblocking large-chunk warning. Tests use fake fetch/responses and no real API
credentials or France Travail network calls. No dependencies changed.

## Transport policy and manual-command follow-up

OAuth credential authority and Source data domains are distinct trust boundaries.
The fixed HTTPS credential endpoint is
`https://entreprise.francetravail.fr/connexion/oauth2/access_token?realm=/partenaire`.
`entreprise.francetravail.fr` is separately trusted by backend transport policy for
OAuth client credentials only; it need not be added to Source Registry
`permitted_domains`. Caller options, environment, and registry entries cannot
replace the OAuth URL. Redirects remain blocked. The data endpoint remains fixed
at `https://api.francetravail.io/partenaire/offresdemploi/v2/offres/search`;
Source Registry must still explicitly approve France Travail, permit authenticated
API ingestion, and include `api.francetravail.io` for data calls. Current Source
approval/operation/data-domain policy still gates every token and search attempt.
No registry change or artificial token-host approval blocker is introduced.

Regressions cover runtime endpoint-override attempts, authorization denial,
missing credentials, revocation, registry exceptions, retrieval failure after
observations, and cancellation during stalled fetch/body reads. Successful bounded
collection retains count-only incomplete output; no canonical mutation is added.

Verification: 65 focused tests across 2 suites and all 471 tests across 29 suites
pass; typecheck, production build, and `git diff --check` pass. Vite retains its
nonblocking large-chunk warning. No live requests, credentials, new dependencies,
or owner catalog changes.

## Owner-authorized one-row live smoke probe

2026-10-01, baseline `0a2b9f0`. Temporary probe command (script removed in
`finally`; not a supported CLI or broad collector):

```sh
env -u NODE_DEBUG -u NODE_OPTIONS pnpm exec tsx /mnt/mappy-job/.ft-live-smoke.ts
```

Purpose: check real OAuth/search transport and one response shape, not ingest or
prove coverage. Used `startIsolatedPostgis` and `runMigrations` with disposable
backup; migration-seeded approved France Travail registry was reread through
`evaluateSourcePermission` before every request. Owner `.env` loaded only through
`process.loadEnvFile`; owner DB and `.env` unchanged. Existing secure transport,
fixed official endpoints, environment credentials, and range `0-0` only. Fetch
observer allowed each endpoint once and stopped on HTTP failure, preventing
retries/401 refresh for this probe. No canonical/staging/checkpoint writes.

Sanitized evidence: token HTTP `200`; search HTTP `206`; validated Content-Range
`offres 0-0/488498`; result count `1`. Adapter-required `id` and `intitule` present
as strings. Documented `dateCreation`, `dateActualisation`, `typeContrat`, and
`romeCode` present as strings; `lieuTravail`, `entreprise`, `origineOffre`, and
`contact` present as objects. Location latitude/longitude present as numbers;
commune/postal code/label present as strings. `origineOffre.urlOrigine` present as
string with allowlisted hostname `candidat.francetravail.fr`;
`contact.urlPostulation` present as string, hostname withheld by positive allowlist.
No response field contents, description, raw JSON, other headers, credentials, or
tokens printed or retained. Probe exited `0`, no failure code. `finally` closed DB,
stopped disposable container (absence checked), deleted backup directory and
script. No concrete transport contract mismatch observed; no production changes.

Limits: one row only; no value/date/URL validation or partner-destination proof,
no pagination/retry/refresh exercise, no staging/publication/lifecycle validation,
no nationwide completeness proof. Reported total is not coverage evidence.
Verification: live command and `git diff --check` pass; doc-only update, automated
suites not rerun.

## Remaining implementation blockers

- Live transport: LBA authenticated retrieval and live ingestion/staging/finalization
  wiring remain unshipped. France Travail transport passed an owner-authorized
  one-row live smoke probe; live end-to-end ingestion remains unverified.
- Full France Travail coverage: bounded single-partition adapter cannot prove
  exhaustive nationwide/snapshot coverage and must not claim full reconciliation.
- Canonical merge: live staging stores evidence only; verified finalization into
  canonical listings/opportunities, checkpoint advancement, and Source-wide merge
  remain to be wired. Offline fixture ingestion is not live completion.
- Lifecycle: live complete/incremental evidence, freshness, withdrawal/deletion,
  reinstatement, removal controls, and safe publication need end-to-end validation.

Runtime readiness reports prerequisites, not completion of these live features.
Legal metadata review is deferred work, not the custom acceptance runtime gate.
