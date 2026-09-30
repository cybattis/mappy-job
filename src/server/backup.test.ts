import { describe, expect, it } from "vitest";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as os from "node:os";

import { createPgDumpBackup, findLatestBackup, pgDumpInvocation, pruneBackups } from "./backup.js";
import { migrateDatabase } from "./commands/migrate-service.js";

describe("backup operations", () => {
  it("keeps database password out of pg_dump arguments", () => {
    const invocation = pgDumpInvocation("postgres://owner:s%40cret@localhost:5432/jobs?sslmode=require", "/tmp/archive.dump");
    expect(invocation.args).toEqual(["-Fc", "-d", "postgres://owner@localhost:5432/jobs?sslmode=require", "-f", "/tmp/archive.dump"]);
    expect(invocation.env.PGPASSWORD).toBe("s@cret");
    expect(JSON.stringify(invocation.args)).not.toContain("cret");
    expect(() => pgDumpInvocation("postgres://owner@localhost/jobs?password=secret", "/tmp/archive.dump"))
      .toThrow("Unsupported backup connection string");
  });

  describe("createPgDumpBackup", () => {
    const seedRecoveryCopies = async (directory: string): Promise<string[]> => {
      const files: string[] = [];
      for (let index = 0; index < 7; index++) {
        const filePath = path.join(directory, `verified-${index}.dump`);
        await fs.writeFile(filePath, `verified archive ${index}`);
        const date = new Date(Date.UTC(2026, 0, index + 1));
        await fs.utimes(filePath, date, date);
        files.push(filePath);
      }
      return files;
    };

    it("verifies only a partial archive before publication and pruning", async () => {
      const directory = await fs.mkdtemp(path.join(os.tmpdir(), "backup-publish-"));
      try {
        const originals = await seedRecoveryCopies(directory);
        const filePath = await createPgDumpBackup("postgres://test", directory, {
          dump: async (url, partialPath) => {
            expect(url).toBe("postgres://test");
            expect(partialPath).toMatch(/\.dump\.partial$/);
            await fs.writeFile(partialPath, "new archive");
            expect((await findLatestBackup({ backupDir: directory, verifyBackup: async () => {} })).state)
              .toBe("verified");
          },
          verify: async (partialPath) => {
            expect(await fs.readFile(partialPath, "utf8")).toBe("new archive");
            const files = await fs.readdir(directory);
            expect(files.filter((file) => file.endsWith(".dump"))).toHaveLength(7);
            expect(files.filter((file) => file.endsWith(".partial"))).toHaveLength(1);
            for (const original of originals) await expect(fs.access(original)).resolves.toBeUndefined();
          },
        });
        expect(filePath).toMatch(/\.dump$/);
        expect(await fs.readFile(filePath, "utf8")).toBe("new archive");
        expect(await fs.readdir(directory)).toHaveLength(8);
        await pruneBackups(directory, 7, filePath);
        expect(await fs.readdir(directory)).toHaveLength(7);
        await expect(fs.access(originals[0])).rejects.toThrow();
        for (const original of originals.slice(1)) await expect(fs.access(original)).resolves.toBeUndefined();
      } finally {
        await fs.rm(directory, { recursive: true, force: true });
      }
    });

    for (const failingStage of ["dump", "verification", "publication"] as const) {
      it(`preserves all recovery copies when ${failingStage} fails`, async () => {
        const directory = await fs.mkdtemp(path.join(os.tmpdir(), "backup-failure-"));
        try {
          const originals = await seedRecoveryCopies(directory);
          let verified = false;
          await expect(createPgDumpBackup("postgres://owner:secret@localhost/db", directory, {
            dump: async (_url, partialPath) => {
              await fs.writeFile(partialPath, "unfinished archive");
              if (failingStage === "dump") throw new Error("dump failed: password=secret");
            },
            verify: async (partialPath) => {
              verified = true;
              if (failingStage === "verification") throw new Error("invalid archive: password=secret");
              if (failingStage === "publication") await fs.unlink(partialPath);
            },
          })).rejects.toThrow(new RegExp(`^Database backup failed during ${failingStage}$`));
          expect(verified).toBe(failingStage !== "dump");
          expect((await fs.readdir(directory)).sort()).toEqual(originals.map((file) => path.basename(file)).sort());
          for (let index = 0; index < originals.length; index++) {
            expect(await fs.readFile(originals[index], "utf8")).toBe(`verified archive ${index}`);
          }
        } finally {
          await fs.rm(directory, { recursive: true, force: true });
        }
      });
    }

    it("preserves all old copies when migration-level verification rejects a published backup", async () => {
      const directory = await fs.mkdtemp(path.join(os.tmpdir(), "backup-final-check-"));
      try {
        const originals = await seedRecoveryCopies(directory);
        let finalized = false;
        let migrated = false;
        await expect(migrateDatabase({
          getPendingMigrations: async () => ["002_next"],
          createBackup: () => createPgDumpBackup("postgres://test", directory, {
            dump: async (_url, file) => { await fs.writeFile(file, "structurally valid archive"); },
            verify: async () => {},
          }),
          verifyBackup: async () => { throw new Error("additional acceptance failed"); },
          finalizeBackup: async (file) => {
            finalized = true;
            await pruneBackups(directory, 7, file);
          },
          applyMigrations: async () => { migrated = true; return ["002_next"]; },
        })).rejects.toThrow("additional acceptance failed");
        expect(finalized).toBe(false);
        expect(migrated).toBe(false);
        expect(await fs.readdir(directory)).toHaveLength(8);
        for (let index = 0; index < originals.length; index++) {
          expect(await fs.readFile(originals[index], "utf8")).toBe(`verified archive ${index}`);
        }
      } finally {
        await fs.rm(directory, { recursive: true, force: true });
      }
    });

    it("uses unique archive names for repeated creation", async () => {
      const directory = await fs.mkdtemp(path.join(os.tmpdir(), "backup-unique-"));
      try {
        const operations = {
          dump: async (_url: string, file: string) => { await fs.writeFile(file, "archive"); },
          verify: async () => {},
        };
        const first = await createPgDumpBackup("postgres://test", directory, operations);
        const second = await createPgDumpBackup("postgres://test", directory, operations);
        expect(first).not.toBe(second);
        expect(await fs.readdir(directory)).toHaveLength(2);
      } finally {
        await fs.rm(directory, { recursive: true, force: true });
      }
    });

    it("does not advertise partial files as readable backups", async () => {
      const directory = await fs.mkdtemp(path.join(os.tmpdir(), "backup-partial-"));
      try {
        await fs.writeFile(path.join(directory, "in-progress.dump.partial"), "unfinished");
        expect(await findLatestBackup({ backupDir: directory, verifyBackup: async () => {} }))
          .toEqual({ state: "missing" });
        expect(await pruneBackups(directory, 1)).toEqual([]);
        expect(await fs.readdir(directory)).toEqual(["in-progress.dump.partial"]);
      } finally {
        await fs.rm(directory, { recursive: true, force: true });
      }
    });
  });
  describe("findLatestBackup", () => {
    it("returns state missing when backup directory does not exist or has no dumps", async () => {
      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "backup-test-"));
      try {
        const result = await findLatestBackup({
          backupDir: path.join(tmpDir, "empty"),
          verifyBackup: async () => {},
        });
        expect(result).toEqual({ state: "missing" });
      } finally {
        await fs.rm(tmpDir, { recursive: true, force: true });
      }
    });

    it("returns state verified for newest valid dump file", async () => {
      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "backup-test-"));
      try {
        const file1 = path.join(tmpDir, "backup-2026-01-01T00-00-00.dump");
        const file2 = path.join(tmpDir, "backup-2026-01-02T00-00-00.dump");
        await fs.writeFile(file1, "dump1");
        await fs.writeFile(file2, "dump2");

        const result = await findLatestBackup({
          backupDir: tmpDir,
          verifyBackup: async () => {},
        });

        expect(result.state).toBe("verified");
        if (result.state === "verified") {
          expect(result.path).toBe(file2);
        }
      } finally {
        await fs.rm(tmpDir, { recursive: true, force: true });
      }
    });

    it("returns state invalid when latest dump fails verification", async () => {
      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "backup-test-"));
      try {
        const file = path.join(tmpDir, "corrupted.dump");
        await fs.writeFile(file, "garbage");

        const result = await findLatestBackup({
          backupDir: tmpDir,
          verifyBackup: async () => {
            throw new Error("corrupted file header");
          },
        });

        expect(result).toEqual({ state: "invalid" });
      } finally {
        await fs.rm(tmpDir, { recursive: true, force: true });
      }
    });
  });

  describe("pruneBackups", () => {
    it("protects the accepted archive when old copies have future timestamps", async () => {
      const directory = await fs.mkdtemp(path.join(os.tmpdir(), "backup-clock-skew-"));
      try {
        for (let index = 0; index < 7; index++) {
          const file = path.join(directory, `old-${index}.dump`);
          await fs.writeFile(file, "old archive");
          const future = new Date(Date.UTC(2099, 0, index + 1));
          await fs.utimes(file, future, future);
        }
        const accepted = path.join(directory, "accepted.dump");
        await fs.writeFile(accepted, "accepted archive");
        const removed = await pruneBackups(directory, 7, accepted);
        expect(removed).toEqual([path.join(directory, "old-0.dump")]);
        expect(await fs.readFile(accepted, "utf8")).toBe("accepted archive");
        expect(await fs.readdir(directory)).toHaveLength(7);
        await expect(pruneBackups(directory, 7, path.join(directory, "missing.dump")))
          .rejects.toThrow("Protected backup is missing");
        expect(await fs.readdir(directory)).toHaveLength(7);
      } finally {
        await fs.rm(directory, { recursive: true, force: true });
      }
    });

    it("rejects invalid retention without removing any backups", async () => {
      const directory = await fs.mkdtemp(path.join(os.tmpdir(), "backup-retention-"));
      try {
        await fs.writeFile(path.join(directory, "only-copy.dump"), "archive");
        for (const count of [0, -1, 1.5, NaN, Infinity]) {
          await expect(pruneBackups(directory, count)).rejects.toThrow("positive integer");
        }
        expect(await fs.readdir(directory)).toEqual(["only-copy.dump"]);
      } finally {
        await fs.rm(directory, { recursive: true, force: true });
      }
    });
    it("keeps only the requested number of newest backups and removes older ones", async () => {
      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "prune-test-"));
      try {
        for (let i = 1; i <= 9; i++) {
          const fileName = `backup-2026-01-0${i}T00-00-00.dump`;
          await fs.writeFile(path.join(tmpDir, fileName), `content ${i}`);
        }

        const removed = await pruneBackups(tmpDir, 7);
        expect(removed).toHaveLength(2);
        expect(removed).toContain(path.join(tmpDir, "backup-2026-01-01T00-00-00.dump"));
        expect(removed).toContain(path.join(tmpDir, "backup-2026-01-02T00-00-00.dump"));

        const remaining = await fs.readdir(tmpDir);
        expect(remaining).toHaveLength(7);
      } finally {
        await fs.rm(tmpDir, { recursive: true, force: true });
      }
    });
  });
});
