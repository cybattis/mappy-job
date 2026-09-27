import { describe, expect, it, vi } from "vitest";

import { migrateDatabase } from "./migrate-service.js";

describe("migration command", () => {
  it("creates and verifies a backup before applying pending migrations when tables exist", async () => {
    const events: string[] = [];

    const result = await migrateDatabase({
      hasDatabase: async () => true,
      getPendingMigrations: async () => ["002_next_migration"],
      createBackup: async () => {
        events.push("backup:create");
        return "/backups/pre-migration.dump";
      },
      verifyBackup: async (path) => {
        events.push(`backup:verify:${path}`);
      },
      applyMigrations: async () => {
        events.push("migrations:apply");
        return ["002_next_migration"];
      },
    });

    expect(events).toEqual([
      "backup:create",
      "backup:verify:/backups/pre-migration.dump",
      "migrations:apply",
    ]);
    expect(result).toEqual({ applied: ["002_next_migration"], backup: "/backups/pre-migration.dump" });
  });

  it("skips backup and migration when no migrations are pending", async () => {
    const createBackup = vi.fn();
    const applyMigrations = vi.fn();

    const result = await migrateDatabase({
      hasDatabase: async () => true,
      getPendingMigrations: async () => [],
      createBackup,
      verifyBackup: vi.fn(),
      applyMigrations,
    });

    expect(createBackup).not.toHaveBeenCalled();
    expect(applyMigrations).not.toHaveBeenCalled();
    expect(result).toEqual({ applied: [], backup: null });
  });

  it("bootstraps an empty database and creates an initial verified backup", async () => {
    const events: string[] = [];

    const result = await migrateDatabase({
      hasDatabase: async () => false,
      getPendingMigrations: async () => ["001_runtime_foundation"],
      createBackup: async () => {
        events.push("backup:initial");
        return "/backups/initial.dump";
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
      "migrations:apply",
      "backup:initial",
      "backup:verify:/backups/initial.dump",
    ]);
    expect(result).toEqual({ applied: ["001_runtime_foundation"], backup: "/backups/initial.dump" });
  });

  it("does not apply migrations when pre-migration backup verification fails", async () => {
    const applyMigrations = vi.fn();

    await expect(migrateDatabase({
      hasDatabase: async () => true,
      getPendingMigrations: async () => ["002_feature"],
      createBackup: async () => "/backups/broken.dump",
      verifyBackup: async () => {
        throw new Error("backup could not be opened");
      },
      applyMigrations,
    })).rejects.toThrow("backup could not be opened");

    expect(applyMigrations).not.toHaveBeenCalled();
  });
});
