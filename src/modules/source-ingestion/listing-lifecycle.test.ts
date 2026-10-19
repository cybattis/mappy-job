import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "kysely";
import { beforeAll, afterAll, beforeEach, expect, it } from "vitest";
import { createDatabase } from "../../server/database.js";
import { runMigrations } from "../../server/commands/migrate.js";
import { startIsolatedPostgis } from "../../test/postgis-harness.js";
import { createFranceTravailReplay } from "../../test/france-travail-replay.js";
import { synchronizeFranceTravail } from "./synchronize-france-travail.js";
import { refreshFranceTravailLifecycle } from "./listing-lifecycle.js";

let isolated: Awaited<ReturnType<typeof startIsolatedPostgis>>;
let database: ReturnType<typeof createDatabase>;
let directory: string;
let replay: ReturnType<typeof createFranceTravailReplay>;
const synchronize = (runId: string, scope: "complete" | "incremental" = "complete") => synchronizeFranceTravail({
  database, runId, scope, env: replay.env, fetch: replay.fetch,
  destinationDependencies: { resolve: async () => ["93.184.216.34"], head: async () => ({ status: 200 }) },
});
const listings = () => database.selectFrom("job_listing").selectAll().orderBy("source_listing_id").execute();
beforeAll(async () => {
  isolated = await startIsolatedPostgis(); database = createDatabase(isolated.connectionString);
  directory = await mkdtemp(join(tmpdir(), "ft-lifecycle-"));
  await runMigrations(isolated.connectionString, directory, { create: isolated.createBackup, verify: isolated.verifyBackup });
}, 60_000);
afterAll(async () => { await database?.destroy(); await isolated?.stop(); if (directory) await rm(directory, { recursive: true, force: true }); });
beforeEach(async () => {
  await sql`truncate source_sync_state, ingestion_run, job_listing, employment_opportunity cascade`.execute(database);
  await database.updateTable("source_registry").set({ permission_status: "approved", allowed_operations: "authenticated API ingestion",
    permitted_domains: "api.francetravail.io,candidat.francetravail.fr" }).where("source_key", "=", "france-travail").execute();
  replay = createFranceTravailReplay(3); await synchronize("initial");
});

it("stores Stale per listing; incremental evidence restores observed rows without refreshing full freshness", async () => {
  const deadline = new Date(Date.now() - 25 * 3_600_000);
  await database.updateTable("source_sync_state").set({ last_complete_at: deadline }).where("source_key", "=", "france-travail").execute();
  await database.updateTable("job_listing").set({ last_observed_at: deadline }).execute();
  expect(await refreshFranceTravailLifecycle(database)).toEqual({ stale: 3, withdrawn: 0 });
  expect((await listings()).every((row) => row.lifecycle === "stale")).toBe(true);
  replay.records[0].dateActualisation = new Date().toISOString();
  replay.records[0].intitule = "Updated during degraded freshness";
  await synchronize("incremental", "incremental");
  expect((await listings())[0].lifecycle).toBe("available");
  expect((await listings()).slice(1).map(row => row.lifecycle)).toEqual(["stale", "stale"]);
  expect((await database.selectFrom("source_sync_state").selectAll().execute())[0].last_complete_at).toEqual(deadline);
  await database.updateTable("job_listing").set({ lifecycle: "suppressed", suppression_reason: "privacy-owner-hold" })
    .where("source_listing_id", "=", replay.records[1].id).execute();
  await synchronize("recovery");
  expect((await listings()).map((row) => [row.lifecycle, row.suppression_reason]))
    .toEqual([["available", null], ["suppressed", "privacy-owner-hold"], ["available", null]]);
});

