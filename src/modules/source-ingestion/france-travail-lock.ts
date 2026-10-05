import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../../server/database.js";
import { SourceIngestionError } from "./ingest-source.js";

// One reserved session protects retrieval, reconciliation and scheduler backoff.
// PostgreSQL balances nested acquisitions on the same session.
export async function withFranceTravailLock<T>(database: Kysely<DatabaseSchema>,
  action: (connection: Kysely<DatabaseSchema>) => Promise<T>): Promise<T> {
  return database.connection().execute(async (connection) => {
    const result = await sql<{ locked: boolean }>`select pg_try_advisory_lock(736279, 26) as locked`.execute(connection);
    if (!result.rows[0]?.locked) throw new SourceIngestionError("Source busy");
    try { return await action(connection); }
    finally { await sql`select pg_advisory_unlock(736279, 26)`.execute(connection); }
  });
}

export async function isFranceTravailLocked(database: Kysely<DatabaseSchema>): Promise<boolean> {
  const result = await sql<{ locked: boolean }>`select exists (
    select 1 from pg_locks where locktype = 'advisory' and granted
      and classid = 736279::oid and objid = 26::oid and objsubid = 2
      and database = (select oid from pg_database where datname = current_database())
  ) as locked`.execute(database);
  return result.rows[0]?.locked === true;
}
