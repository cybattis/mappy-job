# Local Modular Monolith with PostgreSQL and PostGIS

The MVP runs as one private local TypeScript app served on loopback, with React/Vite UI, Fastify, MapLibre, and one PostgreSQL/PostGIS database under Docker Compose. PostgreSQL is heavier than SQLite, but it provides required nationwide geospatial queries, official geometry imports, French full-text search, and atomic Source reconciliation without separate search or GIS infrastructure.

## Considered Options

- Electron was rejected because browser-local use avoids desktop packaging and update complexity.
- SQLite/SpatiaLite was rejected because PostGIS better matches required geography imports, indexed radius queries, and spatial tooling.
- Separate workers, Redis, Elasticsearch, and hosted services were rejected because one owner and one machine do not need distributed infrastructure.

## Consequences

One app process serves HTTP/UI and runs scheduled ingestion; PostgreSQL is the only separate process. Docker Compose provides one startup command and persistent volumes. App binds to `127.0.0.1`, has no account system, uses no paid infrastructure, and remains usable in list mode when external basemap fails.
