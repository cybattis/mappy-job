import { sql, type Kysely, type SelectQueryBuilder, type Transaction } from "kysely";
import { evaluateSourcePermission } from "./permission.js";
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
  // Opportunity publication is historical. Withdrawing a member must not make
  // an older opportunity look new when the same listing later reappears.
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
    const deadline = new Date(now.getTime() - 24 * 60 * 60 * 1_000);
    const stale = await tx.updateTable("job_listing").set({ lifecycle: "stale" })
      .where("source_key", "=", "france-travail").where("lifecycle", "=", "available")
      .where((eb) => eb.or([eb("last_observed_at", "<=", deadline), eb("last_observed_at", ">", now)]))
      .executeTakeFirstOrThrow();
    const source = await tx.selectFrom("source_registry").selectAll().where("source_key", "=", "france-travail").executeTakeFirst();
    if (source && evaluateSourcePermission(source) === "permitted") {
      // Reuse stored successful checks; recovery never invents a network validation.
      await tx.updateTable("job_listing").set({ lifecycle: "available" })
        .where("source_key", "=", "france-travail").where("lifecycle", "=", "stale")
        .where("suppression_reason", "is", null).where("last_observed_at", ">", deadline).where("last_observed_at", "<=", now)
        .where((eb) => eb.or([eb("expires_at", "is", null), eb("expires_at", ">", now)]))
        .where(sql<boolean>`source_listing_id ~ '^[A-Za-z0-9]{1,128}$'`)
        .where(sql<boolean>`exists (select 1 from application_destination d where d.job_listing_id = job_listing.id
          and d.check_status = 'valid' and d.last_checked_at > ${deadline} and d.last_checked_at <= ${now}
          and d.domain = 'candidat.francetravail.fr'
          and d.domain = any(${source.permitted_domains.split(",").map((domain) => domain.trim())}::text[])
          and d.url = 'https://candidat.francetravail.fr/offres/recherche/detail/' || job_listing.source_listing_id)`)
        .where(sql<boolean>`not exists (select 1 from local_override h where h.kind = 'hide' and h.cleared_at is null
          and h.created_at <= ${now} and (h.job_listing_id = job_listing.id or h.opportunity_id in
            (select m.opportunity_id from opportunity_membership m where m.job_listing_id = job_listing.id)))`)
        .execute();
    }
    return { stale: Number(stale.numUpdatedRows), withdrawn };
  });
}
