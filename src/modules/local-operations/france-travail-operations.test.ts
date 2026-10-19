import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "kysely";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createDatabase } from "../../server/database.js";
import { runMigrations } from "../../server/commands/migrate.js";
import { startIsolatedPostgis, type IsolatedDatabase } from "../../test/postgis-harness.js";
import { createFranceTravailReplay as createReplay } from "../../test/france-travail-replay.js";
import { createFranceTravailOperations } from "./france-travail-operations.js";
import { nextFranceTravailDay, yesterdayFranceTravailWindow } from "./france-travail-day.js";
import { up as operationsUp, down as operationsDown } from "../../server/migrations/005-source-operation-state.js";
import { withFranceTravailLock } from "../source-ingestion/france-travail-lock.js";

let isolated: IsolatedDatabase;
let database: ReturnType<typeof createDatabase>;
let directory: string;
const destinations = { resolve: async () => ["93.184.216.34"], head: async () => ({ status: 200 }) };
let clock: Date;
const createFranceTravailReplay = (count = 3201) => {
  const replay = createReplay(count);
  replay.records.forEach((record, index) => { record.dateCreation = new Date(Date.parse(yesterdayFranceTravailWindow(clock).from) + 3_600_000 + index * 1000).toISOString(); });
  return replay;
};
beforeAll(async () => {
  isolated = await startIsolatedPostgis(); database = createDatabase(isolated.connectionString);
  directory = await mkdtemp(join(tmpdir(), "ft-operations-"));
  await runMigrations(isolated.connectionString, directory, { create: isolated.createBackup, verify: isolated.verifyBackup });
}, 60_000);
beforeEach(async () => {
  await sql`truncate source_operation_state, job_listing, employment_opportunity, ingestion_run, source_sync_state cascade`.execute(database);
  await database.updateTable("source_registry").set({ permission_status: "approved" }).where("source_key", "=", "france-travail").execute();
  clock = new Date(Date.now() + 60_000);
});
afterAll(async () => { await database?.destroy(); await isolated?.stop(); if (directory) await rm(directory, { recursive: true, force: true }); });
const manager = (replay: ReturnType<typeof createFranceTravailReplay>, extra = {}) => createFranceTravailOperations({
  database, env: replay.env, fetch: replay.fetch, destinationDependencies: destinations, now: () => clock, ...extra,
});

it.each([503, 429, "network"] as const)("completes the day without replay when one application check returns %s", async failure => {
  const replay = createFranceTravailReplay(3);
  const head = vi.fn(async (request: { url: URL }) => {
    if (request.url.pathname.endsWith('/J00001')) {
      if (failure === "network") throw new Error("PRIVATE_DESTINATION_FAILURE");
      return { status: failure };
    }
    return { status: 200 };
  });
  const operations = manager(replay, { destinationDependencies: { ...destinations, head } });
  const result = await operations.runNow({runId:`day-check-${failure}`});
  expect(result).toMatchObject({complete:true,status:"completed",committed:true,attempts:1,retries:0,
    checkpoint:null,counts:{fetched:3,accepted:3,quarantined:0,updated:3,withdrawn:0}});
  expect(head).toHaveBeenCalledTimes(3);
  expect(await operations.status()).toMatchObject({lastError:null,lastCompleteAt:null,
    counts:{available:2,suppressed:1},lastRun:{complete:true,status:"completed"}});
  const deferred = await database.selectFrom('job_listing').selectAll().where('source_listing_id','=','J00001').executeTakeFirstOrThrow();
  expect(deferred).toMatchObject({lifecycle:'suppressed',suppression_reason:'destination-unchecked'});
  const pending = {check_status:'pending',failure_code:failure===503?'server-error':failure===429?'rate-limited':'transport-error'};
  expect(await database.selectFrom('application_destination').select(['check_status','failure_code']).where('job_listing_id','=',deferred.id).execute())
    .toEqual([pending]);
  expect(JSON.stringify(await operations.status())).not.toContain('PRIVATE_DESTINATION_FAILURE');
  expect(await operations.runNow({runId:`day-check-${failure}`})).toEqual(result);
  expect(head).toHaveBeenCalledTimes(3);
  await operations.runNow({runId:`day-check-still-pending-${failure}`});
  expect(await database.selectFrom('application_destination').select(['check_status','failure_code']).where('job_listing_id','=',deferred.id).execute())
    .toEqual([pending]);
  await manager(replay).runNow({runId:`day-check-recovery-${failure}`});
  expect(await operations.status()).toMatchObject({lastError:null,lastCompleteAt:null,counts:{available:3,suppressed:0}});
});

