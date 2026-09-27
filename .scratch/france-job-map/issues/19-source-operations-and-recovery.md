# Define Source Operations and Recovery

Type: grilling
Status: resolved
Blocked by: 18

## Question

Which health metrics, alerts, dashboards, runbooks, credential and terms checks, replay controls, correction paths, backup expectations, and recovery objectives make Source ingestion and listing state operable by one private MVP owner without hiding stale or corrupt data?

## Comments

## Answer

Use local `System status` page plus sanitized rotating structured logs. Status shows each Source's last successful complete reconciliation, next freshness deadline, current health, counts, last error, and `Run now`. No external monitoring, telemetry SaaS, distributed tracing, pager, email, or push infrastructure.

Persistent in-app banner appears for degraded or stale Source, sync failure, credential failure, migration failure, or backup failure. Optional OS notification is future work.

Owner controls are `Run now`, `Dry run`, `Retry failed Source`, `Rebuild search`, `Reprocess normalization`, `Restore backup`, and `Reset Source from full reconciliation`. Destructive actions show preview and explicit confirmation.

Validate credentials at startup and each sync. Secrets stay outside database. Record accepted terms/license version; configured version change requires manual confirmation. No automated legal-monitoring system.

Automatic backup runs before every migration and once daily after successful sync. Keep seven daily copies in configurable local directory, preferably another disk or synced folder. Exclude secrets. Backup counts as successful only when it opens and passes database integrity check.

Search/map projection is disposable and rebuilt first. Restore backup only for canonical-store corruption, failed migration, or lost local decisions. Source data can be re-ingested; backups primarily protect overrides, grouping decisions, and configuration.

Failed sync receives three bounded retries with exponential backoff and jitter, respecting Source retry/rate-limit hints. Then mark Source degraded and wait for manual retry or next scheduled run. Never loop indefinitely.

Keep sanitized structured logs for 14 days under size cap. Never log credentials, full descriptions, personal contacts, raw payloads, or application URLs containing tokens.

Maintain one concise local Markdown runbook for credential failure, quota/rate limit, incomplete reconciliation, stale Source, bad migration, corrupted projection, restore, and full rebuild. No ticketing or on-call process.
