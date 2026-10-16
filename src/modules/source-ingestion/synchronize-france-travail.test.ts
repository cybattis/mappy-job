import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "kysely";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { synchronizeFranceTravail } from "./synchronize-france-travail.js";
import { createDatabase } from "../../server/database.js";
import { runMigrations } from "../../server/commands/migrate.js";
import { startIsolatedPostgis, type IsolatedDatabase } from "../../test/postgis-harness.js";
import { createFranceTravailReplay } from "../../test/france-travail-replay.js";
import { createCatalog } from "../catalog/read-catalog.js";

let isolated: IsolatedDatabase;
let database: ReturnType<typeof createDatabase>;
let directory: string;
let seeded: Awaited<ReturnType<typeof registry>>;
const registry = () => database.selectFrom("source_registry").selectAll().where("source_key", "=", "france-travail").executeTakeFirstOrThrow();
const destinations = { resolve: async () => ["93.184.216.34"], head: async () => ({ status: 200 }) };
const snapshot = async () => ({
  listings: await database.selectFrom("job_listing").selectAll().orderBy("id").execute(),
  destinations: await database.selectFrom("application_destination").selectAll().orderBy("id").execute(),
  memberships: await database.selectFrom("opportunity_membership").selectAll().orderBy("job_listing_id").execute(),
  opportunities: await database.selectFrom("employment_opportunity").selectAll().orderBy("id").execute(),
  history: await database.selectFrom("change_log").selectAll().orderBy("id").execute(),
  state: await database.selectFrom("source_sync_state").selectAll().orderBy("source_key").execute(),
});
const run = (replay: ReturnType<typeof createFranceTravailReplay>, runId = "security-run", env: NodeJS.ProcessEnv = replay.env, fetch = replay.fetch) =>
  synchronizeFranceTravail({ database, runId, env, fetch, destinationDependencies: destinations });

beforeAll(async () => {
  isolated = await startIsolatedPostgis();
  database = createDatabase(isolated.connectionString);
  directory = await mkdtemp(join(tmpdir(), "ft-security-"));
  await runMigrations(isolated.connectionString, directory, { create: isolated.createBackup, verify: isolated.verifyBackup });
  seeded = await registry();
}, 60_000);
beforeEach(async () => {
  await sql`truncate job_listing, employment_opportunity, ingestion_run, source_sync_state cascade`.execute(database);
  await database.deleteFrom("source_registry").where("source_key", "=", "france-travail").execute();
  await database.insertInto("source_registry").values(seeded).execute();
});
afterAll(async () => {
  await database?.destroy(); await isolated?.stop();
  if (directory) await rm(directory, { recursive: true, force: true });
});

it("commits only the publication window without refreshing omitted listings or complete reconciliation", async () => {
  const replay = createFranceTravailReplay(3);
  await run(replay, "before-window");
  const before = await snapshot();
  replay.records[1].dateCreation = "2026-01-03T00:00:00Z";
  replay.records[1].intitule = "Recent observed listing";
  replay.records[2].dateCreation = "2026-01-06T00:00:00Z";
  const callsBefore = replay.calls.length;
  const result = await synchronizeFranceTravail({ database, runId:"publication-window", env:replay.env, fetch:replay.fetch,
    destinationDependencies:destinations, scope:"complete", creationWindow:{from:"2026-01-02T00:00:00Z",to:"2026-01-05T00:00:00Z"} });
  expect(result).toMatchObject({complete:true,status:"completed",checkpoint:before.state[0].checkpoint,
    counts:{fetched:1,accepted:1,updated:1,withdrawn:0}});
  const after = await snapshot();
  expect(after.state[0]).toEqual({...before.state[0],revision:before.state[0].revision+1});
  for (const id of ["J00000","J00002"]) expect(after.listings.find(row=>row.source_listing_id===id))
    .toEqual(before.listings.find(row=>row.source_listing_id===id));
  expect(after.listings.find(row=>row.source_listing_id==="J00001")?.original_values).toMatchObject({title:"Recent observed listing"});
  const calls = replay.calls.slice(callsBefore).map(value=>new URL(value));
  expect(calls.filter(url=>url.pathname.endsWith('/offres/search'))).toHaveLength(1);
  expect(calls.every(url=>url.pathname.includes('/access_token') ||
    (url.searchParams.get('minCreationDate')==='2026-01-02T00:00:00Z' && url.searchParams.get('maxCreationDate')==='2026-01-05T00:00:00Z'))).toBe(true);
});

