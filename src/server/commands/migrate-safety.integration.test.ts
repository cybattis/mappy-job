import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Migrator, sql } from "kysely";
import { describe, expect, it } from "vitest";
import { createDatabase } from "../database.js";
import * as foundation from "../migrations/001-runtime-foundation.js";
import * as catalog from "../migrations/002-canonical-catalog.js";
import { startIsolatedPostgis } from "../../test/postgis-harness.js";
import { runMigrations } from "./migrate.js";

describe("pre-migration backup safety", () => {
  it("serializes backup and migration across concurrent maintenance processes", { timeout: 60_000 }, async () => {
    const isolated = await startIsolatedPostgis();
    const backupDir = await mkdtemp(join(tmpdir(), "migration-lock-"));
    const db = createDatabase(isolated.connectionString);
    let releaseBackup!: () => void;
    const backupGate = new Promise<void>((resolve) => { releaseBackup = resolve; });
    let reportBackupStarted!: () => void;
    const backupStarted = new Promise<void>((resolve) => { reportBackupStarted = resolve; });
    const events: string[] = [];
    let first: ReturnType<typeof runMigrations> | undefined;
    let second: ReturnType<typeof runMigrations> | undefined;
    try {
      first = runMigrations(isolated.connectionString, backupDir, {
        create: async (url, directory) => {
          events.push("first:create");
          reportBackupStarted();
          await backupGate;
          return isolated.createBackup(url, directory);
        },
        verify: async (archive) => { events.push("first:verify"); await isolated.verifyBackup(archive); },
      });
      await backupStarted;
      second = runMigrations(isolated.connectionString, backupDir, {
        create: async (url, directory) => { events.push("second:create"); return isolated.createBackup(url, directory); },
        verify: isolated.verifyBackup,
      });
      // Observe the second session waiting on the outer lock, rather than relying on a delay.
      const deadline = Date.now() + 10_000;
      let waiting = false;
      while (Date.now() < deadline && !waiting) {
        const result = await sql<{ waiting: boolean }>`select exists (
          select 1 from pg_locks where locktype = 'advisory'
          and classid = 1835102320 and objid = 23 and not granted
        ) as waiting`.execute(db);
        waiting = result.rows[0]?.waiting ?? false;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(waiting).toBe(true);
      expect(events).toEqual(["first:create"]);
      releaseBackup();
      expect((await first).applied).toEqual(["001_runtime_foundation", "002_canonical_catalog", "003_source_staging", "004_france_travail_destinations", "005_source_operation_state", "006_geography_reference", "007_search_projection", "008_destination_health", "009_private_corrections", "010_destination_cooldown", "011_search_maintenance", "012_search_source_text", "013_search_covering_indexes"]);
      expect(await second).toEqual({ applied: [], backup: null });
      expect(events).toEqual(["first:create", "first:verify"]);
    } finally {
      releaseBackup();
      await Promise.allSettled([first, second]);
      await db.destroy();
      await isolated.stop();
      await rm(backupDir, { recursive: true, force: true });
    }
  });

  it("preserves canonical data after backup and transactional migration failures", { timeout: 60_000 }, async () => {
    const isolated = await startIsolatedPostgis();
    const backupDir = await mkdtemp(join(tmpdir(), "migration-failure-"));
    const db = createDatabase(isolated.connectionString);
    try {
      const previous = await new Migrator({ db, provider: { getMigrations: async () => ({
        "001_runtime_foundation": foundation, "002_canonical_catalog": catalog,
      }) } }).migrateToLatest();
      expect(previous.error).toBeUndefined();
      await db.updateTable("source_registry").set({ display_name: "Preserved canonical data" })
        .where("source_key", "=", "france-travail").execute();
      const assertPreviousState = async () => {
        expect((await db.selectFrom("source_registry").select("display_name")
          .where("source_key", "=", "france-travail").executeTakeFirstOrThrow()).display_name)
          .toBe("Preserved canonical data");
        expect((await sql<{ name: string }>`select name from kysely_migration order by name`.execute(db))
          .rows.map((row) => row.name)).toEqual(["001_runtime_foundation", "002_canonical_catalog"]);
      };
      await expect(runMigrations(isolated.connectionString, backupDir, {
        create: isolated.createBackup,
        verify: async () => { throw new Error("archive verification rejected"); },
      })).rejects.toThrow("archive verification rejected");
      await assertPreviousState();
      // A conflicting relation forces a real numbered migration failure inside its transaction.
      await sql`create table source_staging_run (marker text)`.execute(db);
      let verifiedArchive: string | undefined;
      await expect(runMigrations(isolated.connectionString, backupDir, {
        create: isolated.createBackup,
        verify: async (archive) => { await isolated.verifyBackup(archive); verifiedArchive = archive; },
      })).rejects.toThrow();
      await assertPreviousState();
      expect(verifiedArchive).toBeTruthy();
      const restored = createDatabase(await isolated.restoreBackup(verifiedArchive!));
      try {
        expect((await restored.selectFrom("source_registry").select("display_name")
          .where("source_key", "=", "france-travail").executeTakeFirstOrThrow()).display_name)
          .toBe("Preserved canonical data");
      } finally { await restored.destroy(); }
      await sql`drop table source_staging_run`.execute(db);
      // Both failure paths release the outer lock and permit a subsequent successful upgrade.
      expect((await runMigrations(isolated.connectionString, backupDir, {
        create: isolated.createBackup, verify: isolated.verifyBackup,
      })).applied).toEqual(["003_source_staging", "004_france_travail_destinations", "005_source_operation_state", "006_geography_reference", "007_search_projection", "008_destination_health", "009_private_corrections", "010_destination_cooldown", "011_search_maintenance", "012_search_source_text", "013_search_covering_indexes"]);
    } finally {
      await db.destroy();
      await isolated.stop();
      await rm(backupDir, { recursive: true, force: true });
    }
  });
});
