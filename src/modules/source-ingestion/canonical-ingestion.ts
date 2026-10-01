import { createHash } from "node:crypto";
import { sql, type Transaction } from "kysely";
import type { DatabaseSchema } from "../../server/database.js";
import type { CollectionAssessment } from "./assess-collection.js";
import type { PreparedListing, PreparedObservation } from "./prepare-observation.js";

const normalizedDate = (listing: PreparedListing, field: string): string | null =>
  listing.normalization[field]?.status === "known" ? listing.normalization[field].value ?? null : null;

// Shared canonical mutations only; callers own authorization, evidence eligibility and transaction.
export async function writeCanonicalObservations(tx: Transaction<DatabaseSchema>, options: {
  sourceKey: string; observations: readonly PreparedObservation[]; assessment: CollectionAssessment;
  runId: string; started: Date; assertActive: () => void;
}): Promise<{ updated: number; withdrawn: number }> {
  const { sourceKey, observations, assessment, runId, started, assertActive } = options;
  const counts = { updated: 0, withdrawn: 0 };
  const changedListingIds: string[] = [];
  const seen = new Map<string, string | null>();
  for (const [ordinal, observation] of observations.entries()) {
    assertActive();
    let id = observation.sourceListingId === null ? null : seen.get(observation.sourceListingId);
    const existing = observation.sourceListingId === null || id !== undefined ? undefined : await tx.selectFrom("job_listing")
      .selectAll().where("source_key", "=", sourceKey).where("source_listing_id", "=", observation.sourceListingId).executeTakeFirst();
    if (observation.kind === "listing" && id === undefined) {
      const originals = observation.originals;
      const publishedAt = normalizedDate(observation, "publishedAt");
      const suppressionReason = observation.safety.status === "suppression-needed" ? observation.safety.code : "destination-unchecked";
      const changed = !existing || existing.content_hash !== observation.contentHash || existing.lifecycle !== "suppressed" ||
        existing.suppression_reason !== suppressionReason;
      const values = {
        upstream_publisher_name: originals.upstreamPublisher?.name ?? null,
        upstream_listing_id: originals.upstreamPublisher?.listingId ?? null,
        deduplication_fingerprint: createHash("sha256").update(JSON.stringify([sourceKey, observation.sourceListingId,
          originals.upstreamPublisher?.name ?? null, originals.upstreamPublisher?.listingId ?? null])).digest("hex"),
        content_hash: observation.contentHash, original_values: JSON.stringify(originals),
        normalized_values: JSON.stringify({ publishedAt, updatedAt: normalizedDate(observation, "updatedAt"),
          expiresAt: normalizedDate(observation, "expiresAt"), workLocationMode: originals.workLocationMode }),
        normalization_metadata: JSON.stringify(observation.normalization), transformation_version: "prepare-v2",
        lifecycle: "suppressed" as const, suppression_reason: suppressionReason,
        last_observed_at: started, published_at: publishedAt,
        expires_at: normalizedDate(observation, "expiresAt"), withdrawn_at: null, purge_after: null, last_run_id: runId,
      };
      if (existing) {
        id = existing.id;
        await tx.updateTable("job_listing").set(changed ? values : { last_observed_at: started, last_run_id: runId })
          .where("id", "=", id).execute();
      } else {
        id = (await tx.insertInto("job_listing").values({ ...values, source_key: sourceKey, source_listing_id: observation.sourceListingId,
          first_observed_at: started }).returning("id").executeTakeFirstOrThrow()).id;
        const opportunity = await tx.insertInto("employment_opportunity").values({ earliest_published_at: publishedAt, created_at: started }).returning("id").executeTakeFirstOrThrow();
        await tx.insertInto("opportunity_membership").values({ job_listing_id: id, opportunity_id: opportunity.id, joined_at: started }).execute();
      }
      if (changed) {
        await tx.deleteFrom("application_destination").where("job_listing_id", "=", id).execute();
        await tx.deleteFrom("location_claim").where("job_listing_id", "=", id).execute();
        for (const destination of observation.destinations.applications) {
          await tx.insertInto("application_destination").values({ job_listing_id: id, url: destination.url, domain: destination.hostname,
            last_checked_at: null, failure_code: null }).execute();
        }
        await tx.insertInto("location_claim").values({ job_listing_id: id, original_evidence: JSON.stringify(originals.location),
          latitude: originals.location.latitude, longitude: originals.location.longitude, precision: originals.location.precision }).execute();
        await tx.insertInto("change_log").values({ source_key: sourceKey, job_listing_id: id, opportunity_id: null,
          run_id: runId, origin: "source", action: !existing ? "listing-created" : existing.lifecycle === "withdrawn" ? "listing-reinstated" : "listing-updated", created_at: started }).execute();
        counts.updated += 1;
        changedListingIds.push(id);
      }
      seen.set(observation.sourceListingId, id);
    } else if (existing) {
      id = existing.id;
      seen.set(existing.source_listing_id, id);
    } else if (observation.sourceListingId !== null && id === undefined) {
      seen.set(observation.sourceListingId, null);
    }
    await tx.insertInto("listing_observation").values({ source_key: sourceKey, run_id: runId, ordinal,
      job_listing_id: id ?? null, source_listing_id: observation.sourceListingId,
      content_hash: observation.kind === "listing" ? observation.contentHash : null,
      outcome: observation.kind === "listing" ? "accepted" : observation.kind === "deleted" ? "deleted" : "rejected",
      reason_code: observation.kind === "rejected" ? observation.code : null }).execute();
  }
  if (assessment.explicitDeletionEligible) {
    const deleted = assessment.deletedSourceListingIds;
    const seenIds = assessment.seenSourceListingIds;
    let targets = tx.selectFrom("job_listing").select("id").where("source_key", "=", sourceKey)
      .where("lifecycle", "!=", "withdrawn");
    targets = targets.where((eb) => eb.or([
      deleted.length > 0 ? eb("source_listing_id", "in", deleted) : eb.val(false),
      assessment.absenceWithdrawalEligible
        ? seenIds.length > 0 ? eb("source_listing_id", "not in", seenIds) : eb.val(true)
        : eb.val(false),
    ]));
    await tx.deleteFrom("application_destination").where("job_listing_id", "in", targets).execute();
    await tx.deleteFrom("location_claim").where("job_listing_id", "in", targets).execute();
    await tx.insertInto("change_log").columns(["source_key", "job_listing_id", "run_id", "origin", "action", "created_at"])
      .expression(targets.clearSelect().select(["source_key", "id as job_listing_id",
        sql<string>`${runId}::uuid`.as("run_id"), sql<"source">`'source'`.as("origin"),
        sql<string>`'listing-withdrawn'`.as("action"), sql<Date>`${started}::timestamptz`.as("created_at")])).execute();
    const withdrawn = await tx.updateTable("job_listing").set({ lifecycle: "withdrawn", suppression_reason: null,
      content_hash: null, original_values: null, normalized_values: null, normalization_metadata: "{}",
      published_at: null, expires_at: null, withdrawn_at: started,
      purge_after: new Date(started.getTime() + 90 * 86_400_000), last_run_id: runId })
      .where("id", "in", targets).executeTakeFirstOrThrow();
    counts.withdrawn = Number(withdrawn.numUpdatedRows);
  }
  if (changedListingIds.length > 0 || counts.withdrawn > 0) {
    const affectedOpportunities = tx.selectFrom("opportunity_membership").innerJoin("job_listing", "job_listing.id", "opportunity_membership.job_listing_id")
      .select("opportunity_membership.opportunity_id").where("job_listing.source_key", "=", sourceKey)
      .where((eb) => eb.or([
        changedListingIds.length > 0 ? eb("job_listing.id", "in", changedListingIds) : eb.val(false),
        eb.and([eb("job_listing.lifecycle", "=", "withdrawn"), eb("job_listing.last_run_id", "=", runId)]),
      ]));
    await tx.updateTable("employment_opportunity").set((eb) => ({
      earliest_published_at: eb.selectFrom("opportunity_membership as member").innerJoin("job_listing as listing", "listing.id", "member.job_listing_id")
        .select((aggregate) => aggregate.fn.min<Date | null>("listing.published_at").as("earliest"))
        .whereRef("member.opportunity_id", "=", "employment_opportunity.id").where("listing.lifecycle", "!=", "withdrawn"),
    })).where("id", "in", affectedOpportunities).execute();
  }
  return counts;
}
