import * as fs from "node:fs/promises";
import * as path from "node:path";
import { sql, type Kysely } from "kysely";
import { z } from "zod";
import type { DatabaseSchema } from "../../server/database.js";

export const maintenanceActionSchema = z.enum([
  "run-now",
  "dry-run",
  "retry",
  "rebuild-search",
  "reprocess-normalization",
  "restore-backup",
  "reset-source",
  "pause-source",
  "resume-source",
]);
export type MaintenanceAction = z.infer<typeof maintenanceActionSchema>;
const entrySchema = z
  .object({
    at: z.iso.datetime(),
    event: z.enum([
      "app-started",
      "maintenance-failed",
      "sync-committed",
      "action-completed",
      "action-failed",
      "daily-backup-completed",
      "daily-backup-failed",
    ]),
    source: z.enum(["france-travail", "la-bonne-alternance"]).optional(),
    action: maintenanceActionSchema.optional(),
  })
  .strict();
type Entry = z.infer<typeof entrySchema>;
const maximumBytes = 2 * 1024 * 1024;
const logName = /^operations-\d{4}-\d{2}-\d{2}\.jsonl$/;

/** Closed fields only: no exception messages, URLs, credentials, Source bodies or owner text. */
export async function writeOperationalLog(
  database: Kysely<DatabaseSchema>,
  directory: string,
  event: Omit<Entry, "at">,
  now = new Date(),
) {
  const entry = entrySchema.parse({ ...event, at: now.toISOString() });
  await database.connection().execute(async (connection) => {
    const lock = await sql<{
      locked: boolean;
    }>`select pg_try_advisory_lock(736279,37) as locked`.execute(connection);
    if (!lock.rows[0]?.locked) return;
    try {
      await fs.mkdir(directory, { recursive: true, mode: 0o700 });
      const name = `operations-${now.toISOString().slice(0, 10)}.jsonl`;
      const file = path.join(directory, name);
      try {
        if (!(await fs.lstat(file)).isFile())
          throw new Error("Invalid log path");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      await fs.appendFile(file, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
      const names = (await fs.readdir(directory))
        .filter((value) => logName.test(value))
        .sort();
      let total = 0;
      for (const value of names.reverse()) {
        const candidate = path.join(directory, value);
        const stat = await fs.lstat(candidate);
        if (!stat.isFile()) continue;
        const age = now.getTime() - Date.parse(value.slice(11, 21));
        if (
          age >= 14 * 86_400_000 ||
          age < -86_400_000 ||
          total + stat.size > maximumBytes
        )
          await fs.unlink(candidate);
        else total += stat.size;
      }
    } finally {
      await sql`select pg_advisory_unlock(736279,37)`.execute(connection);
    }
  });
}
