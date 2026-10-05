import { createHash } from "node:crypto";
import type { CollectionEvent, CollectionRequest, CollectionManifest, Observation } from "./adapter.js";
import { validateCollection } from "./adapter-contract.js";

export type CollectionAssessment = {
  complete: boolean;
  checkpointEligible: boolean;
  explicitDeletionEligible: boolean;
  absenceWithdrawalEligible: boolean;
  seenSourceListingIds: string[];
  deletedSourceListingIds: string[];
  unidentifiedRejections: number;
  duplicateObservations: number;
};

const fingerprint = (observation: Observation): string => {
  try {
    const encoded = JSON.stringify(observation, (_key, value: unknown) => {
      if (value !== null && typeof value === "object" && !Array.isArray(value)) {
        return Object.fromEntries(Object.entries(value).sort(([left], [right]) =>
          left < right ? -1 : left > right ? 1 : 0));
      }
      return value;
    });
    return createHash("sha256").update(encoded).digest("hex");
  } catch {
    throw new Error("Invalid staged observation");
  }
};

// Assess staged events only. Actual writes and source-exclusive commit belong to ingestion.
export const assessCollection = (
  events: readonly CollectionEvent[],
  options: { mode: CollectionRequest["mode"]; approvedBackfillWithdrawals?: boolean }
): CollectionAssessment => {
  const manifest = validateCollection(events, { allowUnidentifiedRejections: true });
  const identities = new Map<string, string>();
  const deleted = new Set<string>();
  let unidentifiedRejections = 0;
  let duplicateObservations = 0;
  for (const event of events) {
    if (event.kind !== "observation") continue;
    const observation = event.observation;
    const identity = observation.sourceListingId;
    if (identity === null) {
      unidentifiedRejections += 1;
      continue;
    }
    const hash = fingerprint(observation);
    const previous = identities.get(identity);
    if (previous !== undefined && previous !== hash) {
      throw new Error("Conflicting observations for one Source identity");
    }
    if (previous !== undefined) duplicateObservations += 1;
    identities.set(identity, hash);
    if (observation.kind === "deleted") deleted.add(identity);
  }
  return assessCollectionEvidence(manifest, { seenSourceListingIds: [...identities.keys()].sort(),
    deletedSourceListingIds: [...deleted].sort(), unidentifiedRejections, duplicateObservations }, options);
};

export function assessCollectionEvidence(manifest: CollectionManifest, evidence: Pick<CollectionAssessment,
  "seenSourceListingIds" | "deletedSourceListingIds" | "unidentifiedRejections" | "duplicateObservations">,
  options: { mode: CollectionRequest["mode"]; approvedBackfillWithdrawals?: boolean }): CollectionAssessment {
  const { unidentifiedRejections, duplicateObservations } = evidence;
  const complete = manifest.complete && unidentifiedRejections === 0;
  const checkpointEligible = complete && options.mode !== "dry-run";
  const explicitDeletionEligible = checkpointEligible &&
    (options.mode !== "backfill" || options.approvedBackfillWithdrawals === true);
  return {
    complete,
    checkpointEligible,
    explicitDeletionEligible,
    absenceWithdrawalEligible: explicitDeletionEligible && manifest.scope === "complete" && manifest.reconciliation !== "explicit-deletions",
    seenSourceListingIds: evidence.seenSourceListingIds,
    deletedSourceListingIds: evidence.deletedSourceListingIds,
    unidentifiedRejections,
    duplicateObservations,
  };
}
