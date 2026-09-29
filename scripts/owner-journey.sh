#!/bin/bash
set -euo pipefail

APP_PORT="${APP_PORT:-3081}"
export APP_PORT

# Every invocation owns disposable volumes; never select the owner's Compose project.
readonly JOURNEY_PROJECT="mappy-job-journey-$$-${RANDOM}"
readonly COMPOSE_FILE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/docker-compose.yml"
compose() {
  docker compose --project-name "$JOURNEY_PROJECT" --file "$COMPOSE_FILE" "$@"
}

echo "=== Owner Journey: Local Runtime Foundation (Port $APP_PORT, Project $JOURNEY_PROJECT) ==="

cleanup() {
  echo "Cleaning up containers and volumes..."
  compose down -v --remove-orphans > /dev/null 2>&1 || true
}

trap cleanup EXIT

echo "1. Starting clean stack via Docker Compose..."
compose down -v --remove-orphans > /dev/null 2>&1 || true
compose up -d --build

echo "Waiting for app to become healthy..."
RETRIES=30
while [ $RETRIES -gt 0 ]; do
  STATUS_CODE=$(curl -s -o /dev/null -w "%{http_code}" -H "Host: 127.0.0.1:$APP_PORT" http://127.0.0.1:$APP_PORT/api/readiness 2>/dev/null || true)
  if [ "$STATUS_CODE" = "200" ] || [ "$STATUS_CODE" = "503" ]; then
    break
  fi
  sleep 1
  RETRIES=$((RETRIES - 1))
done

if [ $RETRIES -eq 0 ]; then
  echo "FAIL: App did not start in time. Logs:"
  compose logs
  exit 1
fi

echo "2. Verifying readiness endpoint..."
STATUS_JSON=$(curl -s -H "Host: 127.0.0.1:$APP_PORT" http://127.0.0.1:$APP_PORT/api/readiness)
echo "Readiness response: $STATUS_JSON"

echo "$STATUS_JSON" | grep -q '"name":"database","status":"ready"' || {
  echo "FAIL: database check not ready"
  exit 1
}

echo "$STATUS_JSON" | grep -q '"name":"schema","status":"ready"' || {
  echo "FAIL: schema check not ready"
  exit 1
}

echo "$STATUS_JSON" | grep -q '"name":"source-registry","status":"ready"' || {
  echo "FAIL: source-registry check not ready"
  exit 1
}

echo "3. Verifying loopback and origin protection..."
FORBIDDEN_HOST_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -H "Host: evil.com" http://127.0.0.1:$APP_PORT/api/readiness)
if [ "$FORBIDDEN_HOST_STATUS" != "403" ]; then
  echo "FAIL: Non-local host was not rejected with 403 (got $FORBIDDEN_HOST_STATUS)"
  exit 1
fi

FORBIDDEN_ORIGIN_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -H "Host: 127.0.0.1:$APP_PORT" -H "Origin: https://malicious.org" http://127.0.0.1:$APP_PORT/api/readiness)
if [ "$FORBIDDEN_ORIGIN_STATUS" != "403" ]; then
  echo "FAIL: Untrusted origin was not rejected with 403 (got $FORBIDDEN_ORIGIN_STATUS)"
  exit 1
fi

echo "4. Verifying database isolation..."
# Direct access to PostgreSQL on host port 5432 should fail because no port is exposed
if nc -z -w 1 127.0.0.1 5432 2>/dev/null; then
  echo "FAIL: Database port 5432 is accessible from host; expected Compose-internal only"
  exit 1
fi

echo "5. Verifying migration backup behavior..."
# Clean bootstrap creates one verified backup; rerun with no pending migration creates no extra dump.
BACKUP_COUNT_BEFORE=$(compose exec -T app sh -c "ls -1 /app/backups/*.dump 2>/dev/null | wc -l" | tr -d '\r')
compose exec -T app node dist/server/commands/migrate.js
BACKUP_COUNT_AFTER=$(compose exec -T app sh -c "ls -1 /app/backups/*.dump 2>/dev/null | wc -l" | tr -d '\r')
if [ "$BACKUP_COUNT_BEFORE" -lt 1 ] || [ "$BACKUP_COUNT_AFTER" -ne "$BACKUP_COUNT_BEFORE" ]; then
  echo "FAIL: Expected one initial verified backup and no backup without a pending migration"
  exit 1
fi
echo "Verified initial backup and no-op migration behavior ($BACKUP_COUNT_AFTER dump file(s))."

echo "6. Verifying persistent restart..."
compose restart
sleep 2

STATUS_AFTER_RESTART=$(curl -s -H "Host: 127.0.0.1:$APP_PORT" http://127.0.0.1:$APP_PORT/api/readiness)
echo "$STATUS_AFTER_RESTART" | grep -q '"name":"database","status":"ready"' || {
  echo "FAIL: database check not ready after restart"
  exit 1
}

echo "7. Verifying static client serving..."
HTML_RESPONSE=$(curl -s -H "Host: 127.0.0.1:$APP_PORT" http://127.0.0.1:$APP_PORT/)
echo "$HTML_RESPONSE" | grep -q "France Job Map" || {
  echo "FAIL: static client HTML not served at /"
  exit 1
}

echo "=== Owner Journey Completed Successfully ==="
