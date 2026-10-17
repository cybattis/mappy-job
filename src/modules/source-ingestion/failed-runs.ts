import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../../server/database.js";

// Failed runs never own committed canonical state. Retain sanitized diagnostics for 24 hours.
export async function pruneFailedRuns(database: Kysely<DatabaseSchema>,now=new Date()): Promise<void> {
  await database.deleteFrom("ingestion_run").where("status", "=", "failed")
    .where("completed_at", "<=", new Date(now.getTime()-86_400_000)).execute();
  // Expire failed/interrupted operation details without forgetting a durable provider pause.
  await sql`update source_operation_state set operation_key='expired',
    report=jsonb_build_object('expired',true,'retryAfterUnsupported',coalesce(report->>'retryAfterUnsupported','false')='true'),
    last_error=case when report->>'retryAfterUnsupported'='true' then 'FRANCE_TRAVAIL_RATE_LIMIT_UNSUPPORTED' else null end
    where updated_at<=${new Date(now.getTime()-86_400_000)} and report->>'status' in ('failed','running')
      and source_key in ('france-travail','la-bonne-alternance')
      and pg_try_advisory_xact_lock(736279,case source_key when 'france-travail' then 26 else 28 end)`.execute(database);
}
