import { describe, expect, it } from "vitest";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as os from "node:os";

import { findLatestBackup, pruneBackups } from "./backup.js";

describe("backup operations", () => {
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
