import * as fs from "node:fs/promises";
import * as path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";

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

export const pruneBackups = async (
  backupDir: string,
  keepCount: number = 7,
  protectedBackup?: string
): Promise<string[]> => {
  if (!Number.isSafeInteger(keepCount) || keepCount < 1) {
    throw new Error("Backup retention count must be a positive integer");
  }
  let entries: string[];
  try {
    entries = await fs.readdir(backupDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }

  const dumpFiles = entries.filter((file) => file.endsWith(".dump"));
  const protectedPath = protectedBackup === undefined ? undefined : path.resolve(protectedBackup);
  if (protectedPath !== undefined &&
      !dumpFiles.some((file) => path.resolve(backupDir, file) === protectedPath)) {
    throw new Error("Protected backup is missing from retention directory");
  }
  if (dumpFiles.length <= keepCount) {
    return [];
  }

  const fileStats = await Promise.all(
    dumpFiles.map(async (fileName) => {
      const fullPath = path.join(backupDir, fileName);
      const stat = await fs.stat(fullPath);
      return { path: fullPath, mtimeMs: stat.mtimeMs };
    })
  );

  fileStats.sort((a, b) => b.mtimeMs - a.mtimeMs || b.path.localeCompare(a.path));

  const candidates = fileStats.filter((file) => path.resolve(file.path) !== protectedPath);
  const toRemove = candidates.slice(protectedPath === undefined ? keepCount : keepCount - 1);
  await Promise.all(toRemove.map((file) => fs.unlink(file.path)));

  return toRemove.map((f) => f.path);
};

export type PgBackupOperations = {
  dump: (databaseUrl: string, filePath: string) => Promise<void>;
  verify: (filePath: string) => Promise<void>;
};

// Keep credentials out of process arguments; pg_dump reads its password from libpq's environment.
export const pgDumpInvocation = (databaseUrl: string, filePath: string) => {
  const parsed = new URL(databaseUrl);
  if (!["postgres:", "postgresql:"].includes(parsed.protocol) || parsed.searchParams.has("password")) {
    throw new Error("Unsupported backup connection string");
  }
  const password = decodeURIComponent(parsed.password);
  parsed.password = "";
  return {
    args: ["-Fc", "-d", parsed.toString(), "-f", filePath],
    env: { ...process.env, PGPASSWORD: password },
  };
};

const pgBackupOperations: PgBackupOperations = {
  dump: async (databaseUrl, filePath) => {
    const { args, env } = pgDumpInvocation(databaseUrl, filePath);
    await execFileAsync("pg_dump", args, { env });
  },
  verify: verifyPgRestore,
};

export const createPgDumpBackup = async (
  databaseUrl: string,
  backupDir: string,
  operations: PgBackupOperations = pgBackupOperations
): Promise<string> => {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filePath = path.join(backupDir, `backup-${timestamp}-${randomUUID()}.dump`);
  const partialPath = `${filePath}.partial`;
  let stage = "directory creation";
  try {
    await fs.mkdir(backupDir, { recursive: true });
    stage = "dump";
    await operations.dump(databaseUrl, partialPath);
    stage = "verification";
    await operations.verify(partialPath);
    stage = "publication";
    // Readers and retention see only completed, structurally checked archives.
    await fs.rename(partialPath, filePath);
    // Retention belongs to the caller, after all additional acceptance checks pass.
    return filePath;
  } catch {
    await fs.rm(partialPath, { force: true }).catch(() => undefined);
    // Process errors may contain the database URL and password; never propagate them.
    throw new Error(`Database backup failed during ${stage}`);
  }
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
