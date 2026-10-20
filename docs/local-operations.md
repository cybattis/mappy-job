# Local Source operations and recovery

Use the existing Compose project and private environment file. Keep the database
and backup volumes. Do not use `down -v` for an application update.

```sh
docker compose up -d --build
```

Open `http://127.0.0.1:3081/#system` for operational details. The app opens Job
catalog by default; Sample atlas and Offline fixture preview are no longer UI
pages. Missing credentials or explicit Source approval leave real collection
unavailable; terms versions are informational. Credentials
belong only in the backend environment or supported private `_FILE` mounts. Never
paste them into a browser form, issue, log or command argument.

## Inspect and operate

System status shows both Sources, current permission, permitted operations and
domains, cadence, lifecycle counts, reconciliation deadlines, sanitized failures,
backup evidence, location-resolution counts and local data size. A compact status
badge links to this page; detailed warnings stay out of the catalog. The 10 GB warning measures database, archive and operational-log bytes;
it is a soft warning, not a reason to delete live data automatically.

France Travail currently collects **yesterday in Europe/Paris**. A complete bounded
day is not nationwide reconciliation. Available observations expire after 24 hours;
application-link checks have their own 24-hour deadline. Incomplete imports can
publish checked observations with a warning but cannot withdraw missing jobs or
advance nationwide reconciliation. La bonne alternance requires a current export
within 36 hours; its production collection adapter remains ticket 28 work. System
status explicitly reports that limitation rather than presenting an invented run.

- **Run now** and **Retry Source** use the same approved ingestion path as the
  scheduler. Durable rate-limit cooldowns also govern manual actions.
- **Dry run** performs bounded Source collection and validation without saving
  canonical records, ingestion receipts, checkpoints or freshness clocks.
- **Reset previous-day collection** starts the bounded day again from the first
  page. It preserves saved listings, private choices and nationwide evidence. It
  does not expand the owner's yesterday-only scope or delete the Source catalog.
- **Pause Source** immediately revokes permission for new publication and outbound
  links. An ongoing run rechecks permission before network access and commit.
  Resume is limited to a previously paused Source and waits for its active job to
  release the Source lock. Resume does not refresh old observations.
- **Rebuild search** replaces derived search data from retained Source facts and
  active owner corrections. Use it before considering a database restore.
- **Reprocess normalization** rebuilds versioned normalized fields and location
  evidence in transactions of at most 500 listings. It preserves Source originals,
  observation clocks, destination history and owner changes. Interruption can
  leave completed batches at the current normalization version; rerunning is safe.

Source collection and destination maintenance share a per-Source PostgreSQL
advisory lock. Different Sources remain independent. Search rebuild and database
replacement exclude canonical Source and owner writes through a shared maintenance
lock. A busy response means retry after the current action completes; it is not
permission to remove a lock or kill a database transaction.

API request attempts have a 30-second deadline and at most two retries against the
same request, with bounded exponential delay and jitter. Exhausted HTTP, timeout
or network retries fail without replaying already prepared pages inside the run.
Other eligible collection failures permit at most three total attempts. Supported
retry hints defer future runs; unsupported long hints stop collection for review.
Application-host Retry-After hints also persist across runs and restarts. Unsupported
hints remain paused for operator review; normal Retry and Reset never clear them.
A process restart does not provide a durable prepared-page resume checkpoint.

Daily destination maintenance uses bounded pinned HTTPS checks. Unsafe URLs,
blocked DNS, unsafe redirects and HTTP 404/410 suppress immediately. Transient
failures suppress after three failures spanning at least 24 hours. Recovery needs
two successes at least one hour apart; owner hides always require owner reversal.
Cached successes retain their original check time and cannot count as recovery.
Apply and original-listing actions recheck current evidence at click time.

## Backup evidence and retention

Startup makes a custom-format `pg_dump` before applying pending migrations to a
populated database. Successful synchronization also creates one daily backup;
publication and backup are separate boundaries, so a backup failure does not undo
a committed Source import. The maintenance pass retries a failed daily backup
after 15 minutes. System status reports the failure and retains previous copies.

