import type { Kysely } from "kysely";
import type { DatabaseSchema } from "../../server/database.js";
import { checkDestination, type DestinationDependencies } from "./check-destination.js";
import type { PreparationPolicy, PreparedObservation } from "./prepare-observation.js";
import { concurrentChecks } from "./concurrent-checks.js";

// Bound both database lookup size and in-flight work. The caller serializes
// spool writes; a consumer failure drains started checks before cleanup.
export async function* checkDestinationBatch(options: {
  database: Kysely<DatabaseSchema>; sourceKey: string; observations: PreparedObservation[];
  policy: PreparationPolicy; dependencies?: DestinationDependencies; concurrency: number; signal?: AbortSignal;
}): AsyncGenerator<PreparedObservation> {
  const { observations, dependencies, signal } = options;
  if (!dependencies) { yield* observations; return; }
  const ids = observations.flatMap(row => row.kind === "listing" && row.safety.status === "pending-active-checks" ? [row.sourceListingId] : []);
  const now = new Date();
  const stored = ids.length ? await options.database.selectFrom("application_destination as d")
    .innerJoin("job_listing as j", "j.id", "d.job_listing_id")
    .select(["j.source_listing_id", "d.url", "d.last_checked_at"])
    .where("j.source_key", "=", options.sourceKey).where("j.source_listing_id", "in", ids)
    .where("d.check_status", "=", "valid").where("d.failure_code", "is", null).where("d.suppressed_at", "is", null)
    .where("d.last_checked_at", ">", new Date(now.getTime() - 86_400_000)).where("d.last_checked_at", "<=", now).execute() : [];
  const cache = new Map(stored.map(row => [JSON.stringify([row.source_listing_id, row.url]), row.last_checked_at!]));
  const prepare = async (row: PreparedObservation): Promise<PreparedObservation> => {
    signal?.throwIfAborted();
    if (row.kind !== "listing" || row.safety.status !== "pending-active-checks") return row;
    const checks: NonNullable<typeof row.destinationChecks> = [];
    for (const destination of row.destinations.applications) {
      signal?.throwIfAborted();
      const rule = options.policy.applicationUrlRules?.find(value => value.hostname === destination.hostname);
      if (!rule) throw new Error("Invalid destination policy");
      const previous = cache.get(JSON.stringify([row.sourceListingId, destination.url]));
      if (previous && previous.getTime() > Date.now() - 86_400_000 && previous.getTime() <= Date.now()) {
        checks.push({ url: destination.url, result: { status: "valid", code: "ok" }, checkedAt: previous.toISOString(), cached: true });
      } else {
        const result = await checkDestination(destination.url, rule, dependencies);
        signal?.throwIfAborted();
        checks.push({ url: destination.url, result, checkedAt: new Date().toISOString() });
      }
    }
    row.destinationChecks = checks;
    return row;
  };
  yield* concurrentChecks(observations, options.concurrency, prepare);
}
