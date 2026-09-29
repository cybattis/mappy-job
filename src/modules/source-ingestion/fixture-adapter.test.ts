import { describe, expect, it } from "vitest";
import type { CollectionEvent, CollectionManifest, CollectionRequest, ListingValues, Observation } from "./adapter.js";
import { validateCollection } from "./adapter-contract.js";
import { FixtureAdapter, type FixtureBatch } from "./fixture-adapter.js";

const values: ListingValues = {
  title: "Developer",
  description: "Approved description",
  employerName: "Example",
  publishedAt: "2026-01-01T00:00:00Z",
  updatedAt: null,
  expiresAt: null,
  originalUrl: "https://example.org/listings/1",
  applicationUrls: ["https://example.org/apply/1"],
  contractCode: "CDI",
  occupationCodes: ["M1805"],
  workLocationMode: "unspecified",
  location: {
    label: null, communeCode: null, postalCode: null,
    latitude: null, longitude: null, precision: "unknown",
  },
  upstreamPublisher: null,
};
const listing: Observation = { kind: "listing", sourceListingId: "1", values };
const manifest: Omit<CollectionManifest, "observedCount"> = {
  scope: "complete", complete: true, expectedPartitions: ["nationwide"],
  completedPartitions: ["nationwide"], sourceUpdatedAt: null, proposedCheckpoint: "v1",
};
const request: CollectionRequest = { runId: "run-1", mode: "manual", checkpoint: null };
const collect = async (adapter: FixtureAdapter, input = request): Promise<CollectionEvent[]> => {
  const events: CollectionEvent[] = [];
  for await (const event of adapter.collect(input)) events.push(event);
  return events;
};
const batch = (observations: readonly Observation[] = [listing]): FixtureBatch => ({
  previousCheckpoint: null, observations, manifest,
});

describe("Fixture Adapter contract", () => {
  it("replays deterministically without advancing its checkpoint", async () => {
    const adapter = new FixtureAdapter([batch()]);
    const first = await collect(adapter);
    expect(await collect(adapter)).toEqual(first);
    expect(validateCollection(first)).toEqual({ ...manifest, observedCount: 1 });
  });

  it("selects the next batch only from the caller's committed checkpoint", async () => {
    const adapter = new FixtureAdapter([batch(), {
      previousCheckpoint: "v1", observations: [],
      manifest: { ...manifest, scope: "incremental", proposedCheckpoint: "v2" },
    }]);
    const events = await collect(adapter, { ...request, checkpoint: "v1" });
    expect(validateCollection(events).proposedCheckpoint).toBe("v2");
    expect(validateCollection(await collect(adapter)).proposedCheckpoint).toBe("v1");
    await expect(collect(adapter, { ...request, checkpoint: "unknown" }))
      .rejects.toThrow("Unknown fixture checkpoint");
  });

  it("preserves identified malformed records, deletions, and duplicate observations", async () => {
    const observations: Observation[] = [listing, listing,
      { kind: "rejected", sourceListingId: "2", code: "invalid-record" },
      { kind: "deleted", sourceListingId: "3" },
    ];
    const events = await collect(new FixtureAdapter([batch(observations)]));
    expect(events.filter((event) => event.kind === "observation")
      .map((event) => event.observation)).toEqual(observations);
    expect(validateCollection(events).complete).toBe(true);
  });

  it("reports partial coverage without claiming complete reconciliation", async () => {
    const events = await collect(new FixtureAdapter([{
      ...batch(), manifest: { ...manifest, complete: false, completedPartitions: [] },
    }]));
    expect(validateCollection(events).complete).toBe(false);
  });

  it("rejects complete evidence containing unidentified malformed records", async () => {
    const observations: Observation[] = [
      { kind: "rejected", sourceListingId: null, code: "invalid-record" },
    ];
    const adapter = new FixtureAdapter([{ ...batch(observations),
      manifest: { ...manifest, complete: false },
    }]);
    expect(validateCollection(await collect(adapter)).complete).toBe(false);
    const invalid = await collect(new FixtureAdapter([batch(observations)]));
    expect(() => validateCollection(invalid)).toThrow("Unidentified rejection");
  });

  it("exposes code-only retry and rate-limit hints", async () => {
    const diagnostics = [
      { code: "retry" as const, attempt: 1 },
      { code: "rate-limit" as const, attempt: 2, retryAfterSeconds: 60 },
    ];
    const events = await collect(new FixtureAdapter([{ ...batch(), diagnostics }]));
    expect(events.slice(0, 2)).toEqual(diagnostics.map((diagnostic) => ({ kind: "diagnostic", diagnostic })));
    expect(validateCollection(events).complete).toBe(true);
  });

  it("isolates fixture input and replay output mutations", async () => {
    const input = structuredClone(batch());
    const adapter = new FixtureAdapter([input]);
    input.manifest.completedPartitions = [];
    const first = await collect(adapter);
    const event = first[0];
    if (event?.kind !== "observation" || event.observation.kind !== "listing") {
      throw new Error("Expected listing");
    }
    event.observation.values.title = "Changed";
    expect(await collect(adapter)).not.toEqual(first);
    expect(validateCollection(await collect(adapter)).complete).toBe(true);
  });

  it("aborts before a terminal manifest and never invents completeness", async () => {
    const controller = new AbortController();
    const iterator = new FixtureAdapter([batch()]).collect({ ...request, signal: controller.signal })
      [Symbol.asyncIterator]();
    expect((await iterator.next()).done).toBe(false);
    controller.abort();
    await expect(iterator.next()).rejects.toThrow();
    await expect(collect(new FixtureAdapter([batch()]), { ...request, signal: controller.signal }))
      .rejects.toThrow();
  });

  it("rejects ambiguous fixture checkpoint configuration", () => {
    expect(() => new FixtureAdapter([batch(), batch()])).toThrow("Fixture checkpoints must be unique");
  });
});

