#!/bin/bash
set -euo pipefail

# This proof owns its containers, volumes, temporary files, and build image.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROOF_ID="$$-${RANDOM}"
PROJECT="mappy-job-secrets-${PROOF_ID}"
BUILDER_IMAGE="${PROJECT}-builder"
PROOF_DIR="$(mktemp -d)"
CONTEXT_SECRET="$ROOT/src/client/.env.secret-proof-${PROOF_ID}"
export APP_PORT="${APP_PORT:-3098}"
export FRANCE_TRAVAIL_CLIENT_ID="source-id-${PROOF_ID}"
export FRANCE_TRAVAIL_CLIENT_SECRET="source-secret-${PROOF_ID}"
export LA_BONNE_ALTERNANCE_API_KEY="source-key-${PROOF_ID}"
export FRANCE_TRAVAIL_SYNC_ENABLED=false
CONTEXT_SENTINEL="ignored-context-secret-${PROOF_ID}"
printf '%s\n' "$FRANCE_TRAVAIL_CLIENT_ID" "$FRANCE_TRAVAIL_CLIENT_SECRET" \
  "$LA_BONNE_ALTERNANCE_API_KEY" "$CONTEXT_SENTINEL" > "$PROOF_DIR/sentinels"
printf 'VITE_SECRET_PROOF=%s\n' "$CONTEXT_SENTINEL" > "$CONTEXT_SECRET"
cat > "$PROOF_DIR/compose.yml" <<'YAML'
services:
  db:
    ports: !reset []
YAML

compose() { docker compose --env-file /dev/null --project-name "$PROJECT" --file "$ROOT/docker-compose.yml" --file "$PROOF_DIR/compose.yml" "$@"; }
cleanup() {
  compose down -v --remove-orphans --rmi local > /dev/null 2>&1 || true
  docker image rm "$BUILDER_IMAGE" > /dev/null 2>&1 || true
  rm -f "$CONTEXT_SECRET"
  rm -rf "$PROOF_DIR"
}
trap cleanup EXIT

assert_no_secrets() {
  if grep -aFq -f "$PROOF_DIR/sentinels" "$1"; then
    echo "FAIL: Source credential or build-context sentinel found in $2" >&2
    exit 1
  fi
}
fetch() { curl --fail --silent --show-error "http://127.0.0.1:$APP_PORT$1"; }

echo "Building disposable application with runtime credential sentinels..."
docker build --target builder --tag "$BUILDER_IMAGE" "$ROOT" > "$PROOF_DIR/build.log" 2>&1
# Inspect the actual builder filesystem: absence from the final bundle alone
# cannot demonstrate that Docker excluded an ignored credential file.
docker run --rm --entrypoint test "$BUILDER_IMAGE" ! -e "/app/src/client/$(basename "$CONTEXT_SECRET")"
compose up -d --build > "$PROOF_DIR/start.log" 2>&1

for attempt in {1..60}; do
  if fetch /api/readiness > "$PROOF_DIR/readiness.json" 2>/dev/null; then break; fi
  # Readiness can be degraded while startup finishes; inspect checks below.
  if curl --silent "http://127.0.0.1:$APP_PORT/api/readiness" > "$PROOF_DIR/readiness.json" &&
    grep -q '"name":"database","status":"ready"' "$PROOF_DIR/readiness.json"; then break; fi
  sleep 1
done
node --input-type=module - "$PROOF_DIR/readiness.json" <<'NODE'
import { readFileSync } from 'node:fs';
const readiness = JSON.parse(readFileSync(process.argv[2], 'utf8'));
for (const name of ['database', 'schema', 'source-registry', 'source-permissions', 'credentials', 'backup']) {
  if (!readiness.checks.some(check => check.name === name && check.status === 'ready')) {
    throw new Error(`Expected ready ${name} check`);
  }
}
NODE

echo "Checking served browser files and HTTP responses..."
compose exec -T app node --input-type=module > "$PROOF_DIR/assets" <<'NODE'
import { readdirSync } from 'node:fs';
const walk = (directory, prefix = '') => {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const relative = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) walk(`${directory}/${entry.name}`, relative);
    else console.log(relative);
  }
};
walk('/app/dist/client');
NODE
test -s "$PROOF_DIR/assets"
while IFS= read -r asset; do
  fetch "$asset" > "$PROOF_DIR/browser-file"
  assert_no_secrets "$PROOF_DIR/browser-file" "served browser asset"
done < "$PROOF_DIR/assets"
for endpoint in / /api/readiness /api/opportunities /api/fixture-preview; do
  curl --silent --show-error "http://127.0.0.1:$APP_PORT$endpoint" > "$PROOF_DIR/http.json"
  assert_no_secrets "$PROOF_DIR/http.json" "HTTP response"
done
for header in 'Host: evil.example' 'Origin: https://evil.example'; do
  status="$(curl --silent -o "$PROOF_DIR/rejected.json" -w '%{http_code}' -H "$header" \
    "http://127.0.0.1:$APP_PORT/api/readiness")"
  test "$status" = 403
  assert_no_secrets "$PROOF_DIR/rejected.json" "rejected HTTP response"
done

echo "Checking database records and decoded custom-format backups..."
compose exec -T db pg_dump -U postgres -d mappy_job > "$PROOF_DIR/database.sql"
assert_no_secrets "$PROOF_DIR/database.sql" "database schema and records"
# Bootstrap backup precedes seeded records. Take another archive through the
# production backup boundary so this proof also covers a populated database.
compose exec -T app node --input-type=module > "$PROOF_DIR/backup.log" <<'NODE'
import { createPgDumpBackup } from './dist/server/backup.js';
await createPgDumpBackup(process.env.DATABASE_URL, process.env.BACKUP_DIR);
NODE
compose exec -T app sh -c 'for archive in /app/backups/*.dump; do pg_restore --list "$archive" >/dev/null || exit; pg_restore --file=- "$archive" || exit; done' > "$PROOF_DIR/backups.sql"
test -s "$PROOF_DIR/backups.sql"
grep -q 'france-travail' "$PROOF_DIR/backups.sql"
grep -q 'la-bonne-alternance' "$PROOF_DIR/backups.sql"
assert_no_secrets "$PROOF_DIR/backups.sql" "decoded backup archives"

compose logs --no-color > "$PROOF_DIR/runtime.log" 2>&1
for log in build start backup runtime; do
  assert_no_secrets "$PROOF_DIR/$log.log" "$log logs"
done
assert_no_secrets "$PROOF_DIR/readiness.json" "readiness response"
echo "PASS: Source credential sentinels absent from browser assets, HTTP, database, logs, and decoded backups."
