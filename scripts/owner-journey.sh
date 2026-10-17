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

echo "10. Proving guarded owner changes, real backup replacement and rollback on disposable data..."
compose exec -T app node --input-type=module <<'NODE'
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { sql } from 'kysely';
import { createDatabase } from './dist/server/database.js';
import { createPgDumpBackup, verifyPgRestore, listVerifiedBackups, findLatestBackup, pruneBackups } from './dist/server/backup.js';
import { createFranceTravailOperations } from './dist/modules/local-operations/france-travail-operations.js';
import { createSystemOperations } from './dist/modules/local-operations/system-operations.js';
import { loadConfig } from './dist/server/config.js';
import { FRANCE_TRAVAIL_TOKEN_URL } from './dist/modules/source-ingestion/france-travail-transport.js';
const db=createDatabase(process.env.DATABASE_URL);
const base=`http://127.0.0.1:${process.env.APP_PORT}`;
const headers={Origin:base,'Content-Type':'application/json'};
const post=async(route,payload)=>{
  const response=await fetch(`${base}${route}`,{method:'POST',headers,body:JSON.stringify(payload)});
  return {status:response.status,body:await response.json()};
};
const listing=randomUUID(),opportunity=randomUUID(),sourceId='OWNERPROOF1';
const originals={title:'Authored Source title',description:'Authored private recovery fixture',employerName:null,
  originalUrl:`https://candidat.francetravail.fr/offres/recherche/detail/${sourceId}`,
  applicationUrls:[`https://candidat.francetravail.fr/offres/recherche/detail/${sourceId}`],occupationCodes:[],contractCode:null};
