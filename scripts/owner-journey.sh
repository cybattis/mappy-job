#!/bin/bash
set -euo pipefail

APP_PORT="${APP_PORT:-3081}"
export APP_PORT
export FRANCE_TRAVAIL_SYNC_ENABLED=false
export FRANCE_TRAVAIL_CLIENT_ID="" FRANCE_TRAVAIL_CLIENT_SECRET="" LA_BONNE_ALTERNANCE_API_KEY=""
unset FRANCE_TRAVAIL_CLIENT_ID_FILE FRANCE_TRAVAIL_CLIENT_SECRET_FILE

# Every invocation owns disposable volumes; never select the owner's Compose project.
readonly JOURNEY_PROJECT="mappy-job-journey-$$-${RANDOM}"
readonly COMPOSE_FILE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/docker-compose.yml"
readonly JOURNEY_OVERRIDE="$(mktemp)"
cat > "$JOURNEY_OVERRIDE" <<'YAML'
services:
  db:
    ports: !reset []
YAML
compose() {
  docker compose --env-file /dev/null --project-name "$JOURNEY_PROJECT" --file "$COMPOSE_FILE" --file "$JOURNEY_OVERRIDE" "$@"
}

echo "=== Owner Journey: Local Runtime Foundation (Port $APP_PORT, Project $JOURNEY_PROJECT) ==="

cleanup() {
  echo "Cleaning up containers and volumes..."
  compose down -v --remove-orphans > /dev/null 2>&1 || true
  rm -f "$JOURNEY_OVERRIDE"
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
# Inspect this proof's container; an unrelated live database may use host 5432.
JOURNEY_DB_PORTS=$(docker inspect --format '{{json .NetworkSettings.Ports}}' "$(compose ps -q db)")
JOURNEY_DB_PORTS="$JOURNEY_DB_PORTS" node -e '
  const ports = JSON.parse(process.env.JOURNEY_DB_PORTS);
  if (Object.values(ports ?? {}).some(bindings => bindings?.length)) {
    console.error("FAIL: proof database publishes a host port");
    process.exit(1);
  }
'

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

echo "8. Verifying guarded catalog stays empty without trusted Source evidence..."
CATALOG_JSON=$(curl --fail --silent -H "Host: 127.0.0.1:$APP_PORT" "http://127.0.0.1:$APP_PORT/api/opportunities?limit=20")
CATALOG_JSON="$CATALOG_JSON" node -e '
  const catalog = JSON.parse(process.env.CATALOG_JSON);
  if (!Array.isArray(catalog.items) || catalog.items.length !== 0 || catalog.nextCursor !== null) {
    console.error("FAIL: clean catalog should contain no trusted listings");
    process.exit(1);
  }
'
CATALOG_FORBIDDEN=$(curl --silent -o /dev/null -w "%{http_code}" -H "Host: 127.0.0.1:$APP_PORT" -H "Origin: https://malicious.org" "http://127.0.0.1:$APP_PORT/api/opportunities")
if [ "$CATALOG_FORBIDDEN" != "403" ]; then
  echo "FAIL: Untrusted catalog origin was not rejected with 403 (got $CATALOG_FORBIDDEN)"
  exit 1
fi

echo "9. Ingesting explicit offline fixture and inspecting isolated preview..."
FIXTURE_RESULT=$(compose exec -T app node dist/server/commands/ingest-fixture-demo.js)
if [[ "$FIXTURE_RESULT" != *"OFFLINE_FIXTURE_DEMO: ingested; accepted=3"* ]]; then
  echo "FAIL: offline fixture was not ingested"
  exit 1
fi
FIXTURE_JSON=$(curl --fail --silent -H "Host: 127.0.0.1:$APP_PORT" "http://127.0.0.1:$APP_PORT/api/fixture-preview")
FIXTURE_JSON="$FIXTURE_JSON" node -e '
  const preview = JSON.parse(process.env.FIXTURE_JSON);
  if (!Array.isArray(preview.items) || preview.items.length !== 3 ||
    preview.items.some((item) => item.source?.key !== "fixture" ||
      !item.title.startsWith("Synthetic ") || "applicationDestination" in item || "originalUrl" in item)) {
    console.error("FAIL: offline fixture preview did not expose three safe synthetic listings");
    process.exit(1);
  }
'
FIXTURE_FORBIDDEN=$(curl --silent -o /dev/null -w "%{http_code}" -H "Host: 127.0.0.1:$APP_PORT" -H "Origin: https://malicious.org" "http://127.0.0.1:$APP_PORT/api/fixture-preview")
if [ "$FIXTURE_FORBIDDEN" != "403" ]; then
  echo "FAIL: Untrusted fixture preview origin was not rejected"
  exit 1
fi
CATALOG_AFTER_FIXTURE=$(curl --fail --silent -H "Host: 127.0.0.1:$APP_PORT" "http://127.0.0.1:$APP_PORT/api/opportunities")
CATALOG_AFTER_FIXTURE="$CATALOG_AFTER_FIXTURE" node -e '
  const catalog = JSON.parse(process.env.CATALOG_AFTER_FIXTURE);
  if (!Array.isArray(catalog.items) || catalog.items.length !== 0) {
    console.error("FAIL: synthetic fixture leaked into verified catalog");
    process.exit(1);
  }
'

 echo "=== Owner Journey Completed Successfully ==="
