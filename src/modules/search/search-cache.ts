import { performance } from "node:perf_hooks";
import { sql, type Transaction } from "kysely";
import type { DatabaseSchema } from "../../server/database.js";
import type { SearchResponse } from "./types.js";
import { catalogDestinationShape } from "../catalog/read-catalog.js";

// Changes to every input table advance search_projection_state.generation.
// Time passing also changes visibility, so a generation alone is insufficient.
export const createSearchCache = () => {
  const entries = new Map<string, SearchResponse>();
  let generation = "";
  let deadline = 0;
  return {
    async read(db: Transaction<DatabaseSchema>, revision: string, key: string) {
      if (revision !== generation || performance.now() >= deadline) {
        entries.clear();
        generation = revision;
        const started = performance.now();
        const row = (await sql<{ milliseconds: number }>`select greatest(0,least(60000,
          extract(epoch from (min(transition)-clock_timestamp()))*1000))::double precision as milliseconds
          from (
            select min(least(
              case when last_observed_at>now() then last_observed_at end,
              case when last_observed_at+case when source_key='la-bonne-alternance' then interval '36 hours' else interval '24 hours' end>now()
                then last_observed_at+case when source_key='la-bonne-alternance' then interval '36 hours' else interval '24 hours' end end,
              case when expires_at>now() then expires_at end)) as transition from job_listing
              where lifecycle='available' and suppression_reason is null
                and source_key in ('fixture','france-travail','la-bonne-alternance')
            union all select min(least(case when last_checked_at>now() then last_checked_at end,
              case when last_checked_at+interval '24 hours'>now() then last_checked_at+interval '24 hours' end)) from application_destination
              where check_status='valid' and suppressed_at is null and ${catalogDestinationShape("application_destination")}
            union all select min(created_at) from local_override where cleared_at is null and created_at>now()
            union all select min(least(
              case when last_complete_at>now() then last_complete_at end,
              case when last_complete_at+case when source_key='la-bonne-alternance' then interval '36 hours' else interval '24 hours' end>now()
                then last_complete_at+case when source_key='la-bonne-alternance' then interval '36 hours' else interval '24 hours' end end,
              case when source_view_updated_at>now() then source_view_updated_at end,
              case when source_view_updated_at+interval '36 hours'>now() then source_view_updated_at+interval '36 hours' end)) from source_sync_state
          ) clocks`.execute(db)).rows[0];
        deadline = started + (row?.milliseconds ?? 0);
      }
      const result = entries.get(key);
      return result ? structuredClone(result) : undefined;
    },
    write(revision: string, key: string, response: SearchResponse) {
      if (generation !== revision || performance.now() >= deadline) return;
      if (entries.size >= 32) entries.delete(entries.keys().next().value!);
      entries.set(key, structuredClone(response));
    },
  };
};