it("denies missing, paused, revoked and malformed registry policy before network or secret-file access", async () => {
  const replay = createFranceTravailReplay(1);
  const env = { FRANCE_TRAVAIL_CLIENT_ID_FILE: "/missing/private-id", FRANCE_TRAVAIL_CLIENT_SECRET_FILE: "/missing/private-secret" };
  const variants = [null, { permission_status: "paused" }, { permission_status: "revoked" }, { display_name: " " },
    { permitted_domains: "not-a-domain" }, { permitted_domains: "candidat.francetravail.fr" }, { allowed_operations: "browse only" }];
  for (const variant of variants) {
    await database.deleteFrom("source_registry").where("source_key", "=", "france-travail").execute();
    if (variant !== null) await database.insertInto("source_registry").values({ ...seeded, ...variant }).execute();
    await expect(run(replay, "approval-denied", env)).rejects.toThrow("FRANCE_TRAVAIL_SYNCHRONIZATION_DENIED");
    expect(replay.calls).toEqual([]);
    expect(await database.selectFrom("ingestion_run").selectAll().execute()).toEqual([]);
  }
});

it("denies missing and invalid credentials before network", async () => {
  const replay = createFranceTravailReplay(1);
  for (const env of [{}, { FRANCE_TRAVAIL_CLIENT_ID: "only-id" },
    { FRANCE_TRAVAIL_CLIENT_ID: "bad\nvalue", FRANCE_TRAVAIL_CLIENT_SECRET: "synthetic-secret" },
    { ...replay.env, FRANCE_TRAVAIL_CLIENT_SECRET_FILE: "/missing/private-secret" }]) {
    await expect(run(replay, "credentials-denied", env)).rejects.toThrow(/FRANCE_TRAVAIL_CREDENTIALS_(REQUIRED|INVALID)/);
    expect(replay.calls).toEqual([]);
  }
});

it("denies an unapproved application domain before network", async () => {
  const replay = createFranceTravailReplay(1);
  await database.updateTable("source_registry").set({ permitted_domains: "api.francetravail.io" }).where("source_key", "=", "france-travail").execute();
  await expect(run(replay)).rejects.toThrow("invalid URL policy");
  expect(replay.calls).toEqual([]);
});

it.each([200,404])("checks the supplied origin-only official gateway before publication (HTTP %i)", async status => {
  const replay = createFranceTravailReplay(1);
  const gateway = replay.records[0].contact.courriel;
  replay.records[0].contact.courriel = "";
  Object.assign(replay.records[0].origineOffre, {urlOrigine:gateway});
  const head = vi.fn(async () => ({status}));
  const result = await synchronizeFranceTravail({database,runId:'origin-gateway',env:replay.env,fetch:replay.fetch,
    destinationDependencies:{...destinations,head}});
  expect(result).toMatchObject({complete:true,status:'completed',counts:{accepted:1,quarantined:0}});
  expect(head).toHaveBeenCalledTimes(1);
  expect(head.mock.calls[0]).toEqual([expect.objectContaining({url:new URL(gateway),hostname:'candidat.francetravail.fr',redirect:'manual'})]);
  expect(await database.selectFrom('application_destination').select(['url','check_status']).execute())
    .toEqual([{url:gateway,check_status:status===200?'valid':'invalid'}]);
  expect((await createCatalog(database).list()).items).toHaveLength(status===200?1:0);
});

it("rechecks data-domain approval between token acquisition and search", async () => {
  const replay = createFranceTravailReplay(1);
  const before = await snapshot();
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const response = await replay.fetch(input, init);
    if (String(input).includes("/oauth2/")) await database.updateTable("source_registry")
      .set({ permitted_domains: "candidat.francetravail.fr" }).where("source_key", "=", "france-travail").execute();
    return response;
  };
  await expect(run(replay, "data-revoked", replay.env, fetch)).rejects.toThrow("Source ingestion failed");
  expect(replay.calls).toHaveLength(1);
  expect(await snapshot()).toEqual(before);
});

