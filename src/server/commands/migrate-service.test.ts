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
      finalizeBackup: async (path) => { events.push(`backup:finalize:${path}`); },
      applyMigrations: async () => {
        events.push("migrations:apply");
        return ["002_next_migration"];
      },
    });

    expect(events).toEqual([
      "backup:create",
      "backup:verify:/backups/pre-migration.dump",
      "backup:finalize:/backups/pre-migration.dump",
      "migrations:apply",
    ]);
    expect(result).toEqual({ applied: ["002_next_migration"], backup: "/backups/pre-migration.dump" });
  });

  it("skips backup and migration when no migrations are pending", async () => {
    const createBackup = vi.fn();
    const finalizeBackup = vi.fn();
    const applyMigrations = vi.fn();

    const result = await migrateDatabase({
      hasDatabase: async () => true,
      getPendingMigrations: async () => [],
      createBackup,
      verifyBackup: vi.fn(),
      finalizeBackup,
      applyMigrations,
    });

    expect(createBackup).not.toHaveBeenCalled();
    expect(finalizeBackup).not.toHaveBeenCalled();
    expect(applyMigrations).not.toHaveBeenCalled();
    expect(result).toEqual({ applied: [], backup: null });
  });

  it("backs up the empty starting state before bootstrap migrations", async () => {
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
      "backup:initial",
      "backup:verify:/backups/initial.dump",
      "migrations:apply",
    ]);
    expect(result).toEqual({ applied: ["001_runtime_foundation"], backup: "/backups/initial.dump" });
  });

  for (const existingData of [true, false]) {
    it(`blocks migration after verification failure (existing tables: ${existingData})`, async () => {
      const applyMigrations = vi.fn();
      await expect(migrateDatabase({
        hasDatabase: async () => existingData,
        getPendingMigrations: async () => ["002_feature"],
        createBackup: async () => "/backups/broken.dump",
        verifyBackup: async () => { throw new Error("backup could not be opened"); },
        applyMigrations,
      })).rejects.toThrow("backup could not be opened");
      expect(applyMigrations).not.toHaveBeenCalled();
    });

    it(`blocks migration after dump failure (existing tables: ${existingData})`, async () => {
      const verifyBackup = vi.fn();
      const applyMigrations = vi.fn();
      await expect(migrateDatabase({
        hasDatabase: async () => existingData,
        getPendingMigrations: async () => ["002_feature"],
        createBackup: async () => { throw new Error("dump failed"); },
        verifyBackup,
        applyMigrations,
      })).rejects.toThrow("dump failed");
      expect(verifyBackup).not.toHaveBeenCalled();
      expect(applyMigrations).not.toHaveBeenCalled();
    });
  }

  it("blocks migrations when backup retention fails", async () => {
    const applyMigrations = vi.fn();
    await expect(migrateDatabase({
      getPendingMigrations: async () => ["002_feature"],
      createBackup: async () => "/backups/recovery.dump",
      verifyBackup: async () => {},
      finalizeBackup: async () => { throw new Error("retention failed"); },
      applyMigrations,
    })).rejects.toThrow("retention failed");
    expect(applyMigrations).not.toHaveBeenCalled();
  });

  it("retains the verified backup after a migration failure", async () => {
    const events: string[] = [];
    await expect(migrateDatabase({
      getPendingMigrations: async () => ["002_feature"],
      createBackup: async () => { events.push("backup:create"); return "/backups/recovery.dump"; },
      verifyBackup: async () => { events.push("backup:verify"); },
      applyMigrations: async () => { events.push("migrations:apply"); throw new Error("migration failed"); },
    })).rejects.toThrow("migration failed");
    expect(events).toEqual(["backup:create", "backup:verify", "migrations:apply"]);
  });
});
