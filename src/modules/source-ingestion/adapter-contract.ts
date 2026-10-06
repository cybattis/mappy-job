import { z } from "zod";
import { AdapterFailure, adapterFailureReasons, coverageFailureChecks, type AdapterFailureDetails, type CollectionEvent, type CollectionManifest } from "./adapter.js";

export const adapterFailureSchema = z.object({
  reason: z.enum(adapterFailureReasons), httpStatus: z.number().int().min(100).max(599).optional(),
  coverage: z.object({ check: z.enum(coverageFailureChecks),
    expected: z.number().int().min(0).max(100_000_000).optional(),
    observed: z.number().int().min(0).max(100_000_000).optional(),
  }).strict().optional(),
}).strict().refine(value => value.coverage === undefined || value.reason === "coverage-incomplete");

export function readAdapterFailure(error: unknown): AdapterFailureDetails | undefined {
  if (!(error instanceof AdapterFailure)) return undefined;
  const parsed = adapterFailureSchema.safeParse({ reason: error.reason, httpStatus: error.httpStatus,
    ...(error.coverage !== undefined ? { coverage: error.coverage } : {}) });
  return parsed.success ? parsed.data : undefined;
}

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
  validateCollectionManifest(manifest, observations.length);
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
      const { attempt, retryAfterSeconds, retryAfterUnsupported } = event.diagnostic;
      if (!Number.isSafeInteger(attempt) || attempt < 1 ||
          (retryAfterUnsupported !== undefined && (retryAfterUnsupported !== true || retryAfterSeconds !== undefined)) ||
          (retryAfterSeconds !== undefined &&
            (!Number.isFinite(retryAfterSeconds) || retryAfterSeconds < 0))) {
        throw new Error("Collection retry diagnostic is invalid");
      }
    }
  }
  return manifest;
};

export function validateCollectionManifest(manifest: CollectionManifest, observedCount: number): void {
  if (manifest.observedCount !== observedCount) {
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
  if (manifest.reconciliation !== undefined && (manifest.reconciliation !== "explicit-deletions" || manifest.scope !== "complete")) {
    throw new Error("Explicit deletions require complete scope");
  }
  if (manifest.coverage !== undefined) {
    const coverage = manifest.coverage;
    if (!manifest.complete || manifest.scope !== "complete" || coverage.method !== "matching-traversals" || coverage.passes !== 2 ||
      !Number.isSafeInteger(coverage.partitions) || coverage.partitions < 2 || coverage.partitions > 100_000_000 ||
      !Number.isSafeInteger(coverage.records) || coverage.records < 0 || coverage.records > observedCount ||
      !/^[0-9a-f]{64}$/.test(coverage.digest)) throw new Error("Invalid collection coverage evidence");
  }
}