it("blocks canonical commit when application permission changes during collection", async () => {
  const replay = createFranceTravailReplay(1);
  await run(replay, "initial");
  const before = await snapshot();
  const oldCatalog = await createCatalog(database).list();
  let changed = false;
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const response = await replay.fetch(input, init);
    if (!changed && String(input).includes("/offres/search")) {
      changed = true;
      await database.updateTable("source_registry").set({ permitted_domains: "api.francetravail.io" })
        .where("source_key", "=", "france-travail").execute();
    }
    return response;
  };
  await expect(run(replay, "application-revoked", replay.env, fetch)).rejects.toThrow("Source approval metadata changed");
  expect(await snapshot()).toEqual(before);
  // Restore authorization only to compare publication state independently of visibility policy.
  await database.updateTable("source_registry").set(seeded).where("source_key", "=", "france-travail").execute();
  expect(await createCatalog(database).list()).toEqual(oldCatalog);
});

it.each(["identity", "title"] as const)("quarantines a malformed %s after valid rows without losing updates", { timeout: 20_000 }, async invalid => {
  const replay = createFranceTravailReplay(151);
  await run(replay, "initial");
  const before = await snapshot();
  for (const record of replay.records) record.intitule = "Observed valid update";
  const priorId = replay.records[150].id;
  replay.records[150].description = "PRIVATE_REJECTED_BODY";
  if (invalid === "identity") replay.records[150].id = "https://private.invalid/?token=PRIVATE_TOKEN";
  else replay.records[150].intitule = "";
  const report = await run(replay, `quarantined-${invalid}`);
  expect(report).toMatchObject({ status: "incomplete", complete: false,
    checkpoint: before.state[0]?.checkpoint, revision: (before.state[0]?.revision ?? 0) + 1,
    counts: { fetched: 151, accepted: 150, quarantined: 1, updated: 150, withdrawn: 0 } });
  const after = await snapshot();
  expect(after.listings).toHaveLength(151);
  expect(after.listings.find(record => record.source_listing_id === priorId)).toEqual(before.listings.find(record => record.source_listing_id === priorId));
  expect(after.state[0]).toEqual({ ...before.state[0], revision: (before.state[0]?.revision ?? 0) + 1 });
  const rejected = await database.selectFrom("listing_observation").selectAll().where("run_id", "=", report.runId!)
    .where("outcome", "=", "rejected").execute();
  expect(rejected).toHaveLength(1);
  expect(rejected[0]).toMatchObject({ source_listing_id: invalid === "identity" ? null : priorId,
    reason_code: invalid === "identity" ? "invalid-record" : "missing-required-field" });
  const receipts = await database.selectFrom("ingestion_run").selectAll().execute();
  expect(receipts.some(record => record.status === "failed")).toBe(false);
  expect(JSON.stringify({ after, rejected, receipts })).not.toMatch(/PRIVATE_REJECTED_BODY|PRIVATE_TOKEN|private\.invalid/);
  const calls = replay.calls.length;
  expect(await run(replay, `quarantined-${invalid}`)).toEqual({ ...report, replayed: true });
  expect(replay.calls).toHaveLength(calls);
});

it("uses environment credentials without exposing them in committed receipts", async () => {
  const replay = createFranceTravailReplay(1);
  const report = await run(replay);
  expect(report.complete).toBe(true);
  const receipts = await database.selectFrom("ingestion_run").selectAll().execute();
  for (const value of [JSON.stringify(report), JSON.stringify(receipts)]) {
    expect(value).not.toContain("replay-secret"); expect(value).not.toContain("replay-client"); expect(value).not.toContain("replay-token");
  }
});

it("recovers a transient root count mismatch and commits only matched traversal records", async () => {
  const replay = createFranceTravailReplay(2);
  let roots = 0;
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const response = await replay.fetch(input, init);
    const url = new URL(String(input));
    if (url.pathname.endsWith("/offres/search") && !url.searchParams.has("minCreationDate") && ++roots === 1) {
      return Response.json({ resultats: [{ ...replay.records[0], id: "DISCARDED", intitule: "Discarded old content" }] }, {
        status: 200, headers: { "content-range": "offres 0-0/1" },
      });
    }
    return response;
  };
  const report = await run(replay, "root-count-recovered", replay.env, fetch);
  expect(report).toMatchObject({ complete: true, counts: { fetched: 2, accepted: 2 } });
  expect(roots).toBe(3);
  expect(replay.calls.filter(call => new URL(call).pathname.endsWith("/offres/search"))).toHaveLength(6);
  const persisted = await snapshot();
  expect(persisted.listings).toHaveLength(2);
  expect(JSON.stringify(persisted)).not.toContain("DISCARDED");
  expect(JSON.stringify(persisted)).not.toContain("Discarded old content");
  expect(await database.selectFrom("ingestion_run").selectAll().where("status", "=", "failed").execute()).toEqual([]);
});