it("completes yesterday’s collection, persists status and operation-key replay without requests", async () => {
  const replay = createFranceTravailReplay(1); const operations = manager(replay);
  const result = await operations.runNow({ runId: "owner-run" });
  expect(result).toMatchObject({ mode: "manual", scope: "incremental", status: "completed", complete: true, committed: true, attempts: 1, retries: 0,
    creationWindow: yesterdayFranceTravailWindow(clock) });
  expect(result.coverage).toBeNull();
  expect(replay.calls.filter(value => value.includes('/offres/search')).map(value => new URL(value).searchParams.get('minCreationDate'))).toEqual([result.creationWindow!.from]);
  const calls = replay.calls.length;
  expect(await manager(replay).runNow({ runId: "owner-run" })).toEqual(result);
  expect(replay.calls).toHaveLength(calls);
  expect(await operations.status()).toMatchObject({ health: "degraded", running: false, counts: { available: 1 }, lastRun: result, lastError: null, lastCompleteAt:null });
  expect((await operations.status()).nextRunAt).toBe(nextFranceTravailDay(clock).toISOString());
});
it("keeps current validated partial listings available with degraded coverage and no full checkpoint", async () => {
  const replay = createFranceTravailReplay(2);
  replay.records[1].intitule = "";
  const operations = manager(replay);
  expect(await operations.runNow({runId:"visible-partial"})).toMatchObject({status:"incomplete",complete:false,
    committed:true,checkpoint:null,counts:{accepted:1,quarantined:1,updated:1,withdrawn:0}});
  expect(await operations.status()).toMatchObject({health:"degraded",lastCompleteAt:null,nextFreshnessDeadline:null,
    counts:{available:1,stale:0},lastError:"FRANCE_TRAVAIL_INCOMPLETE"});
  clock = new Date(clock.getTime() + 900_001);
  expect((await operations.tick())?.scope).toBe("incremental");
  clock = new Date(clock.getTime() + 86_400_001);
  expect(await operations.status()).toMatchObject({health:"stale",counts:{available:0,stale:1},lastCompleteAt:null});
});
it("reports aged catalog counts without making a status request rewrite canonical listings", async () => {
  const replay = createFranceTravailReplay(1); const operations = manager(replay);
  await operations.runNow({ runId: "status-read-only-clock" });
  const before = await database.selectFrom("job_listing").selectAll().execute();
  clock = new Date(clock.getTime() + 86_400_001);
  expect(await operations.status()).toMatchObject({ health: "stale", counts: { available: 0, stale: 1 } });
  expect(await database.selectFrom("job_listing").selectAll().execute()).toEqual(before);
});
it("reports current observations before commit and activity during bounded paging", { timeout: 20_000 }, async () => {
  const replay = createFranceTravailReplay(151);
  let release!: () => void;
  let ready!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const entered = new Promise<void>(resolve => { ready = resolve; });
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/offres/search') && url.searchParams.get('range') === '150-150') {
      clock = new Date(clock.getTime() + 10_000);
      ready(); await held;
    }
    return replay.fetch(input, init);
  };
  const head = async () => { clock = new Date(clock.getTime() + 100); return { status: 200 }; };
  const operations = manager(replay, { fetch, destinationDependencies: { ...destinations, head } });
  const pending = operations.runNow({ runId: 'live-progress' });
  try {
    await entered;
    const report = (await operations.status()).lastRun!;
    expect(report).toMatchObject({ status: 'running', committed: false, attempts: 1, ingestionRunId: null,
      counts: { fetched: expect.any(Number), accepted: expect.any(Number), quarantined: 0, updated: 0, withdrawn: 0 },
      progress: { phase: 'collecting' } });
    expect(report.counts.fetched).toBeGreaterThan(0);
    expect(report.counts.fetched).toBeLessThanOrEqual(150);
    expect(report.counts.accepted).toBe(report.counts.fetched);
    expect(await database.selectFrom('job_listing').selectAll().execute()).toEqual([]);
    expect(await manager(replay).status()).toMatchObject({ running: true, lastRun: report });
    expect(JSON.stringify(report)).not.toMatch(/replay-secret|replay-client|replay-token/);
  } finally { release(); await pending; }
  expect(await operations.status()).toMatchObject({ running: false, lastRun: {
    status: 'completed', committed: true, counts: { fetched: 151, updated: 151 },
    progress: { phase: 'committing' },
  } });
});
it("retains collected counts and checks while a failed network request retries", async () => {
  const replay = createFranceTravailReplay(151);
  let release!: () => void;
  let ready!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const entered = new Promise<void>(resolve => { ready = resolve; });
  let failed = false;
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (!failed && url.searchParams.get('range') === '150-150') { failed = true; throw new Error('PRIVATE_NETWORK_ERROR'); }
    if (failed && url.searchParams.get('range') === '150-150') { ready(); await held; }
    return replay.fetch(input, init);
  };
  const head=vi.fn(async()=>{clock=new Date(clock.getTime()+100);return {status:200};});
  const operations = manager(replay, { fetch, sleep: async () => undefined, destinationDependencies:{...destinations,head} });
  const pending = operations.runNow({ runId: 'retry-progress' });
  try {
    await entered;
    const report=(await operations.status()).lastRun!;
    expect(report).toMatchObject({ attempts: 1, retries: 0, status: 'running',
      ingestionRunId: null, progress: { phase: 'collecting' } });
    expect(report.counts.fetched).toBeGreaterThan(0);
    expect(report.counts.accepted).toBe(report.counts.fetched);
  } finally { release(); await pending; }
  expect(head).toHaveBeenCalledTimes(151);
  expect(replay.calls.filter(value=>value.includes('/access_token'))).toHaveLength(1);
  expect((await operations.status()).lastRun).toMatchObject({status:'completed',attempts:1,retries:0,counts:{accepted:151}});
});
it("a completed day is not fetched again until the next Paris calendar day", async () => {
  const replay = createFranceTravailReplay(1); const operations = manager(replay);
  expect((await operations.tick())?.scope).toBe("incremental");
  const initial = (await operations.status()).lastCompleteAt;
  expect(await manager(replay).tick()).toBeNull();
  clock = new Date(clock.getTime() + 900_001);
  const calls=replay.calls.length;
  expect(await manager(replay).tick()).toBeNull();
  expect(replay.calls).toHaveLength(calls);
  expect((await operations.status()).lastCompleteAt).toBe(initial);
  clock = new Date(clock.getTime() + 86_400_000);
  expect((await manager(replay).tick())?.scope).toBe("incremental");
});
it("exhausts network request retries without whole-sync replay and persists restart cooldown", async () => {
  const replay = createFranceTravailReplay(1); const waits: number[] = []; const fetch = vi.fn(async () => { throw new Error("SECRET provider error"); });
  const operations = manager(replay, { fetch, random: () => 0.5, sleep: async (milliseconds: number) => { waits.push(milliseconds); } });
  const result = await operations.runNow({ runId: "retry-run" });
  expect(result).toMatchObject({ status: "failed", committed: false, attempts: 1, retries: 0, failure:{reason:"network"} });
  expect(waits).toEqual([]);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(await manager(replay).tick()).toBeNull();
  const persisted = await database.selectFrom("source_operation_state").selectAll().executeTakeFirstOrThrow();
  expect(JSON.stringify(persisted)).not.toContain("SECRET");
  expect(persisted.last_error).toBe("FRANCE_TRAVAIL_NETWORK_FAILED");
});
it("resumes the same page after a short 429 without repeating collected work", { timeout: 20_000 }, async () => {
  const replay = createFranceTravailReplay(151);
  const calls: string[] = [];
  let throttled = false;
  const fetch: typeof globalThis.fetch = async (input, init) => {
    calls.push(String(input));
    const url = new URL(String(input));
    if (!throttled && url.pathname.endsWith("/offres/search") && url.searchParams.get("range") === "150-150") {
      throttled = true;
      return new Response(null, { status: 429, headers: { "retry-after": "1" } });
    }
    return replay.fetch(input, init);
  };
  const head = vi.fn(async () => ({ status: 200 }));
  const sleep = vi.fn(async () => {});
  const operations = manager(replay, { fetch, sleep, destinationDependencies: { ...destinations, head } });
  const report = await operations.runNow({ runId: "page-quota-recovery" });
  expect(report).toMatchObject({ status: "completed", complete: true, committed: true, attempts: 1, retries: 0,
    rateLimits: 1, retryAfterSeconds: 1, counts: { fetched: 151, accepted: 151, updated: 151 } });
  expect(head).toHaveBeenCalledTimes(151);
  expect(calls.filter(url => url.includes("/access_token"))).toHaveLength(1);
  expect(calls.filter(value => {
    const url = new URL(value);
    return url.pathname.endsWith("/offres/search") && !url.searchParams.has("minCreationDate");
  })).toHaveLength(0);
  expect(sleep).not.toHaveBeenCalled();
  expect(await database.selectFrom("ingestion_run").selectAll().where("status", "=", "failed").execute()).toEqual([]);
});
it("does not replay collection after HTTP retries exhaust without a provider cooldown hint", async () => {
  const replay = createFranceTravailReplay(1);
  const fetch = vi.fn(async () => new Response(null, { status: 503 }));
  const sleep = vi.fn(async () => {});
  const operations = manager(replay, { fetch, sleep });
  expect(await operations.runNow({ runId: "http-exhausted" })).toMatchObject({ status: "failed", attempts: 1, retries: 0,
    rateLimits: 0, retryAfterSeconds: null, failure: { reason: "http", httpStatus: 503 } });
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(sleep).not.toHaveBeenCalled();
  expect((await operations.status()).lastError).toBe("FRANCE_TRAVAIL_HTTP_FAILED");
});
it.each([429, 503])("defers exhausted HTTP %i hints without whole-sync retry multiplication", { timeout: 10_000 }, async status => {
  const replay = createFranceTravailReplay(1); const waits: number[] = [];
  const fetch = vi.fn(async () => new Response(null, { status, headers: { "retry-after": "2" } }));
  const operations = manager(replay, { fetch, random: () => 1, sleep: async (milliseconds: number) => { waits.push(milliseconds); } });
  const result = await operations.runNow({ runId: "quota-run" });
  expect(result).toMatchObject({ attempts: 1, retries: 0, rateLimits: 3, retryAfterSeconds: 2, committed: false, status: "failed" });
  expect(waits).toEqual([]);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect((await operations.status()).lastError).toBe("FRANCE_TRAVAIL_RATE_LIMITED");
  await expect(manager(replay, { fetch }).runNow({ runId: "quota-too-early" })).rejects.toThrow("FRANCE_TRAVAIL_RATE_LIMITED");
  expect(fetch).toHaveBeenCalledTimes(3);
});
it.each([
  ["token", 401, "authentication", "FRANCE_TRAVAIL_AUTHENTICATION_FAILED"],
  ["api", 403, "authorization", "FRANCE_TRAVAIL_API_ACCESS_DENIED"],
  ["api", 400, "request", "FRANCE_TRAVAIL_REQUEST_REJECTED"],
  ["api", 404, "http", "FRANCE_TRAVAIL_HTTP_FAILED"],
] as const)("preserves safe %s HTTP %i evidence and does not retry permanent failures", async (stage, httpStatus, reason, code) => {
  const replay = createFranceTravailReplay(1);
  await manager(replay).runNow({ runId: "before-rejection" });
  const before = {
    listings: await database.selectFrom("job_listing").selectAll().execute(),
    checkpoint: await database.selectFrom("source_sync_state").selectAll().execute(),
  };
  const sleep = vi.fn();
  const fetch = vi.fn(async (input: string | URL | Request, options?: RequestInit) => {
    if (stage === "api" && String(input).includes("/access_token")) return replay.fetch(input, options);
    return new Response("PRIVATE_PROVIDER_BODY replay-secret", { status: httpStatus });
  });
  const operations = manager(replay, { fetch, sleep });
  expect(await operations.runNow({ runId: "rejected-run" })).toMatchObject({
    status: "failed", committed: false, attempts: 1, retries: 0, failure: { reason, httpStatus },
  });
  expect(fetch).toHaveBeenCalledTimes(stage === "token" ? 1 : 2);
  expect(sleep).not.toHaveBeenCalled();
  const status = await operations.status();
  expect(status).toMatchObject({ health: "degraded", lastError: code, lastRun: { failure: { reason, httpStatus } } });
  expect(await database.selectFrom("job_listing").selectAll().execute()).toEqual(before.listings);
  expect(await database.selectFrom("source_sync_state").selectAll().execute()).toEqual(before.checkpoint);
  const failed = await database.selectFrom("ingestion_run").selectAll().where("status", "=", "failed").execute();
  expect(failed).toHaveLength(1);
  expect(failed[0].manifest).toMatchObject({ code: "ingestion-failed", failure: { reason, httpStatus } });
  expect(JSON.stringify({ status, failed })).not.toMatch(/PRIVATE_PROVIDER_BODY|replay-secret|replay-client|replay-token/);
});
it("reports malformed responses distinctly while coverage failures retain bounded retries", async () => {
  const replay = createFranceTravailReplay(1); const sleep = vi.fn();
  const fetch = vi.fn(async (input: string | URL | Request, options?: RequestInit) => String(input).includes("/access_token")
    ? replay.fetch(input, options) : new Response("PRIVATE_INVALID_JSON", { status: 200 }));
  const malformed = manager(replay, { fetch, sleep });
  expect(await malformed.runNow({ runId: "malformed-response" })).toMatchObject({ attempts: 1, failure: { reason: "invalid-response" } });
  expect((await malformed.status()).lastError).toBe("FRANCE_TRAVAIL_RESPONSE_INVALID");
  expect(sleep).not.toHaveBeenCalled();
  replay.fail("collection");
  const coverage = manager(replay, { sleep: async () => undefined });
  expect(await coverage.runNow({ runId: "incomplete-coverage" })).toMatchObject({ attempts: 3, retries: 2,
    failure: { reason: "coverage-incomplete", coverage: { check: "page-format" } } });
  expect(await coverage.status()).toMatchObject({ lastError: "FRANCE_TRAVAIL_COVERAGE_INCOMPLETE",
    lastRun: { failure: { reason: "coverage-incomplete", coverage: { check: "page-format" } } } });
});
it("never retries denial or missing credentials", async () => {
  const replay = createFranceTravailReplay(1); const sleep = vi.fn();
  await database.updateTable("source_registry").set({ permission_status: "paused" }).where("source_key", "=", "france-travail").execute();
  expect((await manager(replay, { sleep }).runNow({ runId: "denied" })).attempts).toBe(1);
  expect((await manager(replay).status()).health).toBe("denied");
  await database.updateTable("source_registry").set({ permission_status: "approved" }).where("source_key", "=", "france-travail").execute();
  expect((await manager(replay, { env: {}, sleep }).runNow({ runId: "unconfigured" })).attempts).toBe(1);
  expect((await manager(replay, { env: {} }).status()).health).toBe("unconfigured");
  expect(sleep).not.toHaveBeenCalled(); expect(replay.calls).toEqual([]);
});
it("advisory lock protects separate managers and stale running reports become interrupted", async () => {
  const replay = createFranceTravailReplay(1); let release!: () => void;
  let ready!: () => void; const entered = new Promise<void>((resolve) => { ready = resolve; });
  const held = withFranceTravailLock(database, async () => { ready(); await new Promise<void>((resolve) => { release = resolve; }); });
  await entered;
  expect((await manager(replay).status()).running).toBe(true);
  await expect(manager(replay).runNow()).rejects.toThrow(/busy/i);
  expect(await manager(replay).tick()).toBeNull();
  release(); await held;
  const result = await manager(replay).runNow({ runId: "interrupted" });
  await database.updateTable("source_operation_state").set({ report: JSON.stringify({ ...result, status: "running", completedAt: null }) }).execute();
  expect(await manager(replay).status()).toMatchObject({ running: false, health: "degraded", lastError: "FRANCE_TRAVAIL_INTERRUPTED", lastRun: { status: "failed", committed: false } });
});
it("stop cancels network recovery while preserving canonical state and reports one bounded attempt", async () => {
  const replay = createFranceTravailReplay(1); let entered!: () => void;
  const waiting = new Promise<void>((resolve) => { entered = resolve; });
  const fetch=vi.fn(async()=>{setImmediate(entered);throw new Error("transient");});
  const operations = manager(replay, { fetch });
  const run = operations.runNow({ runId: "cancelled" }); await waiting; await operations.stop();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(await run).toMatchObject({ status: "failed", attempts: 1, retries: 0 });
  expect((await operations.status()).lastError).toBe("FRANCE_TRAVAIL_CANCELLED");
  expect(await database.selectFrom("job_listing").selectAll().execute()).toEqual([]);
});
it("closed persisted report validation prevents malformed JSON and unknown error data crossing status", async () => {
  const replay = createFranceTravailReplay(1); await manager(replay).runNow({ runId: "malformed-report" });
  // Deliberately inject untrusted JSON through the storage boundary.
  await database.updateTable("source_operation_state").set({ report: JSON.stringify({ secret: "RAW_SECRET", status: "running" }) }).execute();
  const status = await manager(replay).status();
  expect(status).toMatchObject({ health: "degraded", lastRun: null, lastError: "FRANCE_TRAVAIL_INVALID_OPERATION_STATE" });
  expect(JSON.stringify(status)).not.toContain("RAW_SECRET");
});
it("failure diagnostics expire after 24 hours while minimal successful aggregate remains", async () => {
  const replay = createFranceTravailReplay(1); await manager(replay).runNow({ runId: "retained-report" });
  await database.updateTable("source_operation_state").set({ last_error: "FRANCE_TRAVAIL_SYNCHRONIZATION_FAILED",
    updated_at: new Date(clock.getTime() - 86_400_001) }).execute();
  expect((await manager(replay).status()).lastError).toBeNull();
  expect((await manager(replay).status()).lastRun?.runId).toBe("retained-report");
});
it("expires an old failed report while preserving an unsupported provider pause across restart",async()=>{
  const replay=createFranceTravailReplay(1);const operations=manager(replay);
  replay.fail("collection");const failed=await operations.runNow({runId:"expired-failure"});expect(failed.status).toBe("failed");
  const old=new Date(clock.getTime()-86_400_000);
  await database.updateTable("ingestion_run").set({completed_at:old}).where("status","=","failed").execute();
  await database.updateTable("source_operation_state").set({updated_at:old}).execute();
  expect(await operations.status()).toMatchObject({lastRun:null,lastError:null});
  expect(await database.selectFrom("ingestion_run").selectAll().where("status","=","failed").execute()).toEqual([]);
  await database.updateTable("source_operation_state").set({operation_key:"paused-failure",updated_at:old,last_error:"FRANCE_TRAVAIL_RATE_LIMIT_UNSUPPORTED",report:JSON.stringify({...failed,retryAfterUnsupported:true})}).execute();
  expect(await manager(replay).status()).toMatchObject({lastRun:null,lastError:"FRANCE_TRAVAIL_RATE_LIMIT_UNSUPPORTED"});
  expect(await manager(replay).tick()).toBeNull();
  await expect(manager(replay).runNow()).rejects.toThrow("FRANCE_TRAVAIL_RATE_LIMIT_UNSUPPORTED");
  expect(await database.selectFrom("source_operation_state").select(["operation_key","report"]).executeTakeFirstOrThrow()).toEqual({operation_key:"expired",report:{expired:true,retryAfterUnsupported:true}});
});
it("an overdue full deadline never widens the previous-day fetch or advances reconciliation", async () => {
  const replay = createFranceTravailReplay(1); const operations = manager(replay);
  await operations.runNow({ runId: "first-full" });
  const last = new Date(clock.getTime() - 86_400_000);
  await database.updateTable('source_sync_state').set({last_complete_at:last}).execute();
  await operations.runNow({ runId: "near-deadline", scope: "incremental" });
  expect((await operations.status()).nextRunAt).toBe(nextFranceTravailDay(clock).toISOString());
  clock = new Date(clock.getTime() + 900_001);
  expect(await operations.tick()).toBeNull();
  expect((await operations.status()).lastCompleteAt).toBe(last.toISOString());
});
it("start catches missed startup deadline once and stop awaits the canceled background operation", async () => {
  const replay = createFranceTravailReplay(1); let entered!: () => void;
  const collecting = new Promise<void>((resolve) => { entered = resolve; });
  const fetch = vi.fn(async () => { entered(); return new Promise<Response>(() => undefined); });
  const operations = manager(replay, { fetch });
  operations.start(); operations.start(); await collecting;
  expect((await operations.status()).running).toBe(true);
  await operations.stop();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(await operations.status()).toMatchObject({ running: false, lastError: "FRANCE_TRAVAIL_CANCELLED", lastRun: { mode: "scheduled", scope: "incremental", status: "failed" } });
});

