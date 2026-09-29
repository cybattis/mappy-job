import type {
  CollectionEvent,
  CollectionManifest,
  CollectionRequest,
  Diagnostic,
  Observation,
  SourceAdapter,
} from "./adapter.js";

export type FixtureBatch = {
  previousCheckpoint: string | null;
  observations: readonly Observation[];
  diagnostics?: readonly Diagnostic[];
  manifest: Omit<CollectionManifest, "observedCount">;
};

export class FixtureAdapter implements SourceAdapter {
  readonly sourceKey = "fixture";
  private readonly batches: readonly FixtureBatch[];

  constructor(batches: readonly FixtureBatch[]) {
    const checkpoints = new Set(batches.map((batch) => batch.previousCheckpoint));
    if (checkpoints.size !== batches.length) {
      throw new Error("Fixture checkpoints must be unique");
    }
    this.batches = structuredClone(batches);
  }

  async *collect(request: CollectionRequest): AsyncIterable<CollectionEvent> {
    request.signal?.throwIfAborted();
    const batch = this.batches.find((entry) => entry.previousCheckpoint === request.checkpoint);
    if (!batch) throw new Error("Unknown fixture checkpoint");

    for (const diagnostic of batch.diagnostics ?? []) {
      request.signal?.throwIfAborted();
      yield { kind: "diagnostic", diagnostic: structuredClone(diagnostic) };
    }
    for (const observation of batch.observations) {
      request.signal?.throwIfAborted();
      yield { kind: "observation", observation: structuredClone(observation) };
    }
    request.signal?.throwIfAborted();
    yield {
      kind: "manifest",
      manifest: {
        ...structuredClone(batch.manifest),
        observedCount: batch.observations.length,
      },
    };
  }
}
