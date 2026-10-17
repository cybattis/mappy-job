import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../../server/database.js";
import { createPinnedDestinationDependencies } from "./pinned-destination-transport.js";
import type { LiveSourceKey } from "./source-lock.js";

/** A new run or process must not bypass a destination host's Retry-After hint. */
export function createStoredDestinationDependencies(
  database: Kysely<DatabaseSchema>,
  source: LiveSourceKey,
  options: { signal?: AbortSignal; concurrency?: number } = {},
) {
  const known = new Map<
    string,
    { retry_at: Date | null; unsupported: boolean }
  >();
  const pending = new Map<string, Promise<void>>();
  const pinned = createPinnedDestinationDependencies({
    ...options,
    onCooldown: async (hostname, seconds) => {
      const unsupported = !Number.isFinite(seconds) || seconds > 86_400;
      const retry_at = unsupported
        ? null
        : new Date(Date.now() + Math.max(1, seconds) * 1000);
      const prior = known.get(hostname);
      known.set(hostname, {
        retry_at:
          prior?.retry_at && retry_at && prior.retry_at > retry_at
            ? prior.retry_at
            : retry_at,
        unsupported: unsupported || prior?.unsupported === true,
      });
      await database
        .insertInto("destination_host_cooldown")
        .values({ source_key: source, hostname, retry_at, unsupported })
        .onConflict((conflict) =>
          conflict
            .columns(["source_key", "hostname"])
            .doUpdateSet({
              retry_at: sql`greatest(destination_host_cooldown.retry_at,excluded.retry_at)`,
              unsupported: sql`destination_host_cooldown.unsupported or excluded.unsupported`,
            }),
        )
        .execute();
    },
  });
  return {
    ...pinned,
    head: async (request: Parameters<typeof pinned.head>[0]) => {
      if (!known.has(request.hostname)) {
        let loading = pending.get(request.hostname);
        if (!loading) {
          loading = database
            .selectFrom("destination_host_cooldown")
            .select(["retry_at", "unsupported"])
            .where("source_key", "=", source)
            .where("hostname", "=", request.hostname)
            .executeTakeFirst()
            .then((row) => {
              if (!known.has(request.hostname))
                known.set(
                  request.hostname,
                  row ?? { retry_at: null, unsupported: false },
                );
            });
          pending.set(request.hostname, loading);
        }
        await loading;
      }
      const state = known.get(request.hostname)!;
      if (
        state.unsupported ||
        (state.retry_at && state.retry_at.getTime() > Date.now())
      )
        return { status: 429 };
      return pinned.head(request);
    },
  };
}
