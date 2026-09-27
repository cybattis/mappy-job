# Choose Runtime Architecture

Type: grilling
Status: resolved
Blocked by: 18, 19, 21

## Question

Which local runtime modules, storage, search, geospatial indexing, job execution, backup model, and cost envelope best implement the agreed product and ingestion contracts on one owner's machine without public deployment, multi-user access, or unnecessary infrastructure?

## Comments

- Architecture rationale: [`../../../docs/adr/0002-local-modular-monolith-with-postgis.md`](../../../docs/adr/0002-local-modular-monolith-with-postgis.md).

## Answer

Build local browser app at `127.0.0.1`, not Electron. One TypeScript modular monolith serves HTTP, built React/Vite UI, owner commands, scheduler, ingestion, and projection rebuild. Fastify is HTTP shell; MapLibre GL JS renders maps. Use one pnpm package with `src/client`, `src/server`, and deep `src/modules/*`, not monorepo/workspace split.

Deep modules are Source Ingestion, Job Catalog, Search/Map Query, Local Operations, and HTTP/UI shell. Each exposes small interface. Only persistence implementation touches PostgreSQL. Avoid package-per-entity and generic repository layers.

Use PostgreSQL/PostGIS for relational truth, French full-text search, `unaccent`, `pg_trgm`, GiST geography indexes, official geography imports, and atomic reconciliation. Use Kysely for typed SQL with explicit SQL for PostGIS/full-text operations. No SQLite, Elasticsearch, Redis, vector database, separate search process, or schema-synchronizing ORM.

One app process handles HTTP and background work; PostgreSQL is only separate process. Database advisory lock prevents concurrent jobs. Docker Compose starts app and PostGIS with persistent volumes and one command. Scheduler runs while Compose runs and catches missed freshness deadline immediately on startup. No OS daemon or OS-specific cron.

Bind app to loopback only and keep database inside Docker network. No login/account system. Reject non-local Host/Origin. Mobile layout means narrow local browser viewport, not separate phone/LAN access.

Backend alone contacts Source APIs and geocoder. Browser contacts IGN basemap assets and outbound application destinations. Source credentials never reach browser. Secrets live outside database.

Use IGN Geoplateforme PLAN.IGN vector style with visible attribution and normal browser caching. OSM Standard is manual low-volume fallback with its own attribution/policy. Basemap failure leaves list mode usable and never triggers silent provider switch.

Backups use versioned `pg_dump` custom format and verified restore tooling. Keep config separately without secrets. Zero mandatory paid infrastructure; local CPU/disk, Docker, approved public APIs, and IGN tiles only. Show disk usage and soft warning at 10 GB.

Search/map projection remains rebuildable. No distributed queue, worker fleet, hosted service, public deployment, or future-public architecture.
