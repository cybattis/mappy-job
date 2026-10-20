// Explicit opt-in load proof. Never accepts DATABASE_URL or selects an owner DB.
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { cpus, totalmem, platform, release } from "node:os";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, writeFile, mkdtemp, rm, stat, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Migrator, sql } from "kysely";
import { createDatabase } from "../server/database.js";
import { AppMigrationProvider } from "../server/migrations/provider.js";
import { createServer } from "../server/http/create-server.js";
import { createCatalog } from "../modules/catalog/read-catalog.js";
import { createSearch, type SearchRequest, type SearchResponse } from "../modules/search/search.js";
import { listSearchAnchors } from "../modules/geography/resolve-location.js";
import { geocodingStatus } from "../modules/geography/geocode.js";
import { listPossibleDuplicates, reviewPossibleDuplicate, reconcileGrouping } from "../modules/grouping/grouping.js";
import { startIsolatedPostgis } from "./postgis-harness.js";
import { ingestSource } from "../modules/source-ingestion/ingest-source.js";
import { franceTravailPolicy } from "../modules/source-ingestion/france-travail-policy.js";
import type { SourceAdapter, CollectionEvent } from "../modules/source-ingestion/adapter.js";

const exec = promisify(execFile);
const rowsArg = process.argv.find(value => value.startsWith("--rows="));
const rows = rowsArg ? Number(rowsArg.slice(7)) : 500_000;
const roundsArg = process.argv.find(value => value.startsWith("--rounds="));
const rounds = roundsArg ? Number(roundsArg.slice(9)) : 5;
const keepOnFailure = process.argv.includes("--keep-on-failure");
assert(Number.isSafeInteger(rows) && rows >= 1_000 && rows <= 500_000);
assert(Number.isSafeInteger(rounds) && rounds >= 1 && rounds <= 20);
assert(process.argv.slice(2).every(value => /^--(?:rows|rounds)=\d+$/.test(value) || value === "--keep-on-failure"));
const directory = resolve(".scratch/france-job-map/37-benchmarks", new Date().toISOString().replaceAll(":", "-"));
await mkdir(directory, { recursive: true });
const report: Record<string, unknown> = {
  startedAt: new Date().toISOString(), rows, rounds,
  authored: true, remoteRequests: 0,
  dataset: "Deterministic 20-role, 5-place, 3-contract corpus; 10% fully remote, 10% broad, 5% explicit shared publisher/job identities; production projection triggers enabled; plus 1000 authored FT-shaped ingestion rows",
  machine: { platform: platform(), release: release(), cpu: cpus()[0]?.model, logicalCpus: cpus().length,
    memoryBytes: totalmem(), node: process.version },
  limits: { warmP95Ms: 2_000, coldMaxMs: 5_000, loadMs: 1_800_000, rebuildMs: 1_800_000,
    appRssBytes: 2_000_000_000, databaseBytes: 20_000_000_000 },
};
const save = async () => { await mkdir(directory, { recursive: true }); await writeFile(join(directory, "report.json"), JSON.stringify(report, null, 2) + "\n"); };
const phase = async (name: string, action: () => Promise<unknown>) => {
  console.log(`${new Date().toISOString()} ${name}`);
  const started = performance.now();
  const value = await action();
  const ms = performance.now() - started;
  report[name] = { ms, value }; await save();
  console.log(`${name}: ${Math.round(ms)} ms`);
  return ms;
};
let peakRssBytes = process.memoryUsage().rss;
const maximumRssBytes = () => Math.max(peakRssBytes, process.memoryUsage().rss, process.resourceUsage().maxRSS * 1024);
const sampler = setInterval(() => { peakRssBytes = Math.max(peakRssBytes, process.memoryUsage().rss); }, 200);
sampler.unref();
const isolated = await startIsolatedPostgis(undefined, { storageDirectory: directory });
report.containerId = isolated.containerId;
report.storage = "Fresh workspace bind mount; Docker root partition is separate";
console.log(`Disposable database: ${isolated.containerId}; report: ${directory}`);
let db = createDatabase(isolated.connectionString, { purpose: "maintenance" });
let runtime = createDatabase(isolated.connectionString);
let app: Awaited<ReturnType<typeof createServer>> | undefined;
const backupDirectory = await mkdtemp(join(directory, "backups-"));
const mix: { name: string; input: SearchRequest }[] = [
  { name: "text", input: { text: "developpeur" } },
  { name: "text-facets", input: { text: "infirmier", contracts: ["permanent"], sort: "newest" } },
  { name: "mainland-radius", input: { text: "developpeur", anchor: { kind: "map", latitude: 48.8566, longitude: 2.3522 }, radiusKm: 25 } },
  { name: "overseas-radius", input: { text: "infirmier", anchor: { kind: "map", latitude: -20.8789, longitude: 55.4481 }, radiusKm: 50 } },
  { name: "remote", input: { text: "developpeur", workLocationModes: ["fully-remote"] } },
  { name: "category", input: { categories: ["M18"], contracts: ["permanent", "fixed-term"] } },
  { name: "broad-facet", input: { sources: ["fixture"], contracts: ["permanent"], sort: "newest" } },
  { name: "location-only-mainland", input: { anchor: { kind: "map", latitude: 48.8566, longitude: 2.3522 }, radiusKm: 25 } },
  { name: "location-only-overseas", input: { anchor: { kind: "map", latitude: -20.8789, longitude: 55.4481 }, radiusKm: 50 } },
  { name: "source-only", input: { sources: ["fixture"] } },
  { name: "no-results", input: { text: "inexistantxyz" } },
];
const samples: { phase: string; query: string; ms: number; status: number; counts?: Record<string, number> }[] = [];
const connect = async () => {
  const origins: string[] = [];
  const search = createSearch(runtime, { includeFixture: true });
  app = await createServer({ allowedOrigins: origins }, async () => {
    await sql`select 1`.execute(runtime);
    return { overall: "ready", checkedAt: new Date().toISOString(), checks: [] };
  }, createCatalog(runtime, {}, { includeFixture: true }), undefined, undefined,
  { search, anchors: query => listSearchAnchors(runtime, query), geocodingStatus: () => geocodingStatus(runtime),
    possibleDuplicates: input => listPossibleDuplicates(runtime, input), reviewDuplicate: input => reviewPossibleDuplicate(runtime, input) });
  const address = await app.listen({ host: "127.0.0.1", port: 0 }); origins.push(address);
  return address;
};
const request = async (address: string, input: SearchRequest, query: string, phase: string) => {
  const started = performance.now();
  const response = await fetch(`${address}/api/search`, { method: "POST", headers: { origin: address, "content-type": "application/json" }, body: JSON.stringify(input), signal: AbortSignal.timeout(30_000) });
  const body = await response.json();
  const ms = performance.now() - started;
  samples.push({ phase, query, ms, status: response.status,
    ...(response.ok ? { counts: Object.fromEntries(Object.entries((body as SearchResponse).sections).map(([key, value]) => [key, value.total])) } : {}) });
  console.log(`${phase} ${query}: ${Math.round(ms)} ms HTTP ${response.status}`);
  return { status: response.status, body: body as SearchResponse };
};
try {
  await phase("migrations", async () => {
    const migration = await new Migrator({ db, provider: new AppMigrationProvider() }).migrateToLatest();
    if (migration.error) throw migration.error;
    return (await sql`select version(),postgis_full_version()`.execute(db)).rows[0];
  });
  await db.insertInto("source_registry").values({ source_key: "fixture", display_name: "Authored 500k benchmark",
    permission_status: "offline-fixture", terms_version: "benchmark-v1", cadence: "offline", retention_policy: "disposable only",
    attribution: "Authored benchmark; no real job", allowed_operations: "offline fixture collection", permitted_domains: "jobs.example.org" })
    .onConflict(c => c.column("source_key").doUpdateSet({ permission_status: "offline-fixture" })).execute();
  await db.insertInto("source_sync_state").values({ source_key: "fixture", checkpoint: "authored", last_complete_at: new Date(), source_view_updated_at: new Date() }).execute();
  const loadMs = await phase("canonicalLoad", async () => {
    for (let start = 1; start <= rows; start += 5_000) {
      const last = Math.min(start + 4_999, rows);
      await db.transaction().execute(async tx => {
        await sql`create temporary table benchmark_batch on commit drop as
          select n,md5('listing-'||n)::uuid as id,md5('opportunity-'||(n-case when n%20=0 then 1 else 0 end))::uuid as opportunity,
            (array['Développeur logiciel','Infirmier clinique','Plombier','Comptable','Boulanger','Chauffeur','Technicien maintenance','Agent accueil','Commercial','Electricien',
              'Architecte','Enseignant','Cuisinier','Mécanicien','Assistant administratif','Responsable logistique','Aide soignant','Cariste','Ingénieur réseau','Jardinier'])[n%20+1] as title,
            (array['Paris','Lyon','Bordeaux','Saint-Denis Réunion','Mamoudzou'])[n%5+1] as place,
            (array['75056','69123','33063','97411','97611'])[n%5+1] as commune,
            (array[48.8566,45.764,44.8378,-20.8789,-12.7806])[n%5+1]::double precision as latitude,
            (array[2.3522,4.8357,-0.5792,55.4481,45.2278])[n%5+1]::double precision as longitude,
            case when (n/20)%10=0 then 'fully-remote' when (n/20)%10=1 then 'unspecified' else 'on-site' end as mode,
            case when (n/20)%10 in (0,1) then 'region' when n%2=0 then 'commune' else 'point' end as precision,
            now()-(n%30)*interval '1 hour' as published,
            (array['CDI','CDD','MIS'])[n%3+1] as contract from generate_series(${start}::integer,${last}::integer) n`.execute(tx);
        await sql`insert into employment_opportunity(id,created_at,earliest_published_at)
          select opportunity,now(),min(published) from benchmark_batch group by opportunity on conflict(id) do nothing`.execute(tx);
        await sql`insert into job_listing(id,source_key,source_listing_id,upstream_publisher_name,upstream_listing_id,original_values,normalized_values,transformation_version,lifecycle,first_observed_at,last_observed_at,published_at)
          select id,'fixture','bench'||n,'Authored publisher',opportunity::text,jsonb_build_object('title',title,'employerName','Entreprise '||(n%10000),
            'description',repeat('Description rédigée pour un test local: missions, compétences, équipe et conditions de travail. ',16)||md5(n::text),
            'contractCode',contract,'occupationCodes',case when n%20=0 then jsonb_build_array('M1805') else '[]'::jsonb end,
            'publishedAt',published,'updatedAt',published,'expiresAt',null,'workLocationMode',mode,
            'originalUrl','https://jobs.example.org/listing/bench'||n,'applicationUrls',jsonb_build_array('https://jobs.example.org/apply/bench'||n),
            'upstreamPublisher',jsonb_build_object('name','Authored publisher','listingId',opportunity::text),
            'location',jsonb_build_object('label',place,'communeCode',case when precision='region' then null else commune end,'postalCode',null,
              'latitude',case when precision='region' then null else latitude end,'longitude',case when precision='region' then null else longitude end,'precision',precision)),
            jsonb_build_object('workLocationMode',mode,'updatedAt',published),'prepare-v2','available',now(),now(),published from benchmark_batch`.execute(tx);
        await sql`insert into opportunity_membership(job_listing_id,opportunity_id,joined_at) select id,opportunity,now() from benchmark_batch`.execute(tx);
        await sql`insert into application_destination(job_listing_id,url,domain,check_status,last_checked_at)
          select id,'https://jobs.example.org/apply/bench'||n,'jobs.example.org','valid',now() from benchmark_batch`.execute(tx);
        await sql`insert into location_claim(job_listing_id,original_evidence,latitude,longitude,precision,commune_code,reference_version,transformation_version)
          select b.id,j.original_values->'location',case when b.precision='region' then null when b.precision='commune' then c.latitude else b.latitude end,
            case when b.precision='region' then null when b.precision='commune' then c.longitude else b.longitude end,b.precision,
            case when b.precision='region' then null else c.code end,c.reference_version,'geography-v1'
            from benchmark_batch b join job_listing j on j.id=b.id join geography_commune c on c.code=b.commune`.execute(tx);
      });
      if (last % 50_000 === 0 || last === rows) { console.log(`Loaded ${last}/${rows}`); report.loaded = last; await save(); }
    }
    await db.transaction().execute(tx => reconcileGrouping(tx, new Date()));
    await sql`vacuum (analyze)`.execute(db);
    return { kind: "Native canonical load with production projection triggers, real grouping and bulk vacuum; not network ingestion", rows };
  });
  await phase("sourceIngestionAtScale", async () => {
    await db.updateTable("source_registry").set({ permission_status: "approved", display_name: "Authored FT-shaped benchmark",
      attribution: "Authored data; no real jobs", allowed_operations: "authenticated API ingestion",
      permitted_domains: "api.francetravail.io,candidat.francetravail.fr" }).where("source_key", "=", "france-travail").execute();
    const instant = new Date().toISOString();
    const adapter: SourceAdapter = { sourceKey: "france-travail", async *collect(): AsyncIterable<CollectionEvent> {
      for (let n=0;n<1000;n++) {
        const id=`AUTHORED${n}`; const url=`https://candidat.francetravail.fr/offres/recherche/detail/${id}`;
        yield {kind:"observation",observation:{kind:"listing",sourceListingId:id,values:{title:"Authored ingestion role",description:"No real job. Local ingestion performance proof.",
          employerName:`Authored employer ${n}`,publishedAt:instant,updatedAt:instant,expiresAt:null,originalUrl:url,applicationUrls:[url],contractCode:"CDI",occupationCodes:[],
          workLocationMode:"on-site",upstreamPublisher:null,location:{label:"Paris",communeCode:"75056",postalCode:null,latitude:null,longitude:null,precision:"commune"}}}};
      }
      yield {kind:"manifest",manifest:{scope:"incremental",complete:true,observedCount:1000,expectedPartitions:["authored"],completedPartitions:["authored"],sourceUpdatedAt:instant,proposedCheckpoint:instant}};
    }};
    const options = {database:db,adapter,request:{runId:"authored-scale-ingestion",mode:"manual" as const,checkpoint:null},policy:franceTravailPolicy,baseRevision:0,destinationCheckConcurrency:6,
      destinationDependencies:{resolve:async()=>["93.184.216.34"],head:async()=>({status:200})}};
    const result=await ingestSource(options); assert.equal(result.counts.accepted,1000);assert.equal(result.counts.updated,1000);
    const replay=await ingestSource(options); assert.equal(replay.replayed,true);assert.deepEqual(replay.counts,result.counts);
    return {kind:"Actual Source-neutral preparation, spool, canonical ingestion and grouping at scale; injected destination evidence, no network",rows:1000,result,replayed:true};
  });
  await sql`analyze`.execute(db);
  report.cardinality = (await sql`select (select count(*) from job_listing) as listings,
    (select count(*) from employment_opportunity) as opportunities,(select count(*) from listing_search_projection) as projections`.execute(db)).rows[0];
  const databaseBeforeRebuild = (await sql<{ bytes: string }>`select pg_database_size(current_database())::text as bytes`.execute(db)).rows[0];
  report.databaseBeforeRebuild = databaseBeforeRebuild;
  report.tables = (await sql`select relname,pg_total_relation_size(relid)::text as bytes from pg_catalog.pg_statio_user_tables order by pg_total_relation_size(relid) desc`.execute(db)).rows;
  report.dockerResources = (await exec("docker", ["stats", "--no-stream", "--format", "{{json .}}", isolated.containerId])).stdout.trim();
  report.queryMix = mix; await save();
  let address = await connect();
  for (const query of mix) await request(address, query.input, query.name, "warmup");
  for (let round = 0; round < rounds; round++) for (const query of mix) {
    await request(address, query.input, query.name, "warm"); report.samples = samples; await save();
  }
  await phase("stablePagination", async () => {
    // A deterministic employer gives an exhaustive traversal over several pages.
    const input: SearchRequest = { text: "entreprise 42", limit: 7 };
    const first = await request(address, input, "pagination", "proof"); assert.equal(first.status, 200);
    const ids = new Set<string>();
    let page = first.body;
    let cursor: string | null = null;
    const section = "local";
    const expected = page.sections[section].total;
    let pages = 0;
    do {
      for (const item of page.sections[section].items) { assert(!ids.has(item.id), "Duplicate opportunity across pages"); ids.add(item.id); }
      cursor = page.sections[section].nextCursor; pages++;
      if (!cursor) break;
      const next = await request(address, { ...input, section, cursor }, "pagination", "proof"); assert.equal(next.status, 200); page = next.body;
    } while (pages < 100);
    assert.equal(ids.size, expected);
    assert.equal(cursor, null);
    const repeated = await request(address, input, "pagination-repeat", "proof"); assert.equal(repeated.status, 200);
    assert.deepEqual(repeated.body.sections.local.items.map(item => item.id), first.body.sections.local.items.map(item => item.id));
    return { expected, visited: ids.size, pages, distinct: true, repeatedFirstPageStable: true, exhaustive: !cursor };
  });
  const rebuildMs = await phase("projectionRebuild", async () => {
    await createSearch(db).rebuild();
    await sql`vacuum (analyze)`.execute(db);
    return (await sql`select count(*)::integer as rows from listing_search_projection`.execute(db)).rows[0];
  });
  await sql`analyze`.execute(db);
  const databaseAfterRebuild = (await sql<{ bytes: string }>`select pg_database_size(current_database())::text as bytes`.execute(db)).rows[0];
  report.databaseAfterRebuild = databaseAfterRebuild;
  const startupMs = await phase("compiledAppStartup", async () => {
    const port = new URL(address).port;
    await app!.close(); app = undefined;
    const child = spawn(process.execPath, [resolve("dist/server/main.js")], {
      env: { PATH: process.env.PATH, DATABASE_URL: isolated.connectionString, APP_HOST: "127.0.0.1", APP_PORT: port,
        BACKUP_DIR: backupDirectory, FRANCE_TRAVAIL_SYNC_ENABLED: "false" },
      stdio: "ignore",
    });
    let failure: Error | undefined;
    child.once("error", error => { failure = error; });
    let appPeakRssBytes = 0;
    const deadline = Date.now() + 30_000;
    try {
      while (Date.now() < deadline) {
        if (failure) throw failure;
        if (child.exitCode !== null) throw new Error("Compiled application exited during startup");
        if (child.pid) {
          const status = await readFile(`/proc/${child.pid}/status`, "utf8").catch(() => "");
          appPeakRssBytes = Math.max(appPeakRssBytes, Number(status.match(/^VmRSS:\s+(\d+)/m)?.[1] ?? 0) * 1024);
        }
        try {
          const response = await fetch(address, { signal: AbortSignal.timeout(500) });
          if (response.ok) return { status: response.status, appPeakRssBytes, credentials: "none; degraded Source health is expected", migrationsExcluded: true };
        } catch { /* bounded readiness poll */ }
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw new Error("Compiled application did not serve the UI within 30 seconds");
    } finally {
      const stopped = new Promise<void>(resolve => child.once("exit", () => resolve()));
      child.kill("SIGTERM");
      await Promise.race([stopped, new Promise(resolve => setTimeout(resolve, 5_000))]);
      if (child.exitCode === null && child.signalCode === null) { child.kill("SIGKILL"); await stopped; }
    }
  });
  address = await connect();
  for (const query of mix) {
    await app!.close(); app = undefined; await runtime.destroy(); await db.destroy();
    const started = performance.now(); await isolated.restart();
    db = createDatabase(isolated.connectionString, { purpose: "maintenance" }); runtime = createDatabase(isolated.connectionString);
    address = await connect();
    const ready = await fetch(`${address}/api/readiness`); assert.equal(ready.status, 200);
    const startups = (report.restartReadinessMs ?? []) as number[]; startups.push(performance.now() - started); report.restartReadinessMs = startups;
    await request(address, query.input, query.name, "after-db-restart"); report.samples = samples; await save();
  }
  await phase("verifiedBackup", async () => {
    const archive = await isolated.createBackup(isolated.connectionString, backupDirectory);
    const restored = await isolated.restoreBackup(archive);
    const restoredDb = createDatabase(restored);
    try { const count = (await sql<{ count: number }>`select count(*)::integer as count from job_listing`.execute(restoredDb)).rows[0].count; assert.equal(count, rows+1000); }
    finally { await restoredDb.destroy(); await sql`drop database ${sql.id(new URL(restored).pathname.slice(1))}`.execute(db); }
    return { archiveBytes: (await stat(archive)).size, restoredListingCount: rows+1000, actualRestore: true };
  });
  const warm = samples.filter(value => value.phase === "warm").map(value => value.ms).sort((a,b) => a-b);
  report.warmP95Ms = warm[Math.ceil(warm.length * .95)-1];
  report.coldMaxMs = Math.max(...samples.filter(value => value.phase === "after-db-restart").map(value => value.ms));
  report.httpFailures = samples.filter(value => value.status !== 200);
  const warmP95Ms = warm[Math.ceil(warm.length * .95)-1];
  const coldMaxMs = Math.max(...samples.filter(value => value.phase === "after-db-restart").map(value => value.ms));
  const checks = {
    allHttpRequestsSucceeded: samples.every(value => value.status === 200),
    warmP95: warmP95Ms <= 2_000, coldMaximum: coldMaxMs <= 5_000,
    canonicalLoad: loadMs <= 1_800_000, projectionRebuild: rebuildMs <= 1_800_000,
    startup: startupMs <= 30_000, appMemory: maximumRssBytes() <= 2_000_000_000,
    databaseSize: Math.max(Number(databaseBeforeRebuild.bytes), Number(databaseAfterRebuild.bytes)) <= 20_000_000_000,
  };
  report.acceptance = { fullScale: rows === 500_000, checks };
  if (!Object.values(checks).every(Boolean)) process.exitCode = 1;
  report.completedAt = new Date().toISOString();
} catch (error) {
  report.failure = error instanceof Error ? { name: error.name, message: error.message } : { name: "Unknown failure" };
  process.exitCode = 1;
} finally {
  clearInterval(sampler); report.peakAppRssBytes = maximumRssBytes();
  report.samples = samples;
  try { await save(); }
  finally {
    await app?.close(); await runtime.destroy(); await db.destroy();
    if (keepOnFailure && process.exitCode === 1) console.log(`Retained authored database for profiling: ${isolated.containerId}. Stop it and remove its workspace data after diagnosis.`);
    else await isolated.stop();
    await rm(backupDirectory, { recursive: true, force: true });
  }
  console.log(`Report: ${join(directory, "report.json")}`);
}
