import { sql, type Kysely, type SelectQueryBuilder, type Transaction } from "kysely";
import { evaluateSourcePermission } from "./permission.js";
import type { DatabaseSchema } from "../../server/database.js";
import { SOURCE_LOCKS, type LiveSourceKey } from "./source-lock.js";
import { lockGrouping } from "../grouping/grouping.js";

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

export function listingObservationIsCurrent(source: LiveSourceKey, listing: {last_observed_at:Date},
  sync: {last_complete_at:Date|null;source_view_updated_at:Date|null}|undefined, now: Date): boolean {
  const current = (value:Date|null|undefined, hours:number) => value !== null && value !== undefined &&
    value.getTime() > now.getTime()-hours*3_600_000 && value.getTime() <= now.getTime();
  return source === "france-travail" ? current(listing.last_observed_at,24) :
    current(listing.last_observed_at,36) && current(sync?.last_complete_at,36) && current(sync?.source_view_updated_at,36);
}

// Clock rules never derive withdrawal from failed or incomplete collection.
export async function refreshFranceTravailLifecycle(database: Kysely<DatabaseSchema>, now = new Date()):
Promise<{ stale: number; withdrawn: number }> {
  return refreshListingLifecycle(database, "france-travail", now);
}

export async function refreshListingLifecycle(database: Kysely<DatabaseSchema>, sourceKey: LiveSourceKey, now = new Date()):
Promise<{ stale: number; withdrawn: number }> {
  if (!Number.isFinite(now.getTime())) throw new Error("Invalid lifecycle clock");
  return database.transaction().execute(async (tx) => {
    const maintenance=await sql<{locked:boolean}>`select pg_try_advisory_xact_lock_shared(736279,0) as locked`.execute(tx);
    if(!maintenance.rows[0]?.locked)return {stale:0,withdrawn:0};
    const lock = await sql<{ locked: boolean }>`select pg_try_advisory_xact_lock(736279, ${SOURCE_LOCKS[sourceKey]}) as locked`.execute(tx);
    if (!lock.rows[0]?.locked) return { stale: 0, withdrawn: 0 };
    let withdrawn = 0;
    while (true) {
      const expired = await tx.selectFrom("job_listing").select("id").where("source_key", "=", sourceKey)
        .where("lifecycle", "!=", "withdrawn").where("expires_at", "<=", now).orderBy("id").limit(500).execute();
      if (!expired.length) break;
      const targets = tx.selectFrom("job_listing").select("id").where("id", "in", expired.map(row => row.id));
      withdrawn += await withdrawCanonicalListings(tx, targets, { at: now, runId: null, origin: "system_rule" });
    }
    const deadline = new Date(now.getTime() - (sourceKey === "france-travail" ? 24 : 36) * 3_600_000);
    const state = await tx.selectFrom("source_sync_state").selectAll().where("source_key", "=", sourceKey).executeTakeFirst();
    const sourceCurrent = sourceKey === "france-travail" || listingObservationIsCurrent(sourceKey, {last_observed_at:now}, state, now);
    const staleTargets = tx.selectFrom("job_listing").select("id")
      .where("source_key", "=", sourceKey).where("lifecycle", "=", "available")
      .where((eb) => eb.or([eb("last_observed_at", "<=", deadline), eb("last_observed_at", ">", now), eb.val(!sourceCurrent)]))
      .orderBy("id").limit(500);
    let stale = 0;
    while (true) {
      if (!(await staleTargets.execute()).length) break;
      const result = await tx.updateTable("job_listing").set({ lifecycle: "stale" }).where("id", "in", staleTargets).executeTakeFirstOrThrow();
      const count = Number(result.numUpdatedRows); stale += count;
      if (count < 500) break;
    }
    const source = await tx.selectFrom("source_registry").selectAll().where("source_key", "=", sourceKey).executeTakeFirst();
    if (source && sourceCurrent && evaluateSourcePermission(source) === "permitted") {
      // Reuse stored successful checks; recovery never invents a network validation.
      const restoredTargets = tx.selectFrom("job_listing").select("id")
        .where("source_key", "=", sourceKey).where("lifecycle", "=", "stale")
        .where("suppression_reason", "is", null).where("last_observed_at", ">", deadline).where("last_observed_at", "<=", now)
        .where((eb) => eb.or([eb("expires_at", "is", null), eb("expires_at", ">", now)]))
        .where(sql<boolean>`source_listing_id ~ '^[A-Za-z0-9]{1,128}$'`)
        .where(sql<boolean>`exists (select 1 from application_destination d where d.job_listing_id = job_listing.id
          and d.check_status = 'valid' and d.suppressed_at is null
          and d.last_checked_at > ${new Date(now.getTime()-86_400_000)} and d.last_checked_at <= ${now}
          and d.domain = any(${source.permitted_domains.split(",").map(domain => domain.trim())}::text[])
          and d.url like 'https://' || d.domain || '/%' and d.url !~ '[[:space:]\\\\@?#]'
          and (${sourceKey} <> 'france-travail' or d.url = 'https://candidat.francetravail.fr/offres/recherche/detail/' || job_listing.source_listing_id))`)
        .where(sql<boolean>`not exists (select 1 from local_override h where h.kind = 'hide' and h.cleared_at is null
          and h.created_at <= ${now} and (h.job_listing_id = job_listing.id or h.opportunity_id in
            (select m.opportunity_id from opportunity_membership m where m.job_listing_id = job_listing.id)))`)
        .orderBy("id").limit(500);
      while (true) {
        if (!(await restoredTargets.execute()).length) break;
        const result = await tx.updateTable("job_listing").set({ lifecycle: "available" }).where("id", "in", restoredTargets).executeTakeFirstOrThrow();
        if (Number(result.numUpdatedRows) < 500) break;
      }
    }
    return { stale, withdrawn };
  });
}

/** Purge only elapsed withdrawal tombstones; no inference from partial or failed runs. */
export async function purgeWithdrawnListings(database: Kysely<DatabaseSchema>, now = new Date()): Promise<number> {
  if (!Number.isFinite(now.getTime())) throw new Error("Invalid lifecycle clock");
  const cutoff = new Date(now.getTime()-90*86_400_000);
  const pending = await database.selectFrom("job_listing").select("id").where("withdrawn_at", "<=", cutoff)
    .where("purge_after", "<=", now).where("original_values", "is", null).limit(1).executeTakeFirst();
  if (!pending) return 0;
  return database.transaction().execute(async tx=>{
    await lockGrouping(tx);
    const result = await tx.deleteFrom("job_listing").where("withdrawn_at", "<=", new Date(now.getTime()-90*86_400_000))
      .where("purge_after", "<=", now).where("original_values", "is", null).executeTakeFirst();
    return Number(result.numDeletedRows);
  });
}
