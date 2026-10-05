import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, it } from "vitest";
import { createDatabase } from "../database.js";
import { runMigrations } from "../commands/migrate.js";
import { startIsolatedPostgis } from "../../test/postgis-harness.js";
import { up, down } from "./004-france-travail-destinations.js";

it("expands only the legacy domain policy, preserves approvals/custom values, and supports rollback", { timeout: 60_000 }, async () => {
  const isolated = await startIsolatedPostgis();
  const directory = await mkdtemp(join(tmpdir(), "ft-domain-migration-"));
  const database = createDatabase(isolated.connectionString);
  const original = "api.francetravail.io, francetravail.fr";
  const expanded = `${original}, candidat.francetravail.fr`;
  try {
    await runMigrations(isolated.connectionString, directory, { create: isolated.createBackup, verify: isolated.verifyBackup });
    const read = () => database.selectFrom("source_registry").selectAll().where("source_key", "=", "france-travail").executeTakeFirstOrThrow();
    expect((await read()).permitted_domains).toBe(expanded);
    for (const status of ["approved", "paused", "revoked"]) {
      await database.updateTable("source_registry").set({ permission_status: status, permitted_domains: original,
        attribution: "Preserved owner attribution", display_name: "Preserved Source name" }).where("source_key", "=", "france-travail").execute();
      const before = await read();
      await up(database);
      expect(await read()).toEqual({ ...before, permitted_domains: expanded });
      await up(database);
      expect(await read()).toEqual({ ...before, permitted_domains: expanded });
      await down(database);
      expect(await read()).toEqual(before);
      await down(database);
      expect(await read()).toEqual(before);
    }
    await database.updateTable("source_registry").set({ permitted_domains: "api.francetravail.io, custom.example.org" })
      .where("source_key", "=", "france-travail").execute();
    const custom = await read();
    await up(database); await down(database);
    expect(await read()).toEqual(custom);
  } finally {
    await database.destroy(); await isolated.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
