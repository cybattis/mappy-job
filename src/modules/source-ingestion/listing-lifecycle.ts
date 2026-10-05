import { sql, type Kysely, type SelectQueryBuilder, type Transaction } from "kysely";
import type { DatabaseSchema } from "../../server/database.js";

export const AUTOMATIC_SUPPRESSION_REASONS = ["unsafe-destination", "missing-destination", "outside-territory",
  "unresolved-territory", "invalid-destination", "destination-unchecked"] as const;

// Withdrawals leave only identity and lifecycle evidence, preserving explicit suppression.
export async function withdrawCanonicalListings(tx: Transaction<DatabaseSchema>,
  targets: SelectQueryBuilder<DatabaseSchema, "job_listing", { id: string }>,
  options: { at: Date; runId: string | null; origin: "source" | "system_rule" }): Promise<number> {
  const { at, runId, origin } = options;
  await tx.deleteFrom("application_destination").where("job_listing_id", "in", targets).execute();
  await tx.deleteFrom("location_claim").where("job_listing_id", "in", targets).execute();
  await tx.insertInto("change_log").columns(["source_key", "job_listing_id", "run_id", "origin", "action", "created_at"])
    .expression(targets.clearSelect().select(["source_key", "id as job_listing_id",
      sql<string | null>`${runId}::uuid`.as("run_id"), sql<"source" | "system_rule">`${origin}`.as("origin"),
      sql<string>`'listing-withdrawn'`.as("action"), sql<Date>`${at}::timestamptz`.as("created_at")])).execute();
  const affected = tx.selectFrom("opportunity_membership").select("opportunity_id")
    .where("job_listing_id", "in", targets);
  await tx.updateTable("employment_opportunity").set((eb) => ({
    earliest_published_at: eb.selectFrom("opportunity_membership as member")
      .innerJoin("job_listing as listing", "listing.id", "member.job_listing_id")
      .select((aggregate) => aggregate.fn.min<Date | null>("listing.published_at").as("earliest"))
      .whereRef("member.opportunity_id", "=", "employment_opportunity.id")
      .where("listing.lifecycle", "!=", "withdrawn").where("listing.id", "not in", targets),
  })).where("id", "in", affected).execute();
  const result = await tx.updateTable("job_listing").set({ lifecycle: "withdrawn",
    suppression_reason: sql<string | null>`case when suppression_reason = ANY(${[...AUTOMATIC_SUPPRESSION_REASONS]}::text[])
      then null else suppression_reason end`,
    content_hash: null, original_values: null, normalized_values: null, normalization_metadata: "{}",
    published_at: null, expires_at: null, withdrawn_at: at,
    purge_after: new Date(at.getTime() + 90 * 86_400_000), last_run_id: runId,
  }).where("id", "in", targets).executeTakeFirstOrThrow();
  return Number(result.numUpdatedRows);
}

// Clock rules never derive withdrawal from failed or incomplete collection.
export async function refreshFranceTravailLifecycle(database: Kysely<DatabaseSchema>, now = new Date()):
Promise<{ stale: number; withdrawn: number }> {
  if (!Number.isFinite(now.getTime())) throw new Error("Invalid lifecycle clock");
  return database.transaction().execute(async (tx) => {
    const lock = await sql<{ locked: boolean }>`select pg_try_advisory_xact_lock(736279, 26) as locked`.execute(tx);
    if (!lock.rows[0]?.locked) return { stale: 0, withdrawn: 0 };
    const expired = tx.selectFrom("job_listing").select("id").where("source_key", "=", "france-travail")
      .where("lifecycle", "!=", "withdrawn").where("expires_at", "<=", now);
    const withdrawn = await withdrawCanonicalListings(tx, expired, { at: now, runId: null, origin: "system_rule" });
    const fresh = tx.selectFrom("source_sync_state").select("source_key").where("source_key", "=", "france-travail")
      .where("last_complete_at", ">", new Date(now.getTime() - 24 * 60 * 60 * 1_000)).where("last_complete_at", "<=", now);
    const stale = await tx.updateTable("job_listing").set({ lifecycle: "stale" })
      .where("source_key", "=", "france-travail").where("lifecycle", "=", "available")
      .where("source_key", "not in", fresh).executeTakeFirstOrThrow();
    return { stale: Number(stale.numUpdatedRows), withdrawn };
  });
}