it("operation-state migration rollback preserves canonical listings and immutable Source receipts", async () => {
  const replay = createFranceTravailReplay(1); await manager(replay).runNow({ runId: "rollback-state" });
  const listings = await database.selectFrom("job_listing").selectAll().execute();
  const receipts = await database.selectFrom("ingestion_run").selectAll().execute();
  const source = await database.selectFrom("source_sync_state").selectAll().execute();
  await operationsDown(database); await operationsUp(database);
  expect(await database.selectFrom("source_operation_state").selectAll().execute()).toEqual([]);
  expect(await database.selectFrom("job_listing").selectAll().execute()).toEqual(listings);
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toEqual(receipts);
  expect(await database.selectFrom("source_sync_state").selectAll().execute()).toEqual(source);
});

it("older committed operation replay uses immutable receipts after a newer operation without Source requests", async () => {
  const replay = createFranceTravailReplay(1); const operations = manager(replay);
  const first = await operations.runNow({ runId: "older-operation" });
  await operations.runNow({ runId: "newer-operation" });
  const calls = replay.calls.length;
  expect(await operations.runNow({ runId: "older-operation" })).toMatchObject({ runId: first.runId,
    checkpoint: first.checkpoint, counts: first.counts, ingestionRunId: first.ingestionRunId, committed: true });
  expect(replay.calls).toHaveLength(calls);
  expect(await operations.runNow({ runId: "older-operation", scope: "complete" })).toMatchObject({runId:first.runId,ingestionRunId:first.ingestionRunId});
  await expect(operations.runNow({ runId: "newer-operation", mode: "scheduled" })).rejects.toThrow("FRANCE_TRAVAIL_OPERATION_CONFLICT");
  await database.updateTable("source_registry").set({ permission_status: "revoked" }).where("source_key", "=", "france-travail").execute();
  await expect(operations.runNow({ runId: "older-operation" })).rejects.toThrow("FRANCE_TRAVAIL_SYNCHRONIZATION_DENIED");
  await expect(operations.runNow({ runId: "newer-operation" })).rejects.toThrow("FRANCE_TRAVAIL_SYNCHRONIZATION_DENIED");
  expect(replay.calls).toHaveLength(calls);
});
it("future complete timestamps never report healthy", async () => {
  const replay = createFranceTravailReplay(1); await manager(replay).runNow({ runId: "future-time" });
  await database.updateTable("source_sync_state").set({ last_complete_at: new Date(clock.getTime() + 60_000) }).execute();
  expect(await manager(replay).status()).toMatchObject({ health: "degraded", counts: { stale: 0, available: 1 } });
});

