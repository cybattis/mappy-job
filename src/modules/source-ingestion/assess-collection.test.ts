import { expect, it } from "vitest";
import type { CollectionEvent, CollectionManifest, Observation } from "./adapter.js";
import { assessCollection } from "./assess-collection.js";

const listing: Observation = {
  kind: "listing", sourceListingId: "one", values: {
    title: "Fixture listing", description: null, employerName: null,
    publishedAt: null, updatedAt: null, expiresAt: null, originalUrl: null,
    applicationUrls: [], contractCode: null, occupationCodes: [], workLocationMode: "unspecified",
    location: { label: null, communeCode: null, postalCode: null,
      latitude: null, longitude: null, precision: "unknown" }, upstreamPublisher: null,
  },
};
const events = (observations: Observation[], overrides: Partial<CollectionManifest> = {}): CollectionEvent[] => [
  ...observations.map((observation): CollectionEvent => ({ kind: "observation", observation })),
  { kind: "manifest", manifest: {
    scope: "complete", complete: true, expectedPartitions: ["all"], completedPartitions: ["all"],
    observedCount: observations.length, sourceUpdatedAt: null, proposedCheckpoint: "next", ...overrides,
  } },
];

it("allows complete snapshot reconciliation while keeping known rejected identities seen", () => {
  const result = assessCollection(events([listing,
    { kind: "rejected", sourceListingId: "two", code: "invalid-record" },
    { kind: "deleted", sourceListingId: "three" },
  ]), { mode: "manual" });
  expect(result).toEqual({
    complete: true, checkpointEligible: true, explicitDeletionEligible: true,
    absenceWithdrawalEligible: true, seenSourceListingIds: ["one", "three", "two"],
    deletedSourceListingIds: ["three"], unidentifiedRejections: 0, duplicateObservations: 0,
  });
});

it("downgrades unidentified rejection without discarding other observed identities", () => {
  const result = assessCollection(events([listing,
    { kind: "rejected", sourceListingId: null, code: "invalid-record" },
  ]), { mode: "scheduled" });
  expect(result.complete).toBe(false);
  expect(result.checkpointEligible).toBe(false);
  expect(result.explicitDeletionEligible).toBe(false);
  expect(result.absenceWithdrawalEligible).toBe(false);
  expect(result.seenSourceListingIds).toEqual(["one"]);
  expect(result.unidentifiedRejections).toBe(1);
});

it("blocks all destructive reconciliation on incomplete coverage", () => {
  const result = assessCollection(events([{ kind: "deleted", sourceListingId: "old" }], {
    complete: false, completedPartitions: [],
  }), { mode: "manual" });
  expect(result.checkpointEligible).toBe(false);
  expect(result.explicitDeletionEligible).toBe(false);
  expect(result.absenceWithdrawalEligible).toBe(false);
  expect(result.deletedSourceListingIds).toEqual(["old"]);
});

it("never treats complete incremental collection as evidence of absence", () => {
  const result = assessCollection(events([listing], { scope: "incremental" }), { mode: "scheduled" });
  expect(result.complete).toBe(true);
  expect(result.checkpointEligible).toBe(true);
  expect(result.explicitDeletionEligible).toBe(true);
  expect(result.absenceWithdrawalEligible).toBe(false);
});

it("makes dry-run eligibility entirely non-mutating", () => {
  const input = events([listing]);
  const before = JSON.stringify(input);
  const result = assessCollection(input, { mode: "dry-run" });
  expect(result.complete).toBe(true);
  expect(result.checkpointEligible).toBe(false);
  expect(result.explicitDeletionEligible).toBe(false);
  expect(result.absenceWithdrawalEligible).toBe(false);
  expect(JSON.stringify(input)).toBe(before);
});

it("requires explicit approval for backfill withdrawals", () => {
  const input = events([{ kind: "deleted", sourceListingId: "old" }]);
  expect(assessCollection(input, { mode: "backfill" }).explicitDeletionEligible).toBe(false);
  expect(assessCollection(input, { mode: "backfill" }).absenceWithdrawalEligible).toBe(false);
  const approved = assessCollection(input, { mode: "backfill", approvedBackfillWithdrawals: true });
  expect(approved.explicitDeletionEligible).toBe(true);
  expect(approved.absenceWithdrawalEligible).toBe(true);
});

it("deduplicates identical evidence without changing manifest observation accounting", () => {
  if (listing.kind !== "listing") throw new Error("Expected listing");
  const { title, ...otherValues } = listing.values;
  const reordered: Observation = { kind: "listing", sourceListingId: "one",
    values: { ...otherValues, title } };
  const result = assessCollection(events([listing, reordered]), { mode: "manual" });
  expect(result.complete).toBe(true);
  expect(result.seenSourceListingIds).toEqual(["one"]);
  expect(result.duplicateObservations).toBe(1);
});

it("fails conflicting duplicate identity instead of choosing arbitrary Source evidence", () => {
  expect(() => assessCollection(events([listing, { kind: "deleted", sourceListingId: "one" }]),
    { mode: "manual" })).toThrow("Conflicting observations for one Source identity");
});

it("keeps structural completeness validation strict despite unidentified rejection", () => {
  const unknown: Observation = { kind: "rejected", sourceListingId: null, code: "invalid-record" };
  expect(() => assessCollection(events([unknown], { completedPartitions: [] }), { mode: "manual" }))
    .toThrow("Complete collection requires all expected partitions");
  expect(() => assessCollection(events([unknown], { observedCount: 2 }), { mode: "manual" }))
    .toThrow("Collection observation count mismatch");
});

it("rejects missing or nonterminal manifest before any write eligibility", () => {
  expect(() => assessCollection([], { mode: "manual" })).toThrow("terminal manifest");
  const input = events([listing]);
  input.push({ kind: "diagnostic", diagnostic: { code: "retry", attempt: 1 } });
  expect(() => assessCollection(input, { mode: "manual" })).toThrow("terminal manifest");
});