A backup is accepted only after restoring the archive into a newly created
disposable database and reading the restored tables. The temporary database is
removed afterward. This requires the database role to have `CREATEDB` permission
and permission to restore the required extensions, plus compatible
`pg_dump`/`pg_restore` tools; the supplied Compose image provides
PostgreSQL 16 tools, matching the supplied server. PostgreSQL does not guarantee
restoring newer-client output into an older server ([pg_dump notes](https://www.postgresql.org/docs/16/app-pgdump.html#APP-PGDUMP-NOTES));
Alpine publishes the explicit [postgresql16-client package](https://pkgs.alpinelinux.org/package/v3.23/community/x86_64/postgresql16-client). Failure prevents migration or backup publication. It is not bypassed
by `pg_restore -l`.

Published archives have a SHA-256 verification receipt recording the actual
disposable restore time and migration version. Listing an archive's contents alone
does not create that receipt. Partial files and archives without matching evidence
are not offered for restore. Retention preserves seven accepted copies; invalid
or legacy archives cannot displace those copies. A successful pre-restore backup
is protected during retention. Backups contain private owner data and must stay
in the private backup volume.

## Restore

First try **Rebuild search**. For a database restore, pause Sources, wait until
current collection and maintenance finish, select a verified backup and type the
displayed `RESTORE <backup-name>` confirmation. Restore replaces all Source and
private owner data with that snapshot. The app creates and verifies a new recovery
backup before replacement. Replacement uses one PostgreSQL transaction: failure
leaves the previous database intact, and the recovery archive remains available.
The global maintenance lock rejects concurrent canonical writes. Read requests
may wait or return a temporary service-unavailable result during replacement.

The browser restores only archives matching the current application schema.
For an older schema, stop the app service, preserve both volumes, and use a
separate disposable database to inspect and restore the selected archive first.
Run the matching application migration command against that restored database,
with its own private backup directory, before selecting it as the application
database. Keep the original database and its most recent verified archive until
the restored catalog, owner choices and Source permissions pass inspection. Do
not restore an older archive over a running application or fabricate a receipt.

After restoration inspect Source approval, counts, freshness, owner changes and
the last synchronization receipt before resuming a paused Source. Restoring an
older observation does not make it fresh; existing URL and freshness guards still
apply. Start a new previous-day collection if current evidence is missing.

## Logs and interruption

Operational logs contain only fixed event/action names, a Source key and UTC time.
They retain at most 14 days and two MiB. They exclude credentials, exception text,
URLs, Source bodies and owner reasons. Failed ingestion metadata is sanitized and
removed after 24 hours; raw provider payloads are not archived. The Source page's
bounded `failure` and counts are the useful report to share when diagnosing a run.

Collection and destination checking prepare work before canonical transactions.
Interruption before publication preserves the prior catalog and checkpoint;
interruption after commit preserves the committed receipt. Private corrections
and reversals commit with minimal audit entries. Withdrawals immediately remove
public body/contact data and search projection; minimal tombstones remain for 90
days. Private Source-identity choices survive tombstone purge and reappearance.
An unfinished `.partial` dump is never a restore option and cannot prune accepted
copies. A crash after a committed import but before backup creation is recovered
by the next maintenance pass. Compose restart preserves the database and backups.

## Owner acceptance

Use a representative current real listing. Confirm Source/publisher, dates,
original timezone evidence, precision, normalization disclosures, attribution and
license. Confirm **Apply on &lt;domain&gt;** warns about Source sign-in and follows
the guarded destination. Save a private title correction with a reason, search
for it, check that Source originals remain intact, then reverse it from **Local
changes**. Hide only one Source member of a grouped result and reverse that hide.

Inspect System status, perform a dry run, rebuild search, reprocess normalization,
pause and resume an approved Source, and inspect the latest real restore receipt.
Full replacement is tested against disposable data; do not replace the owner's
database merely to satisfy a checklist. Source-specific La bonne alternance live
collection acceptance is deferred to ticket 28's production adapter and approval;
the owner's 2026-10-19 scope decision excludes it from ticket 36's current MVP
acceptance. Ticket 36's supported France Travail and shared maintenance controls
are complete; this does not claim production La bonne alternance collection.
