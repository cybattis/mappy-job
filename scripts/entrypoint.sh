#!/bin/sh
set -e

echo "Waiting for database to be ready..."
if [ -n "$DATABASE_URL" ]; then
  until pg_isready -d "$DATABASE_URL" > /dev/null 2>&1; do
    echo "Database not ready yet, waiting 1s..."
    sleep 1
  done
  echo "Database is ready."
fi

echo "Running migrations with pre-migration backup protection..."
if ! node dist/server/commands/migrate.js; then
  echo "WARNING: Migrations failed. Starting server in degraded state for diagnostics."
fi

echo "Starting application server..."
exec node dist/server/main.js