it("recovers 149-row responses advertised as 150 before committing matched records", async () => {
  const replay = createFranceTravailReplay(150);
  let roots = 0;
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const response = await replay.fetch(input, init);
    const url = new URL(String(input));
    if (url.pathname.endsWith("/offres/search") && !url.searchParams.has("minCreationDate") && ++roots <= 2) {
      return Response.json({ resultats: [{ ...replay.records[0], id: "DISCARDED" }, ...replay.records.slice(1, 149)] }, {
        status: response.status, headers: response.headers,
      });
    }
    return response;
  };
  const report = await run(replay, "short-recovered", replay.env, fetch);
  expect(report).toMatchObject({ complete: true, counts: { fetched: 150, accepted: 150 } });
  expect(roots).toBe(4);
  const persisted = await snapshot();
  expect(persisted.listings).toHaveLength(150);
  expect(JSON.stringify(persisted)).not.toContain("DISCARDED");
  expect(await database.selectFrom("ingestion_run").selectAll().where("status", "=", "failed").execute()).toEqual([]);
});

it("commits observed rows after persistent short pages without withdrawing missing listings or advancing checkpoint", { timeout: 20_000 }, async () => {
  const replay = createFranceTravailReplay(300);
  await run(replay, "before-short-partial");
  await database.updateTable("job_listing").set({ lifecycle: "stale", last_observed_at: new Date(Date.now() - 25 * 3_600_000) }).execute();
  const before = await snapshot();
  // Every actually observed row changes; the missing last listing must stay unchanged.
  for (const row of replay.records) row.intitule = "Observed update";
  let attempts = 0;
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const response = await replay.fetch(input, init);
    const url = new URL(String(input));
    if (url.pathname.endsWith("/offres/search") && url.searchParams.get("range") === "150-299") {
      attempts++;
      return Response.json({ resultats: replay.records.slice(150, 299) }, {
        status: response.status, headers: response.headers,
      });
    }
    return response;
  };
  const report = await run(replay, "short-persistent", replay.env, fetch);
  expect(report).toMatchObject({ status: "incomplete", complete: false, checkpoint: before.state[0]?.checkpoint,
    revision: (before.state[0]?.revision ?? 0) + 1,
    counts: { fetched: 299, accepted: 299, updated: 299, withdrawn: 0 } });
  expect(attempts).toBe(3);
  const after = await snapshot();
  expect(after.state[0]).toEqual({ ...before.state[0], revision: (before.state[0]?.revision ?? 0) + 1 });
  expect(after.listings).toHaveLength(300);
  expect(after.listings.filter(row => row.lifecycle === "available")).toHaveLength(299);
  expect(after.listings.filter(row => row.lifecycle === "stale")).toHaveLength(1);
  const missingId = replay.records[299]?.id;
  expect(after.listings.find(row => row.source_listing_id === missingId)).toEqual(before.listings.find(row => row.source_listing_id === missingId));
  const receipt = await database.selectFrom("ingestion_run").selectAll().where("run_key", "=", "short-persistent").executeTakeFirstOrThrow();
  expect(receipt.status).toBe("incomplete");
  expect(receipt.proposed_checkpoint).toBeNull();
  expect(receipt.manifest).toMatchObject({ code: "incomplete-evidence", sourceReport: {
    counts: { fetched: 299, updated: 299, withdrawn: 0 }, checkpoint: before.state[0]?.checkpoint } });
});

