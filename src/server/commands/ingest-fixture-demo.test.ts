import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql, type Kysely } from "kysely";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { startIsolatedPostgis, type IsolatedDatabase } from "../../test/postgis-harness.js";
import { createDatabase, type DatabaseSchema } from "../database.js";
import { runMigrations } from "./migrate.js";
import { ingestFixtureDemo } from "./ingest-fixture-demo.js";

let isolated: IsolatedDatabase;
let database: Kysely<DatabaseSchema>;
let backupDir: string;

beforeAll(async () => {
  isolated = await startIsolatedPostgis();
  backupDir = await mkdtemp(join(tmpdir(), "fixture-demo-"));
  await runMigrations(isolated.connectionString, backupDir, {
    create: isolated.createBackup, verify: isolated.verifyBackup,
  });
  database = createDatabase(isolated.connectionString);
}, 60_000);

afterAll(async () => {
  await database?.destroy();
  await isolated?.stop();
  if (backupDir) await rm(backupDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await sql`truncate source_sync_state, ingestion_run, job_listing, employment_opportunity cascade`.execute(database);
  await database.deleteFrom("source_registry").where("source_key", "=", "fixture").execute();
});

it("ingests synthetic jobs after migration and replays without new writes", async () => {
  const first = await ingestFixtureDemo(database);
  expect(first).toMatchObject({ status: "completed", replayed: false,
    counts: { fetched: 3, accepted: 3, quarantined: 0, updated: 3, withdrawn: 0 } });
  const rows = await database.selectFrom("job_listing").select(["source_listing_id", "original_values", "lifecycle"])
    .where("source_key", "=", "fixture").execute();
  expect(rows).toHaveLength(3);
  expect(rows.every((row) => row.lifecycle === "suppressed" &&
    JSON.stringify(row.original_values).includes("jobs.example.org"))).toBe(true);
  expect(await database.selectFrom("application_destination").select("domain").execute())
    .toEqual([{ domain: "jobs.example.org" }, { domain: "jobs.example.org" }, { domain: "jobs.example.org" }]);
  const second = await ingestFixtureDemo(database);
  expect(second).toEqual({ ...first, replayed: true });
  expect(await database.selectFrom("ingestion_run").select("id").execute()).toHaveLength(1);
  expect(await database.selectFrom("change_log").select("id").execute()).toHaveLength(3);
});

it("refreshes stale synthetic records on explicit rerun, without duplicate opportunity rows", async () => {
  await ingestFixtureDemo(database);
  await database.updateTable("source_sync_state").set({ last_complete_at: new Date(Date.now() - 25 * 3_600_000) })
    .where("source_key", "=", "fixture").execute();
  const refreshed = await ingestFixtureDemo(database);
  expect(refreshed).toMatchObject({ status: "completed", replayed: false, revision: 2,
    counts: { fetched: 3, accepted: 3, updated: 0, withdrawn: 0 } });
  expect(await database.selectFrom("job_listing").select("id").execute()).toHaveLength(3);
  expect(await database.selectFrom("employment_opportunity").select("id").execute()).toHaveLength(3);
  const completed = await database.selectFrom("source_sync_state").select("last_complete_at")
    .where("source_key", "=", "fixture").executeTakeFirstOrThrow();
  expect(completed.last_complete_at!.getTime()).toBeGreaterThan(Date.now() - 60_000);
});

it("preserves denied fixture permission and leaves ingestion state unchanged", async () => {
  await database.insertInto("source_registry").values({
    source_key: "fixture", display_name: "Fixture denied", permission_status: "denied",
    terms_version: "fixture-only-v1", allowed_operations: "offline fixture collection",
    permitted_domains: "jobs.example.org", cadence: "never", retention_policy: "synthetic only",
    attribution: "Synthetic fixture",
  }).execute();
  await expect(ingestFixtureDemo(database)).rejects.toThrow("offline registration required");
  expect((await database.selectFrom("source_registry").select("permission_status")
    .where("source_key", "=", "fixture").executeTakeFirst())?.permission_status).toBe("denied");
  expect(await database.selectFrom("source_sync_state").selectAll().execute()).toHaveLength(0);
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toHaveLength(0);
  expect(await database.selectFrom("job_listing").selectAll().execute()).toHaveLength(0);
});