it("expiry purges body and public children immediately and retains only stable tombstone evidence", async () => {
  const initial = (await listings())[0];
  await database.updateTable("job_listing").set({ expires_at: new Date(Date.now() - 1_000) }).where("id", "=", initial.id).execute();
  expect(await refreshFranceTravailLifecycle(database)).toEqual({ stale: 0, withdrawn: 1 });
  const tombstone = (await listings())[0];
  expect(tombstone).toMatchObject({ id: initial.id, source_listing_id: initial.source_listing_id, lifecycle: "withdrawn",
    original_values: null, normalized_values: null, normalization_metadata: {}, content_hash: null, published_at: null, expires_at: null });
  expect(tombstone.purge_after!.getTime() - tombstone.withdrawn_at!.getTime()).toBe(90 * 86_400_000);
  expect(await database.selectFrom("application_destination").selectAll().where("job_listing_id", "=", initial.id).execute()).toEqual([]);
  expect(await database.selectFrom("location_claim").selectAll().where("job_listing_id", "=", initial.id).execute()).toEqual([]);
  const opportunity = await database.selectFrom("employment_opportunity")
    .innerJoin("opportunity_membership", "opportunity_membership.opportunity_id", "employment_opportunity.id")
    .select("earliest_published_at").where("job_listing_id", "=", initial.id).executeTakeFirstOrThrow();
  expect(opportunity.earliest_published_at?.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  const history = await database.selectFrom("change_log").selectAll().where("job_listing_id", "=", initial.id).execute();
  expect(history.filter((row) => row.action === "listing-withdrawn")).toHaveLength(1);
  expect(await refreshFranceTravailLifecycle(database)).toEqual({ stale: 0, withdrawn: 0 });
  expect(await database.selectFrom("change_log").selectAll().where("job_listing_id", "=", initial.id).execute()).toEqual(history);
});

it("bounds lifecycle statements and rolls back prior batches if a later batch fails", { timeout: 30_000 }, async () => {
  replay = createFranceTravailReplay(1001); await synchronize("batch-clock-seed");
  const initial = await listings();
  const later = new Date(Date.now() + 25 * 3_600_000);
  await sql`create sequence test_lifecycle_batches;
    create function test_lifecycle_batch_guard() returns trigger language plpgsql as $$
    begin
      if (select count(*) from changed)>500 then raise exception 'Unbounded lifecycle write'; end if;
      if nextval('test_lifecycle_batches')=2 then raise exception 'Authored second-batch interruption'; end if;
      return null;
    end; $$;
    create trigger test_lifecycle_batch_guard after update on job_listing referencing new table as changed
      for each statement execute function test_lifecycle_batch_guard()`.execute(database);
  try {
    await expect(refreshFranceTravailLifecycle(database, later)).rejects.toThrow("Authored second-batch interruption");
    expect(await listings()).toEqual(initial);
    await sql`create or replace function test_lifecycle_batch_guard() returns trigger language plpgsql as $$
      begin if (select count(*) from changed)>500 then raise exception 'Unbounded lifecycle write'; end if; return null; end; $$`.execute(database);
    expect(await refreshFranceTravailLifecycle(database, later)).toEqual({ stale: 1001, withdrawn: 0 });
    expect((await listings()).every(row => row.lifecycle === "stale")).toBe(true);
  } finally {
    await sql`drop trigger test_lifecycle_batch_guard on job_listing; drop function test_lifecycle_batch_guard(); drop sequence test_lifecycle_batches`.execute(database);
  }
});

it("only positive complete deletion proof purges absence; reappearance retains membership and explicit suppression", async () => {
  const initial = (await listings())[0];
  const membership = await database.selectFrom("opportunity_membership").selectAll().where("job_listing_id", "=", initial.id).executeTakeFirstOrThrow();
  const removed = replay.records.shift()!;
  await synchronize("absence-incremental", "incremental");
  expect((await listings())[0].lifecycle).toBe("available");
  await database.updateTable("job_listing").set({ lifecycle: "suppressed", suppression_reason: "manual-safety-hold" })
    .where("id", "=", initial.id).execute();
  await synchronize("deleted");
  expect((await listings())[0]).toMatchObject({ lifecycle: "withdrawn", suppression_reason: "manual-safety-hold", original_values: null });
  replay.records.unshift(removed); await synchronize("reappeared");
  expect((await listings())[0]).toMatchObject({ id: initial.id, lifecycle: "suppressed", suppression_reason: "manual-safety-hold" });
  expect(await database.selectFrom("opportunity_membership").selectAll().where("job_listing_id", "=", initial.id).executeTakeFirstOrThrow()).toEqual(membership);
});

it("failed collection cannot change lifecycle or checkpoint", async () => {
  const initial = await listings(); const state = await database.selectFrom("source_sync_state").selectAll().execute();
  replay.fail("collection");
  await expect(synchronize("failed", "incremental")).rejects.toThrow("Source ingestion failed");
  expect(await listings()).toEqual(initial);
  expect(await database.selectFrom("source_sync_state").selectAll().execute()).toEqual(state);
});

it("uses exact observation deadline and rejects future observations independently of complete freshness", async () => {
  const now = new Date(); const rows = await listings();
  await database.updateTable("job_listing").set({ last_observed_at: new Date(now.getTime() - 86_400_000) }).where("id", "=", rows[0].id).execute();
  await database.updateTable("job_listing").set({ last_observed_at: new Date(now.getTime() + 1) }).where("id", "=", rows[1].id).execute();
  await database.updateTable("source_sync_state").set({ last_complete_at: null }).execute();
  expect(await refreshFranceTravailLifecycle(database, now)).toEqual({ stale: 2, withdrawn: 0 });
  expect((await listings()).map(row => row.lifecycle)).toEqual(["stale", "stale", "available"]);
});

it("recovers recent stored stale listings only with approved exact gateway checks and preserves source freshness", async () => {
  await database.updateTable("job_listing").set({ lifecycle: "stale" }).execute();
  await database.updateTable("source_sync_state").set({ last_complete_at: null }).execute();
  const state = await database.selectFrom("source_sync_state").selectAll().execute();
  expect(await refreshFranceTravailLifecycle(database)).toEqual({ stale: 0, withdrawn: 0 });
  expect((await listings()).map(row => row.lifecycle)).toEqual(["available", "available", "available"]);
  expect(await database.selectFrom("source_sync_state").selectAll().execute()).toEqual(state);
});

it.each(["missing", "invalid", "pending", "expired-check", "future-check", "wrong-url", "unapproved", "invalid-registry", "unpermitted", "suppression", "local-hide"] as const)(
  "never recovers stale listing with %s evidence", async (failure) => {
    const row = (await listings())[0]; const now = new Date();
    await database.updateTable("job_listing").set({ lifecycle: "stale" }).where("id", "=", row.id).execute();
    const destinations = database.updateTable("application_destination").where("job_listing_id", "=", row.id);
    if (failure === "missing") await database.deleteFrom("application_destination").where("job_listing_id", "=", row.id).execute();
    if (failure === "invalid" || failure === "pending") await destinations.set({ check_status: failure }).execute();
    if (failure === "expired-check") await destinations.set({ last_checked_at: new Date(now.getTime() - 86_400_000) }).execute();
    if (failure === "future-check") await destinations.set({ last_checked_at: new Date(now.getTime() + 1) }).execute();
    if (failure === "wrong-url") await destinations.set({ url: "https://candidat.francetravail.fr/offres/recherche/detail/OTHER" }).execute();
    if (failure === "unapproved") await database.updateTable("source_registry").set({ permission_status: "denied" }).where("source_key", "=", "france-travail").execute();
    if (failure === "invalid-registry") await database.updateTable("source_registry").set({ allowed_operations: "wrong" }).where("source_key", "=", "france-travail").execute();
    if (failure === "unpermitted") await database.updateTable("source_registry").set({ permitted_domains: "api.francetravail.io" }).where("source_key", "=", "france-travail").execute();
    if (failure === "suppression") await database.updateTable("job_listing").set({ suppression_reason: "manual-safety-hold" }).where("id", "=", row.id).execute();
    if (failure === "local-hide") await database.insertInto("local_override").values({ job_listing_id: row.id, kind: "hide", reason: "Owner hold", created_at: now }).execute();
    await refreshFranceTravailLifecycle(database, now);
    expect((await listings())[0].lifecycle).toBe("stale");
  });
