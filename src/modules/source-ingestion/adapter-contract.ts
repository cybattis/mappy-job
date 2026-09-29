import type { CollectionEvent, CollectionManifest } from "./adapter.js";

// Core must still validate records and commit atomically before trusting a checkpoint.
export const validateCollection = (
  events: readonly CollectionEvent[],
  options: { allowUnidentifiedRejections?: boolean } = {}
): CollectionManifest => {
  const manifests = events.filter((event) => event.kind === "manifest");
  const terminal = events.at(-1);
  if (manifests.length !== 1 || terminal?.kind !== "manifest") {
    throw new Error("Collection requires exactly one terminal manifest");
  }
  const manifest = terminal.manifest;
  const observations = events.filter((event) => event.kind === "observation");
  if (manifest.observedCount !== observations.length) {
    throw new Error("Collection observation count mismatch");
  }
  const expected = new Set(manifest.expectedPartitions);
  const completed = new Set(manifest.completedPartitions);
  if (expected.size !== manifest.expectedPartitions.length ||
      completed.size !== manifest.completedPartitions.length ||
      [...completed].some((partition) => !expected.has(partition))) {
    throw new Error("Collection partition evidence is invalid");
  }
  if (manifest.complete && (expected.size === 0 || expected.size !== completed.size)) {
    throw new Error("Complete collection requires all expected partitions");
  }
  if (manifest.complete && !options.allowUnidentifiedRejections && observations.some((event) =>
    event.observation.kind === "rejected" && event.observation.sourceListingId === null)) {
    throw new Error("Unidentified rejection prevents complete collection");
  }
  for (const event of events) {
    if (event.kind === "observation" && event.observation.sourceListingId !== null &&
        event.observation.sourceListingId.trim().length === 0) {
      throw new Error("Collection Source identity must not be empty");
    }
    if (event.kind === "diagnostic") {
      const { attempt, retryAfterSeconds } = event.diagnostic;
      if (!Number.isSafeInteger(attempt) || attempt < 1 ||
          (retryAfterSeconds !== undefined &&
            (!Number.isFinite(retryAfterSeconds) || retryAfterSeconds < 0))) {
        throw new Error("Collection retry diagnostic is invalid");
      }
    }
  }
  return manifest;
};
