import * as fs from "node:fs/promises";
import * as path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type BackupStateResult =
  | { state: "verified"; createdAt: string; path: string }
  | { state: "missing" | "invalid" };

export interface FindLatestBackupOptions {
  backupDir: string;
  verifyBackup?: (filePath: string) => Promise<void>;
}

export const verifyPgRestore = async (filePath: string): Promise<void> => {
  await execFileAsync("pg_restore", ["-l", filePath]);
};

export const createPgDumpBackup = async (
  databaseUrl: string,
  backupDir: string
): Promise<string> => {
  await fs.mkdir(backupDir, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filePath = path.join(backupDir, `backup-${timestamp}.dump`);
  await execFileAsync("pg_dump", ["-Fc", "-d", databaseUrl, "-f", filePath]);
  return filePath;
};

export const findLatestBackup = async (
  options: FindLatestBackupOptions
): Promise<BackupStateResult> => {
  const { backupDir, verifyBackup = verifyPgRestore } = options;

  let entries: string[];
  try {
    entries = await fs.readdir(backupDir);
  } catch {
    return { state: "missing" };
  }

  const dumpFiles = entries.filter((file) => file.endsWith(".dump"));
  if (dumpFiles.length === 0) {
    return { state: "missing" };
  }

  const fileStats = await Promise.all(
    dumpFiles.map(async (fileName) => {
      const fullPath = path.join(backupDir, fileName);
      const stat = await fs.stat(fullPath);
      return { path: fullPath, mtimeMs: stat.mtimeMs, mtime: stat.mtime };
    })
  );

  fileStats.sort((a, b) => b.mtimeMs - a.mtimeMs || b.path.localeCompare(a.path));
  const newest = fileStats[0];

  try {
    await verifyBackup(newest.path);
    return {
      state: "verified",
      createdAt: newest.mtime.toISOString(),
      path: newest.path,
    };
  } catch {
    return { state: "invalid" };
  }
};