try{
  await db.transaction().execute(async tx=>{
    await tx.updateTable('source_registry').set({permission_status:'approved'}).where('source_key','=','france-travail').execute();
    await tx.insertInto('source_sync_state').values({source_key:'france-travail',checkpoint:null,revision:0,last_complete_at:null,source_view_updated_at:null}).onConflict(c=>c.column('source_key').doNothing()).execute();
    await tx.insertInto('job_listing').values({id:listing,source_key:'france-travail',source_listing_id:sourceId,
      original_values:JSON.stringify(originals),normalized_values:JSON.stringify({workLocationMode:'unspecified'}),normalization_metadata:'{}',transformation_version:'prepare-v2',lifecycle:'available',first_observed_at:new Date(),last_observed_at:new Date()}).execute();
    await tx.insertInto('employment_opportunity').values({id:opportunity,created_at:new Date(),earliest_published_at:null}).execute();
    await tx.insertInto('opportunity_membership').values({job_listing_id:listing,opportunity_id:opportunity,joined_at:new Date()}).execute();
    await tx.insertInto('application_destination').values({job_listing_id:listing,url:originals.originalUrl,domain:'candidat.francetravail.fr',check_status:'valid',last_checked_at:new Date(),last_attempted_at:new Date(),next_check_at:new Date(Date.now()+86400000)}).execute();
  });
  const first=await post('/api/local-changes',{listingId:listing,kind:'correct',correction:{field:'title',value:'Restored private title'},reason:'Authored owner recovery proof'});
  assert.equal(first.status,200);
  const backup=await createPgDumpBackup(process.env.DATABASE_URL,process.env.BACKUP_DIR);
  await verifyPgRestore(backup);
  assert.equal((await listVerifiedBackups(process.env.BACKUP_DIR)).some(item=>item.name===path.basename(backup)),true);
  const second=await post('/api/local-changes',{listingId:listing,kind:'correct',correction:{field:'title',value:'Newer private title'},reason:'Authored post-backup choice'});
  assert.equal(second.status,200);
  const privateTitle=async()=>{
    const result=await sql`select catalog_local_values(${listing}::uuid)->>'title' as title`.execute(db);
    return result.rows[0].title;
  };
  assert.equal(await privateTitle(),'Newer private title');
  await sql`create function owner_proof_restore_guard() returns event_trigger language plpgsql as $$ begin raise exception 'Authored restore denial'; end $$`.execute(db);
  await sql`create event trigger owner_proof_restore_guard on ddl_command_start when tag in ('DROP TABLE') execute function owner_proof_restore_guard()`.execute(db);
  const restore={action:'restore-backup',backup:path.basename(backup),confirmation:`RESTORE ${path.basename(backup)}`};
  const countBeforeFailure=(await listVerifiedBackups(process.env.BACKUP_DIR)).length;
  const denied=await post('/api/system/actions',restore);
  assert.equal(denied.status,503);
  assert.equal((await listVerifiedBackups(process.env.BACKUP_DIR)).length,countBeforeFailure+1);
  assert.equal(await privateTitle(),'Newer private title');
  assert.deepEqual((await db.selectFrom('job_listing').select('original_values').where('id','=',listing).executeTakeFirstOrThrow()).original_values,originals);
  await sql`drop event trigger owner_proof_restore_guard`.execute(db);
  await sql`drop function owner_proof_restore_guard()`.execute(db);
  assert.equal((await post('/api/system/actions',restore)).status,200);
  assert.equal(await privateTitle(),'Restored private title');
  assert.deepEqual((await db.selectFrom('job_listing').select('original_values').where('id','=',listing).executeTakeFirstOrThrow()).original_values,originals);
  assert.deepEqual((await sql`select datname from pg_database where datname like 'mappy_verify_%'`.execute(db)).rows,[]);
  // Authored empty-day responses only. No real Source API or destination is contacted.
  let localSystem;
  const localOperations=createFranceTravailOperations({database:db,env:{FRANCE_TRAVAIL_CLIENT_ID:'proof-client',FRANCE_TRAVAIL_CLIENT_SECRET:'proof-secret'},
    fetch:async input=>String(input)===FRANCE_TRAVAIL_TOKEN_URL?Response.json({access_token:'proof-token',token_type:'Bearer',expires_in:3600}):new Response(null,{status:204,headers:{'content-range':'*/0'}}),
    destinationDependencies:{resolve:async()=>{throw new Error('Unexpected authored destination')},head:async()=>{throw new Error('Unexpected authored destination')}},
    onRunCompleted:report=>localSystem.afterSync(report)});
  localSystem=createSystemOperations({database:db,config:loadConfig(),sourceOperations:localOperations});
  const beforeDaily=(await listVerifiedBackups(process.env.BACKUP_DIR)).length;
  const completed=await localOperations.runNow({runId:'authored-empty-day-backup-proof'});
  assert.equal(completed.committed,true);assert.equal(completed.complete,true);
  assert.equal((await listVerifiedBackups(process.env.BACKUP_DIR)).length,beforeDaily+1);
  await localSystem.dailyBackup(completed);
  const restartedSystem=createSystemOperations({database:db,config:loadConfig(),sourceOperations:localOperations});
  await restartedSystem.dailyBackup(completed);
  assert.equal((await listVerifiedBackups(process.env.BACKUP_DIR)).length,beforeDaily+1);
  await localOperations.stop();await localSystem.close();await restartedSystem.close();
  let latest=backup;
  for(let index=0;index<8;index++){
    latest=await createPgDumpBackup(process.env.DATABASE_URL,process.env.BACKUP_DIR);
    await pruneBackups(process.env.BACKUP_DIR,7,latest);
  }
  assert.equal((await listVerifiedBackups(process.env.BACKUP_DIR)).length,7);
  const corrupt=path.join(process.env.BACKUP_DIR,'backup-2099-invalid.dump');
  await fs.writeFile(corrupt,'Authored corrupt archive');
  const future=new Date('2099-01-01T00:00:00Z');await fs.utimes(corrupt,future,future);
  assert.equal((await findLatestBackup({backupDir:process.env.BACKUP_DIR})).state,'verified');
  await pruneBackups(process.env.BACKUP_DIR,7,latest);
  assert.equal((await listVerifiedBackups(process.env.BACKUP_DIR)).length,7);
  await fs.appendFile(latest,'Authored corruption after verification');
  await assert.rejects(verifyPgRestore(latest),/receipt does not match/);
  const system=await fetch(`${base}/api/system`).then(response=>response.json());
  assert.equal(system.sources.length,2);assert.equal(system.disk.warningThresholdBytes,10000000000);
  assert.equal(system.backups.some(item=>item.name===path.basename(latest)),false);
  console.log('PASS: owner overrides, real restore, transactional rollback, daily backup restart, disposable cleanup, seven proven copies and corruption rejection.');
}finally{await db.destroy()}
NODE

echo "=== Owner Journey Completed Successfully ==="
