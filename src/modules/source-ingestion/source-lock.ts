import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../../server/database.js";
import { SourceIngestionError } from "./ingest-source.js";

export const SOURCE_LOCKS = { "france-travail": 26, "la-bonne-alternance": 28 } as const;
export type LiveSourceKey = keyof typeof SOURCE_LOCKS;

/** Retrieval and maintenance share one Source session lock; different Sources stay independent. */
export async function withSourceLock<T>(database: Kysely<DatabaseSchema>, source: LiveSourceKey,
  action: (connection: Kysely<DatabaseSchema>) => Promise<T>): Promise<T> {
  return database.connection().execute(async connection => {
    if (!Object.hasOwn(SOURCE_LOCKS,source)) throw new Error("Unknown Source");
    const global=await sql<{locked:boolean}>`select pg_try_advisory_lock_shared(736279,0) as locked`.execute(connection);
    if(!global.rows[0]?.locked)throw new SourceIngestionError("Source busy");
    const key = SOURCE_LOCKS[source];
    try{
      const result = await sql<{locked:boolean}>`select pg_try_advisory_lock(736279, ${key}) as locked`.execute(connection);
      if (!result.rows[0]?.locked) throw new SourceIngestionError("Source busy");
      try { return await action(connection); }
      finally { await sql`select pg_advisory_unlock(736279, ${key})`.execute(connection); }
    }finally{await sql`select pg_advisory_unlock_shared(736279,0)`.execute(connection)}
  });
}

/** Full database replacement excludes all Source and canonical owner writes across processes. */
export async function withExclusiveMaintenance<T>(database:Kysely<DatabaseSchema>,action:(connection:Kysely<DatabaseSchema>)=>Promise<T>){
  return database.connection().execute(async connection=>{
    const result=await sql<{locked:boolean}>`select pg_try_advisory_lock(736279,0) as locked`.execute(connection);
    if(!result.rows[0]?.locked)throw new SourceIngestionError("Source busy");
    try{return await action(connection)}finally{await sql`select pg_advisory_unlock(736279,0)`.execute(connection)}
  });
}
