#!/bin/sh
set -e

max_attempts="${DATABASE_STARTUP_ATTEMPTS:-30}"
case "$max_attempts" in
  [1-9]|[1-9][0-9]|[1-9][0-9][0-9]) ;;
  *) echo "DATABASE_STARTUP_ATTEMPTS must be an integer from 1 to 300." >&2; exit 1 ;;
esac
if [ "$max_attempts" -gt 300 ]; then
  echo "DATABASE_STARTUP_ATTEMPTS must be an integer from 1 to 300." >&2
  exit 1
fi

migration_timeout="${MIGRATION_STARTUP_TIMEOUT_SECONDS:-300}"
case "$migration_timeout" in
  [1-9]|[1-9][0-9]|[1-9][0-9][0-9]|[1-9][0-9][0-9][0-9]) ;;
  *) echo "MIGRATION_STARTUP_TIMEOUT_SECONDS must be an integer from 1 to 3600." >&2; exit 1 ;;
esac
if [ "$migration_timeout" -gt 3600 ]; then
  echo "MIGRATION_STARTUP_TIMEOUT_SECONDS must be an integer from 1 to 3600." >&2
  exit 1
fi

database_ready=0
if [ -n "${DATABASE_URL:-}" ]; then
  echo "Waiting for database to be ready..."
  attempt=1
  while [ "$attempt" -le "$max_attempts" ]; do
    if timeout -k 1 2 node dist/server/commands/probe-database.js > /dev/null 2>&1; then
      database_ready=1
      break
    fi
    if [ "$attempt" -lt "$max_attempts" ]; then sleep 1; fi
    attempt=$((attempt + 1))
  done
fi

if [ "$database_ready" -eq 1 ]; then
  echo "Database is ready. Running migrations with pre-migration backup protection..."
  if ! timeout -k 5 "$migration_timeout" node dist/server/commands/migrate.js; then
    echo "WARNING: Migrations failed or timed out. Starting server in degraded state for diagnostics."
  fi
else
  echo "WARNING: Database unavailable. Skipping migrations and starting server for diagnostics."
fi

echo "Starting application server..."
exec node dist/server/main.js
