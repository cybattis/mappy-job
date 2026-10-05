import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../../server/database.js";

// Failed runs never own committed canonical state. Retain sanitized diagnostics for 24 hours.
export async function pruneFailedRuns(database: Kysely<DatabaseSchema>): Promise<void> {
  await database.deleteFrom("ingestion_run").where("status", "=", "failed")
    .where("completed_at", "<", sql<Date>`now() - interval '24 hours'`).execute();
}
