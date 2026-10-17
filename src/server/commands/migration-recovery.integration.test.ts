import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Migrator, sql } from "kysely";
import { expect, it } from "vitest";
import * as foundation from "../migrations/001-runtime-foundation.js";
import * as catalog from "../migrations/002-canonical-catalog.js";
import { createDatabase } from "../database.js";
import { createServer } from "../http/create-server.js";
import { loadConfig } from "../config.js";
import { buildLiveReadinessDependencies } from "../../modules/local-operations/create-readiness-provider.js";
import { checkReadiness } from "../../modules/local-operations/readiness.js";
import { assertCanonicalCatalog } from "../../test/canonical-catalog-assertions.js";
import { startIsolatedPostgis } from "../../test/postgis-harness.js";
import { runMigrations } from "./migrate.js";

it("serves degraded readiness after a failed upgrade and restores unchanged canonical data", { timeout: 60_000 }, async () => {
  const isolated = await startIsolatedPostgis();
  const backupDir = await mkdtemp(join(tmpdir(), "canonical-migration-recovery-"));
  const db = createDatabase(isolated.connectionString);
  const dependencies = buildLiveReadinessDependencies({
    db,
    verifyBackup: isolated.verifyBackup,
    config: loadConfig({
      DATABASE_URL: isolated.connectionString, BACKUP_DIR: backupDir,
      FRANCE_TRAVAIL_CLIENT_ID: "fixture-client", FRANCE_TRAVAIL_CLIENT_SECRET: "fixture-secret",
      LA_BONNE_ALTERNANCE_API_KEY: "fixture-key",
    }),
  });
  const app = await createServer({ allowedOrigins: ["http://127.0.0.1:3081"] }, () => checkReadiness(dependencies));
  const snapshot = async (database: typeof db) => ({
    listings: await database.selectFrom("job_listing").selectAll().orderBy("id").execute(),
    overrides: await database.selectFrom("local_override").select(["id","job_listing_id","opportunity_id","kind","value","reason","created_at","cleared_at"]).orderBy("id").execute(),
    checkpoints: await database.selectFrom("source_sync_state").selectAll().orderBy("source_key").execute(),
    opportunities: await database.selectFrom("employment_opportunity").selectAll().orderBy("id").execute(),
    memberships: await database.selectFrom("opportunity_membership").selectAll().orderBy("job_listing_id").execute(),
    destinations: await database.selectFrom("application_destination").selectAll().orderBy("id").execute(),
    locations: await database.selectFrom("location_claim").selectAll().orderBy("id").execute(),
  });
  try {
    const previous = await new Migrator({ db, provider: { getMigrations: async () => ({
      "001_runtime_foundation": foundation, "002_canonical_catalog": catalog,
    }) } }).migrateToLatest();
    expect(previous.error).toBeUndefined();
    await assertCanonicalCatalog(db);
    const canonical = await snapshot(db);
    const backupOperations = { create: isolated.createBackup, verify: isolated.verifyBackup };

    await expect(runMigrations(isolated.connectionString, backupDir, {
      ...backupOperations, create: async () => { throw new Error("backup unavailable"); },
    })).rejects.toThrow("backup unavailable");
    expect(await snapshot(db)).toEqual(canonical);
    const backupFailure = await app.inject({ url: "/api/readiness", headers: { host: "127.0.0.1:3081" } });
    expect(backupFailure.statusCode).toBe(503);
    expect(backupFailure.json()).toMatchObject({ overall: "degraded", checks: expect.arrayContaining([
      expect.objectContaining({ name: "schema", status: "degraded" }),
      expect.objectContaining({ name: "backup", status: "degraded" }),
    ]) });

    // A real conflicting relation fails migration 003 inside Kysely's transaction.
    await sql`create table source_staging_run (marker text)`.execute(db);
    let archive: string | undefined;
    await expect(runMigrations(isolated.connectionString, backupDir, {
      ...backupOperations,
      verify: async (file) => { await isolated.verifyBackup(file); archive = file; },
    })).rejects.toThrow();
    expect(await snapshot(db)).toEqual(canonical);
    const response = await app.inject({ url: "/api/readiness", headers: { host: "127.0.0.1:3081" } });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ overall: "degraded", checks: expect.arrayContaining([
      expect.objectContaining({ name: "database", status: "ready" }),
      expect.objectContaining({ name: "schema", status: "degraded" }),
      expect.objectContaining({ name: "backup", status: "ready" }),
    ]) });

    expect(archive).toBeDefined();
    const restored = createDatabase(await isolated.restoreBackup(archive!));
    try { expect(await snapshot(restored)).toEqual(canonical); }
    finally { await restored.destroy(); }

    await sql`drop table source_staging_run`.execute(db);
    await runMigrations(isolated.connectionString, backupDir, backupOperations);
    expect(await snapshot(db)).toEqual(canonical);
    expect(await db.selectFrom("local_override").select(["source_key","source_listing_id"]).execute()).toEqual([{source_key:"france-travail",source_listing_id:"fixture-listing"}]);
    const recovered = await app.inject({ url: "/api/readiness", headers: { host: "127.0.0.1:3081" } });
    expect(recovered.statusCode).toBe(200);
    expect(recovered.json().overall).toBe("ready");
  } finally {
    await app.close();
    await db.destroy();
    await isolated.stop();
    await rm(backupDir, { recursive: true, force: true });
  }
});
