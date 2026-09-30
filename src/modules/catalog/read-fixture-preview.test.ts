import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql, type Kysely } from "kysely";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { createDatabase, type DatabaseSchema } from "../../server/database.js";
import { runMigrations } from "../../server/commands/migrate.js";
import { startIsolatedPostgis, type IsolatedDatabase } from "../../test/postgis-harness.js";
import { createFixturePreview } from "./read-fixture-preview.js";

let isolated: IsolatedDatabase;
let db: Kysely<DatabaseSchema>;
let backupDir: string;
let completedRunId: string;
const now = () => new Date();

beforeAll(async () => {
  isolated = await startIsolatedPostgis();
  backupDir = await mkdtemp(join(tmpdir(), "fixture-preview-"));
  await runMigrations(isolated.connectionString, backupDir, {
    create: isolated.createBackup, verify: isolated.verifyBackup,
  });
  db = createDatabase(isolated.connectionString);
}, 60_000);
afterAll(async () => {
  await db?.destroy();
  await isolated?.stop();
  if (backupDir) await rm(backupDir, { recursive: true, force: true });
});
beforeEach(async () => {
  await sql`truncate source_sync_state, ingestion_run, job_listing, employment_opportunity cascade`.execute(db);
  await db.deleteFrom("source_registry").where("source_key", "=", "fixture").execute();
  await db.insertInto("source_registry").values({ source_key: "fixture", display_name: "Offline fixture",
    permission_status: "offline-fixture", terms_version: "fixture-only-v1",
    allowed_operations: "offline fixture collection", permitted_domains: "jobs.example.org",
    cadence: "explicit offline runs only", retention_policy: "fixture", attribution: "Synthetic fixture" }).execute();
  await db.insertInto("source_sync_state").values({ source_key: "fixture", checkpoint: null,
    last_complete_at: now(), source_view_updated_at: null }).execute();
  completedRunId = (await db.insertInto("ingestion_run").values({ source_key: "fixture", run_key: "preview-complete",
    mode: "manual", status: "completed", base_checkpoint: null, proposed_checkpoint: null,
    base_revision: 0, manifest: "{}", started_at: now(), completed_at: now() })
    .returning("id").executeTakeFirstOrThrow()).id;
});

const listing = async (sourceKey = "fixture", values: Record<string, unknown> = {
  title: "Fixture engineer", employerName: "Sample employer", location: { label: "Lyon" },
  originalUrl: "https://private.example?secret=abc", applicationUrls: ["https://private.example/apply"],
}) => db.insertInto("job_listing").values({ source_key: sourceKey, source_listing_id: crypto.randomUUID(),
  lifecycle: "suppressed", suppression_reason: "destination-unchecked", transformation_version: "prepare-v2",
  original_values: JSON.stringify(values), first_observed_at: now(), last_observed_at: now(),
  published_at: new Date("2026-01-01T00:00:00Z"), last_run_id: completedRunId,
}).returning("id").executeTakeFirstOrThrow();

it("returns only bounded, whitelisted fixture fields without destination or raw evidence", async () => {
  const inserted = await listing();
  const result = await createFixturePreview(db).list();
  expect(result).toEqual({ items: [{ id: inserted.id, source: { key: "fixture", name: "Offline fixture",
    attribution: "Synthetic fixture" }, title: "Fixture engineer", employerName: "Sample employer",
    location: "Lyon", publishedAt: "2026-01-01T00:00:00.000Z" }] });
  expect(JSON.stringify(result)).not.toMatch(/private\.example|applicationDestination|originalUrl|original_values|contact/);
  for (let index = 0; index < 22; index++) await listing();
  expect((await createFixturePreview(db).list()).items).toHaveLength(20);
  expect((await createFixturePreview(db).list({ limit: 2 })).items).toHaveLength(2);
  await expect(createFixturePreview(db).list({ limit: 21 })).rejects.toThrow("Invalid fixture preview limit");
  await expect(createFixturePreview(db).list({ limit: 0 })).rejects.toThrow("Invalid fixture preview limit");
});

it("requires fixture key, offline registry, suppressed state, and current complete sync and observation", async () => {
  const inserted = await listing();
  const preview = createFixturePreview(db);
  expect((await preview.list()).items).toHaveLength(1);
  await db.updateTable("ingestion_run").set({ status: "incomplete" }).where("id", "=", completedRunId).execute();
  expect((await preview.list()).items).toEqual([]);
  await db.updateTable("ingestion_run").set({ status: "completed" }).where("id", "=", completedRunId).execute();
  await db.updateTable("job_listing").set({ lifecycle: "available", suppression_reason: null }).where("id", "=", inserted.id).execute();
  expect((await preview.list()).items).toEqual([]);
  await db.updateTable("job_listing").set({ lifecycle: "suppressed", suppression_reason: "destination-unchecked" }).where("id", "=", inserted.id).execute();
  await db.updateTable("source_registry").set({ permission_status: "revoked" }).where("source_key", "=", "fixture").execute();
  expect((await preview.list()).items).toEqual([]);
  await db.updateTable("source_registry").set({ permission_status: "offline-fixture" }).where("source_key", "=", "fixture").execute();
  await db.updateTable("source_sync_state").set({ last_complete_at: new Date(Date.now() - 25 * 3600_000) }).where("source_key", "=", "fixture").execute();
  expect((await preview.list()).items).toEqual([]);
  await db.updateTable("source_sync_state").set({ last_complete_at: now() }).where("source_key", "=", "fixture").execute();
  await db.updateTable("job_listing").set({ last_observed_at: new Date(Date.now() - 25 * 3600_000) }).where("id", "=", inserted.id).execute();
  expect((await preview.list()).items).toEqual([]);
  await db.updateTable("job_listing").set({ last_observed_at: now() }).where("id", "=", inserted.id).execute();
  await db.insertInto("job_listing").values({ source_key: "france-travail", source_listing_id: crypto.randomUUID(),
    lifecycle: "suppressed", suppression_reason: "destination-unchecked", transformation_version: "test",
    original_values: JSON.stringify({ title: "Live source" }), first_observed_at: now(), last_observed_at: now() }).execute();
  expect((await preview.list()).items).toHaveLength(1);
});

it("omits contact and URL text even when stored in display fields", async () => {
  await listing("fixture", { title: "Call +33 6 12 34 56 78", employerName: "jobs@example.org",
    location: { label: "https://example.org/private" } });
  await listing("fixture", { title: "//jobs.example.org/apply/demo", employerName: "jobs.example.org/apply/demo",
    location: { label: "Paris" } });
  const items = (await createFixturePreview(db).list()).items;
  expect(items).toHaveLength(2);
  expect(items.every((item) => item.title === "[Title unavailable]" && item.employerName === null)).toBe(true);
  expect(items.map((item) => item.location).sort()).toEqual(["Paris", null].sort());
});