it("retains nationwide degradation after a completed day collection", async () => {
  const replay = createFranceTravailReplay(1); const operations = manager(replay);
  await operations.runNow({ runId: "healthy-before-failure", scope: "complete" });
  await manager(replay, { fetch: async () => { throw new Error("transient"); }, sleep: async () => undefined }).runNow({ runId: "failed-fresh" });
  expect((await operations.status()).health).toBe("degraded");
  let entered!: () => void; let release!: () => void;
  const waiting = new Promise<void>((resolve) => { entered = resolve; });
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const recovering = manager(replay, { fetch: async (...args: Parameters<typeof fetch>) => { entered(); await gate; return replay.fetch(...args); } });
  const run = recovering.runNow({ runId: "held-recovery" });
  await waiting;
  expect(await operations.status()).toMatchObject({ health: "degraded", running: true, lastError: "FRANCE_TRAVAIL_NETWORK_FAILED" });
  release(); expect(await run).toMatchObject({ committed: true, scope: "incremental", complete:true });
  expect(await operations.status()).toMatchObject({ health: "degraded", lastError: null });
  await manager(replay, { fetch: async () => { throw new Error("transient"); }, sleep: async () => undefined }).runNow({ runId: "failed-before-incremental" });
  await operations.runNow({ runId: "incremental-recovery", scope: "incremental" });
  expect((await operations.status()).health).toBe("degraded");
});
it("defers a supported long rate-limit hint durably without early manual or startup requests", async () => {
  const replay = createFranceTravailReplay(1); await manager(replay).runNow({ runId: "quota-base", scope: "complete" });
  const before = await database.selectFrom("source_sync_state").selectAll().execute();
  const listings = await database.selectFrom("job_listing").selectAll().execute();
  const fetch = vi.fn(async () => new Response(null, { status: 429, headers: { "retry-after": "999" } }));
  const sleep = vi.fn();
  const limited = manager(replay, { fetch, sleep });
  expect(await limited.runNow({ runId: "deferred-quota" })).toMatchObject({ attempts: 1, retries: 0, rateLimits: 1, retryAfterSeconds: 999, status: "failed" });
  expect(sleep).not.toHaveBeenCalled(); expect(fetch).toHaveBeenCalledTimes(1);
  expect(await limited.status()).toMatchObject({ health: "degraded", lastError: "FRANCE_TRAVAIL_RATE_LIMITED", nextRunAt: new Date(clock.getTime() + 999_000).toISOString() });
  const restarted = manager(replay, { fetch, sleep });
  expect(await restarted.tick()).toBeNull();
  await expect(restarted.runNow({ runId: "manual-too-early" })).rejects.toThrow("FRANCE_TRAVAIL_RATE_LIMITED");
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(await database.selectFrom("source_sync_state").selectAll().execute()).toEqual(before);
  expect(await database.selectFrom("job_listing").selectAll().execute()).toEqual(listings);
});
it("unsupported Retry-After never claims a truncated deadline or loses its durable safety block", async () => {
  const replay = createFranceTravailReplay(1); const fetch = vi.fn(async () => new Response(null, { status: 429, headers: { "retry-after": "999999" } }));
  const sleep = vi.fn(); const operations = manager(replay, { fetch, sleep });
  expect(await operations.runNow({ runId: "unsupported-quota" })).toMatchObject({ attempts: 1, retries: 0, retryAfterSeconds: null, retryAfterUnsupported: true, status: "failed" });
  expect(await operations.status()).toMatchObject({ nextRunAt: null, lastError: "FRANCE_TRAVAIL_RATE_LIMIT_UNSUPPORTED" });
  clock = new Date(clock.getTime() + 86_400_001);
  const restarted = manager(replay, { fetch, sleep });
  expect(await restarted.tick()).toBeNull();
  expect((await restarted.status()).lastError).toBe("FRANCE_TRAVAIL_RATE_LIMIT_UNSUPPORTED");
  await expect(restarted.runNow({ runId: "unsupported-manual" })).rejects.toThrow("FRANCE_TRAVAIL_RATE_LIMIT_UNSUPPORTED");
  expect(fetch).toHaveBeenCalledTimes(1); expect(sleep).not.toHaveBeenCalled();
});
it("removed maintained gateway or API domain reports denied before scheduling", async () => {
  const replay = createFranceTravailReplay(1); const operations = manager(replay);
  const entry = await database.selectFrom("source_registry").selectAll().where("source_key", "=", "france-travail").executeTakeFirstOrThrow();
  for (const removed of ["api.francetravail.io", "candidat.francetravail.fr"]) {
    await database.updateTable("source_registry").set({ permitted_domains: entry.permitted_domains.split(",").map((domain) => domain.trim()).filter((domain) => domain !== removed).join(", ") }).where("source_key", "=", "france-travail").execute();
    expect((await operations.status()).health).toBe("denied");
    expect(await operations.tick()).toBeNull();
  }
  await database.updateTable("source_registry").set({ permitted_domains: entry.permitted_domains }).where("source_key", "=", "france-travail").execute();
  expect(replay.calls).toEqual([]);
});
it("honored short hint does not extend backoff for later hint-free failures", async () => {
  const replay = createFranceTravailReplay(1); let calls = 0; const waits: number[] = [];
  const fetch = vi.fn(async () => { if (calls++ === 0) return new Response(null, { status: 429, headers: { "retry-after": "2" } }); throw new Error("transient"); });
  await manager(replay, { fetch, random: () => 0.5, sleep: async (milliseconds: number) => { waits.push(milliseconds); } }).runNow({ runId: "short-then-transient" });
  expect(waits).toEqual([]); expect(fetch).toHaveBeenCalledTimes(3);
  expect(await manager(replay).status()).toMatchObject({lastError:"FRANCE_TRAVAIL_NETWORK_FAILED",
    nextRunAt:new Date(clock.getTime()+900_000).toISOString(),lastRun:{attempts:1,retries:0}});
});
it("exactly 24-hour hint remains supported with its full durable deadline", async () => {
  const replay = createFranceTravailReplay(1); const fetch = vi.fn(async () => new Response(null, { status: 429, headers: { "retry-after": "86400" } }));
  const result = await manager(replay, { fetch }).runNow({ runId: "day-quota" });
  expect(result).toMatchObject({ retryAfterSeconds: 86400, attempts: 1, status: "failed" });
  expect(result.retryAfterUnsupported).toBeUndefined();
  expect((await manager(replay).status()).nextRunAt).toBe(new Date(clock.getTime() + 86_400_000).toISOString());
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("scheduled recovery retains the previous-day window after failure cooldown", async () => {
  const replay = createFranceTravailReplay(1); await manager(replay).runNow({ runId: "scheduled-base", scope: "complete" });
  await manager(replay, { fetch: async () => { throw new Error("transient"); }, sleep: async () => undefined }).runNow({ runId: "scheduled-degraded" });
  clock = new Date(clock.getTime() + 900_001);
  expect((await manager(replay).tick())?.scope).toBe("incremental");
  expect((await manager(replay).status()).lastError).toBeNull();
});

it.each([false,true])("preserves collected work during API timeouts; exhausted=%s",{timeout:20_000},async exhausted=>{
  const replay=createFranceTravailReplay(151);let stalls=0;
  const fetch:typeof globalThis.fetch=async(input,init)=>{
    const url=new URL(String(input));
    if(url.pathname.endsWith('/offres/search')&&url.searchParams.get('range')==='150-150'&&(exhausted||stalls===0)){
      stalls++;
      return new Promise<Response>((_resolve,reject)=>{
        init?.signal?.addEventListener('abort',()=>reject(new Error('PRIVATE_TIMEOUT_BODY')),{once:true});
      });
    }
    return replay.fetch(input,init);
  };
  const head=vi.fn(async()=>({status:200}));const sleep=vi.fn(async()=>{});
  // Exercise the production timer/retry path without waiting thirty seconds per attempt.
  const setTimer=globalThis.setTimeout;
  const timer=vi.spyOn(globalThis,'setTimeout').mockImplementation((handler,milliseconds,...args)=>
    setTimer(handler,milliseconds===30_000?20:milliseconds,...args));
  const operations=manager(replay,{fetch,sleep,destinationDependencies:{...destinations,head}});
  try{
    const report=await operations.runNow({runId:`page-timeout-${exhausted}`});
    expect(report).toMatchObject({attempts:1,retries:0,rateLimits:0,complete:!exhausted,committed:!exhausted,
      status:exhausted?'failed':'completed'});
    expect(stalls).toBe(exhausted?3:1);
    expect(replay.calls.filter(value=>value.includes('/access_token'))).toHaveLength(1);
    expect(sleep).not.toHaveBeenCalled();
    if(exhausted){
      expect(report.failure).toEqual({reason:'timeout'});
      expect(report.counts.accepted).toBeGreaterThan(0);
      expect(report.counts.accepted).toBeLessThanOrEqual(150);
      expect(head).toHaveBeenCalledTimes(report.counts.accepted);
      expect(await database.selectFrom('job_listing').selectAll().execute()).toEqual([]);
      expect(await database.selectFrom('source_sync_state').selectAll().execute()).toEqual([]);
      expect((await operations.status()).lastError).toBe('FRANCE_TRAVAIL_REQUEST_TIMEOUT');
    }else{
      expect(report.counts).toMatchObject({fetched:151,accepted:151,updated:151});
      expect(head).toHaveBeenCalledTimes(151);
      expect((await operations.status()).lastError).toBeNull();
    }
  }finally{timer.mockRestore()}
});

it("keeps nonzero progress when later-page network retries exhaust without replay or publication",async()=>{
  const replay=createFranceTravailReplay(151);let failures=0;
  const fetch:typeof globalThis.fetch=async(input,init)=>{
    const url=new URL(String(input));
    if(url.pathname.endsWith('/offres/search')&&url.searchParams.get('range')==='150-150'){
      failures++;throw new Error('PRIVATE_NETWORK_FAILURE');
    }
    return replay.fetch(input,init);
  };
  const head=vi.fn(async()=>({status:200}));const sleep=vi.fn(async()=>{});
  const operations=manager(replay,{fetch,sleep,destinationDependencies:{...destinations,head}});
  const report=await operations.runNow({runId:'later-page-network-exhausted'});
  expect(report).toMatchObject({status:'failed',attempts:1,retries:0,committed:false,complete:false,failure:{reason:'network'}});
  expect(failures).toBe(3);expect(sleep).not.toHaveBeenCalled();
  expect(report.counts.fetched).toBeGreaterThan(0);expect(report.counts.fetched).toBeLessThanOrEqual(150);
  expect(head).toHaveBeenCalledTimes(report.counts.accepted);
  expect(replay.calls.filter(value=>value.includes('/access_token'))).toHaveLength(1);
  expect(await database.selectFrom('job_listing').selectAll().execute()).toEqual([]);
  expect(await database.selectFrom('source_sync_state').selectAll().execute()).toEqual([]);
  expect((await operations.status()).lastRun?.counts).toEqual(report.counts);
  expect((await manager(replay).status()).lastError).toBe('FRANCE_TRAVAIL_NETWORK_FAILED');
  expect(await manager(replay).tick()).toBeNull();
});
