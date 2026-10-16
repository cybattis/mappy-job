import { createHash } from "node:crypto";
import { sql, type Transaction } from "kysely";
import type { DatabaseSchema } from "../../server/database.js";
import type { CollectionAssessment } from "./assess-collection.js";
import type { PreparedListing, PreparedObservation } from "./prepare-observation.js";
import { AUTOMATIC_SUPPRESSION_REASONS, withdrawCanonicalListings } from "./listing-lifecycle.js";
import { writeResolvedLocationClaim } from "../geography/resolve-location.js";
import { lockGrouping, reconcileGrouping } from "../grouping/grouping.js";

const normalizedDate = (listing: PreparedListing, field: string): string | null =>
  listing.normalization[field]?.status === "known" ? listing.normalization[field].value ?? null : null;

export function listingPublication(listing: PreparedListing): {
  lifecycle: "available" | "suppressed"; suppressionReason: string | null;
} {
  if (listing.safety.status === "suppression-needed") return { lifecycle: "suppressed", suppressionReason: listing.safety.code };
  const checks = listing.destinationChecks;
  const available = checks !== undefined && checks.length > 0 && checks.length === listing.destinations.applications.length &&
    listing.destinations.applications.every((destination) => checks.some((check) => check.url === destination.url &&
      check.result.status === "valid" && Number.isFinite(Date.parse(check.checkedAt)) &&
      Date.parse(check.checkedAt) <= Date.now() && Date.parse(check.checkedAt) >= Date.now() - 24 * 60 * 60 * 1_000));
  return { lifecycle: available ? "available" : "suppressed", suppressionReason: available ? null :
    checks?.some((check) => check.result.status === "invalid") ? "invalid-destination" : "destination-unchecked" };
}

