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

## Remaining implementation blockers

- Live transport: real authenticated France Travail and LBA retrieval, credential
  handling, quotas/retries/cancellation, and live collection wiring are not shipped.
- Full France Travail coverage: bounded single-partition adapter cannot prove
  exhaustive nationwide/snapshot coverage and must not claim full reconciliation.
- Canonical merge: live staging stores evidence only; verified finalization into
  canonical listings/opportunities, checkpoint advancement, and Source-wide merge
  remain to be wired. Offline fixture ingestion is not live completion.
- Lifecycle: live complete/incremental evidence, freshness, withdrawal/deletion,
  reinstatement, removal controls, and safe publication need end-to-end validation.

Runtime readiness reports prerequisites, not completion of these live features.
Legal metadata review is deferred work, not the custom acceptance runtime gate.
