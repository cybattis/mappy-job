import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../../server/database.js";
import { withSourceLock } from "./source-lock.js";

// One reserved session protects retrieval, reconciliation and scheduler backoff.
// PostgreSQL balances nested acquisitions on the same session.
export async function withFranceTravailLock<T>(database: Kysely<DatabaseSchema>,
  action: (connection: Kysely<DatabaseSchema>) => Promise<T>): Promise<T> {
  return withSourceLock(database, "france-travail", action);
}

export async function isFranceTravailLocked(database: Kysely<DatabaseSchema>): Promise<boolean> {
  const result = await sql<{ locked: boolean }>`select exists (
    select 1 from pg_locks where locktype = 'advisory' and granted
      and classid = 736279::oid and objid = 26::oid and objsubid = 2
      and database = (select oid from pg_database where datname = current_database())
  ) as locked`.execute(database);
  return result.rows[0]?.locked === true;
}