it("commits observations when three page gaps accumulate without withdrawing missing listings", { timeout: 20_000 }, async () => {
  const replay = createFranceTravailReplay(451);
  await run(replay, "before-aggregate-partial");
  const before = await snapshot();
  for (const record of replay.records) record.intitule = "Observed aggregate update";
  const missing = new Set([299, 449, 450].map(index => replay.records[index].id));
  let shortRequests = 0;
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const response = await replay.fetch(input, init);
    const url = new URL(String(input));
    const range = url.searchParams.get("range");
    if (url.pathname.endsWith("/offres/search") && range && ["150-299", "300-449", "450-450"].includes(range)) {
      shortRequests++;
      const [first, last] = range.split("-").map(Number);
      return Response.json({ resultats: replay.records.slice(first, last) }, {
        status: response.status, headers: response.headers,
      });
    }
    return response;
  };
  const report = await run(replay, "aggregate-partial", replay.env, fetch);
  expect(report).toMatchObject({ status: "incomplete", complete: false, checkpoint: before.state[0]?.checkpoint,
    revision: (before.state[0]?.revision ?? 0) + 1,
    counts: { fetched: 448, accepted: 448, updated: 448, withdrawn: 0 } });
  expect(shortRequests).toBe(9);
  const after = await snapshot();
  expect(after.state[0]).toEqual({ ...before.state[0], revision: (before.state[0]?.revision ?? 0) + 1 });
  expect(after.listings).toHaveLength(451);
  for (const id of missing) expect(after.listings.find(record => record.source_listing_id === id))
    .toEqual(before.listings.find(record => record.source_listing_id === id));
  const receipt = await database.selectFrom("ingestion_run").selectAll().where("id", "=", report.runId!).executeTakeFirstOrThrow();
  expect(receipt.status).toBe("incomplete");
  expect(receipt.proposed_checkpoint).toBeNull();
  const calls = replay.calls.length;
  expect(await run(replay, "aggregate-partial", replay.env, fetch)).toEqual({ ...report, replayed: true });
  expect(replay.calls).toHaveLength(calls);
  expect(await snapshot()).toEqual(after);
});

it("uses mounted credential files through production OAuth without exposing paths or values", async () => {
  const replay = createFranceTravailReplay(1);
  const id = join(directory, "synthetic-client-id"); const secret = join(directory, "synthetic-client-secret");
  await writeFile(id, "replay-client\n"); await writeFile(secret, "replay-secret\n");
  const report = await run(replay, "mounted", { FRANCE_TRAVAIL_CLIENT_ID_FILE: id,
    FRANCE_TRAVAIL_CLIENT_SECRET_FILE: secret });
  expect(report.complete).toBe(true);
  const receipts = await database.selectFrom("ingestion_run").selectAll().execute();
  for (const forbidden of [id, secret, "replay-secret", "replay-client", "replay-token"]) {
    expect(JSON.stringify(report)).not.toContain(forbidden); expect(JSON.stringify(receipts)).not.toContain(forbidden);
  }
});

it("sanitizes pre-ingestion driver failures at the public synchronization boundary", async () => {
  const replay = createFranceTravailReplay(1);
  const failure = vi.spyOn(database, "connection").mockImplementation(() => { throw new Error("private-driver-secret-and-host"); });
  try {
    await expect(run(replay)).rejects.toThrow("FRANCE_TRAVAIL_SYNCHRONIZATION_FAILED");
    expect(replay.calls).toEqual([]);
  } finally { failure.mockRestore(); }
});

it("rejects committed run-key reuse with a different collection scope without retrieval or mutation", async () => {
  const replay = createFranceTravailReplay(1);
  await run(replay);
  const before = await snapshot(); const calls = replay.calls.length;
  await expect(synchronizeFranceTravail({ database, runId: "security-run", scope: "incremental", env: replay.env,
    fetch: replay.fetch, destinationDependencies: destinations })).rejects.toThrow("Conflicting source run reuse");
  expect(replay.calls).toHaveLength(calls);
  expect(await snapshot()).toEqual(before);
});

it("uses the configured France Travail link-check concurrency",async()=>{
  const replay=createFranceTravailReplay(5);
  let release!:()=>void,ready!:()=>void;
  const held=new Promise<void>(resolve=>{release=resolve});
  const entered=new Promise<void>(resolve=>{ready=resolve});
  let active=0,maximum=0,calls=0;
  const pending=synchronizeFranceTravail({database,runId:"configured-workers",
    env:{...replay.env,FRANCE_TRAVAIL_LINK_CHECK_CONCURRENCY:"2"},fetch:replay.fetch,
    destinationDependencies:{...destinations,head:async()=>{
      active++;calls++;maximum=Math.max(maximum,active);if(active===2)ready();
      await held;active--;return {status:200};
    }}});
  try {await entered;expect(calls).toBe(2);expect(active).toBe(2)} finally{release()}
  expect(await pending).toMatchObject({complete:true,counts:{accepted:5}});
  expect(maximum).toBe(2);expect(calls).toBe(5);expect(active).toBe(0);
});