// Shared canonical mutations only; callers own authorization, evidence eligibility and transaction.
export async function writeCanonicalObservations(tx: Transaction<DatabaseSchema>, options: {
  sourceKey: string; observations: Iterable<PreparedObservation> | AsyncIterable<PreparedObservation>; assessment: CollectionAssessment;
  runId: string; started: Date; assertActive: () => void;
  completeReconciliation?: boolean;
}): Promise<{ updated: number; withdrawn: number }> {
  const { sourceKey, observations, assessment, runId, started, assertActive } = options;
  await lockGrouping(tx);
  const counts = { updated: 0, withdrawn: 0 };
  const changedListingIds: string[] = [];
  const seen = new Map<string, string | null>();
  let ordinal = 0;
  for await (const observation of observations) {
    assertActive();
    let id = observation.sourceListingId === null ? null : seen.get(observation.sourceListingId);
    const existing = observation.sourceListingId === null || id !== undefined ? undefined : await tx.selectFrom("job_listing")
      .selectAll().where("source_key", "=", sourceKey).where("source_listing_id", "=", observation.sourceListingId).executeTakeFirst();
    if (observation.kind === "listing" && id === undefined) {
      const originals = observation.originals;
      const publishedAt = normalizedDate(observation, "publishedAt");
      if (observation.destinationChecks?.some(check => check.cached)) {
        const current = existing ? await tx.selectFrom("application_destination").select(["url", "check_status", "last_checked_at", "failure_code"])
          .where("job_listing_id", "=", existing.id).forUpdate().execute() : [];
        observation.destinationChecks = observation.destinationChecks.map(check => {
          if (!check.cached || current.some(row => row.url === check.url && row.check_status === "valid" && row.failure_code === null &&
              row.last_checked_at?.toISOString() === check.checkedAt && row.last_checked_at.getTime() > Date.now() - 86_400_000 &&
              row.last_checked_at.getTime() <= Date.now())) return check;
          // Never overwrite a newer invalidation with an earlier cached success.
          return { ...check, result: { status: "retry" as const, code: "transport-error" as const } };
        });
      }
      const checked = observation.destinationChecks;
      const publication = listingPublication(observation);
      const explicitSuppression = existing?.suppression_reason &&
        !AUTOMATIC_SUPPRESSION_REASONS.some((reason) => reason === existing.suppression_reason);
      const lifecycle: DatabaseSchema["job_listing"]["lifecycle"] = explicitSuppression ? "suppressed" : publication.lifecycle;
      const suppressionReason = explicitSuppression ? existing.suppression_reason : publication.suppressionReason;
      const changed = !existing || existing.content_hash !== observation.contentHash || existing.lifecycle !== lifecycle ||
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
        lifecycle, suppression_reason: suppressionReason,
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
          const check = checked?.find((entry) => entry.url === destination.url);
          await tx.insertInto("application_destination").values({ job_listing_id: id, url: destination.url, domain: destination.hostname,
            check_status: check?.result.status === "valid" ? "valid" : check?.result.status === "invalid" ? "invalid" : "pending",
            last_checked_at: check?.checkedAt ?? null, failure_code: check && check.result.status !== "valid" ? check.result.code : null }).execute();
        }
        await writeResolvedLocationClaim<DatabaseSchema>(tx, id, originals.location);
        await tx.insertInto("change_log").values({ source_key: sourceKey, job_listing_id: id, opportunity_id: null,
          run_id: runId, origin: "source", action: !existing ? "listing-created" : existing.lifecycle === "withdrawn" ? "listing-reinstated" : "listing-updated", created_at: started }).execute();
        counts.updated += 1;
        changedListingIds.push(id);
      } else if (checked) {
        // Refresh health evidence without duplicating canonical change history or destination identities.
        for (const check of checked) {
          await tx.updateTable("application_destination").set({
            check_status: check.result.status === "valid" ? "valid" : check.result.status === "invalid" ? "invalid" : "pending", last_checked_at: check.checkedAt,
            failure_code: check.result.status === "valid" ? null : check.result.code,
          }).where("job_listing_id", "=", id).where("url", "=", check.url).execute();
        }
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
    ordinal++;
  }
  if (assessment.explicitDeletionEligible) {
    const deleted = assessment.deletedSourceListingIds;
    const seenIds = assessment.seenSourceListingIds;
    let targets = tx.selectFrom("job_listing").select("id").where("source_key", "=", sourceKey)
      .where("lifecycle", "!=", "withdrawn");
    targets = targets.where((eb) => eb.or([
      deleted.length > 0 ? sql<boolean>`source_listing_id = ANY(${deleted}::text[])` : eb.val(false),
      assessment.absenceWithdrawalEligible
        ? seenIds.length > 0 ? sql<boolean>`NOT (source_listing_id = ANY(${seenIds}::text[]))` : eb.val(true)
        : eb.val(false),
      eb("expires_at", "<=", started),
    ]));
    counts.withdrawn = await withdrawCanonicalListings(tx, targets, { at: started, runId, origin: "source" });
  }
  if (changedListingIds.length > 0 || counts.withdrawn > 0) {
    const affectedOpportunities = tx.selectFrom("opportunity_membership").innerJoin("job_listing", "job_listing.id", "opportunity_membership.job_listing_id")
      .select("opportunity_membership.opportunity_id").where("job_listing.source_key", "=", sourceKey)
      .where((eb) => eb.or([
        changedListingIds.length > 0 ? sql<boolean>`job_listing.id = ANY(${changedListingIds}::uuid[])` : eb.val(false),
        eb.and([eb("job_listing.lifecycle", "=", "withdrawn"), eb("job_listing.last_run_id", "=", runId)]),
      ]));
    await tx.updateTable("employment_opportunity").set((eb) => ({
      earliest_published_at: eb.fn<Date | null>("least", [eb.ref("employment_opportunity.earliest_published_at"),
        eb.selectFrom("opportunity_membership as member").innerJoin("job_listing as listing", "listing.id", "member.job_listing_id")
        .select((aggregate) => aggregate.fn.min<Date | null>("listing.published_at").as("earliest"))
        .whereRef("member.opportunity_id", "=", "employment_opportunity.id")]),
    })).where("id", "in", affectedOpportunities).execute();
  }
  await reconcileGrouping(tx, started);
  return counts;
}
