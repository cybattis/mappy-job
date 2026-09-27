import { describe, expect, it, vi } from "vitest";

import { migrateDatabase } from "./migrate-service.js";

describe("migration command", () => {
  it("creates and verifies a backup before applying pending migrations", async () => {
    const events: string[] = [];

    const result = await migrateDatabase({
      hasDatabase: async () => true,
      createBackup: async () => {
        events.push("backup:create");
        return "/backups/pre-migration.dump";
      },
      verifyBackup: async (path) => {
        events.push(`backup:verify:${path}`);
      },
      applyMigrations: async () => {
        events.push("migrations:apply");
        return ["001_runtime_foundation"];
      },
    });

    expect(events).toEqual([
      "backup:create",
      "backup:verify:/backups/pre-migration.dump",
      "migrations:apply",
    ]);
    expect(result).toEqual({ applied: ["001_runtime_foundation"], backup: "/backups/pre-migration.dump" });
  });

  it("bootstraps an empty database without demanding a pointless backup", async () => {
    const createBackup = vi.fn();

    const result = await migrateDatabase({
      hasDatabase: async () => false,
      createBackup,
      verifyBackup: vi.fn(),
      applyMigrations: async () => ["001_runtime_foundation"],
    });

    expect(createBackup).not.toHaveBeenCalled();
    expect(result.backup).toBeNull();
  });

  it("does not apply migrations when backup verification fails", async () => {
    const applyMigrations = vi.fn();

    await expect(migrateDatabase({
      hasDatabase: async () => true,
      createBackup: async () => "/backups/broken.dump",
      verifyBackup: async () => {
        throw new Error("backup could not be opened");
      },
      applyMigrations,
    })).rejects.toThrow("backup could not be opened");

    expect(applyMigrations).not.toHaveBeenCalled();
  });
});
