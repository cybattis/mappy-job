# Mappy Job

Mappy Job is a local web app for finding jobs in France. Search by keyword,
choose a commune or the center of the map, and narrow the results by distance
and contract type. Open a listing to follow its application link.

## Run locally

Install Docker with Docker Compose, then run these commands from the repository
root. Skip the copy step if you already have a private `.env` file.

```sh
cp -n .env.example .env
docker compose up -d --build
```

Open the [job catalog](http://127.0.0.1:3081/#catalog). Compose starts the app
and a PostgreSQL database with PostGIS. Check [System status](http://127.0.0.1:3081/#system)
for database readiness and source permissions.

**The catalog starts empty.** You can inspect the app without credentials.
To collect France Travail listings, set `FRANCE_TRAVAIL_CLIENT_ID` and
`FRANCE_TRAVAIL_CLIENT_SECRET` in your private `.env`, then run
`docker compose up -d` again. Collection also requires valid approval in the
[Source Registry](docs/source-registry-contracts-v2.md).

Automatic synchronization is enabled by default. Each run fetches listings
published **yesterday in Paris time**, so results cover only part of the market.
For manual collection, set `FRANCE_TRAVAIL_SYNC_ENABLED=false` before startup
and use **Run now** in System status.

After an import, enter a keyword or select a commune and postal code, then
choose **Search**. When changing filters, choose **Apply filters** followed by
**Search**.

Stop the app with `docker compose down`. Avoid `-v` because it removes the
database and backup volumes.

## Development

The frontend uses React and MapLibre. The Fastify server queries PostGIS
through Kysely. For local checks, use Node.js 24 or newer and pnpm 12.6.0.

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
```

## Further reading

- [Search and map controls](docs/real-search-journey.md)
- [France Travail synchronization and coverage](docs/france-travail-journey.md)
- [Local operations, backups, and recovery](docs/local-operations.md)
- [Project terminology](CONTEXT.md) and [backlog](BACKLOG.md)