describe("Stream evidence validation", () => {
  const terminal: CollectionEvent = { kind: "manifest", manifest: { ...manifest, observedCount: 0 } };
  it("requires exactly one terminal manifest", () => {
    expect(() => validateCollection([])).toThrow("terminal manifest");
    expect(() => validateCollection([terminal, terminal])).toThrow("terminal manifest");
    expect(() => validateCollection([terminal, { kind: "observation", observation: listing }]))
      .toThrow("terminal manifest");
  });
  it("requires matching counts and honest partition coverage", () => {
    expect(() => validateCollection([{ kind: "observation", observation: listing }, terminal]))
      .toThrow("count mismatch");
    for (const coverage of [
      { expectedPartitions: ["nationwide"], completedPartitions: [] },
      { expectedPartitions: [], completedPartitions: [] },
      { expectedPartitions: ["nationwide"], completedPartitions: ["other"] },
      { expectedPartitions: ["nationwide", "nationwide"], completedPartitions: ["nationwide"] },
    ]) {
      expect(() => validateCollection([{ kind: "manifest", manifest: {
        ...terminal.manifest, ...coverage,
      } }])).toThrow();
    }
  });
  it("rejects empty Source IDs and invalid retry hints", () => {
    expect(() => validateCollection([
      { kind: "observation", observation: { kind: "deleted", sourceListingId: " " } },
      { kind: "manifest", manifest: { ...terminal.manifest, observedCount: 1 } },
    ])).toThrow("identity");
    for (const diagnostic of [
      { code: "retry" as const, attempt: 0 },
      { code: "retry" as const, attempt: 1, retryAfterSeconds: -1 },
      { code: "retry" as const, attempt: 1, retryAfterSeconds: Infinity },
    ]) {
      expect(() => validateCollection([{ kind: "diagnostic", diagnostic }, terminal]))
        .toThrow("diagnostic");
    }
  });
});
