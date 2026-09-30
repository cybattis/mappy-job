import type { Kysely } from "kysely";
import { z } from "zod";
import type { DatabaseSchema } from "../../server/database.js";
import type { CollectionManifest, CollectionRequest, SourceAdapter } from "./adapter.js";
import { evaluateSourcePermission } from "./permission.js";
import { prepareObservation, type PreparationPolicy } from "./prepare-observation.js";

const MAX_OBSERVATIONS = 250_000;
const MAX_BYTES = 256 * 1024 * 1024;
const MAX_ROW_BYTES = 512 * 1024;
const BATCH_ROWS = 200;
const BATCH_BYTES = 1024 * 1024;
// Supported adapters use null or UTC lastUpdate timestamps, never opaque page tokens.
const checkpoint = z.iso.datetime({ offset: false }).max(64).nullable();
const partition = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/);
const manifestSchema = z.object({
  scope: z.enum(["complete", "incremental"]), complete: z.boolean(),
  expectedPartitions: z.array(partition).max(128),
  completedPartitions: z.array(partition).max(128),
  observedCount: z.number().int().min(0).max(MAX_OBSERVATIONS),
  sourceUpdatedAt: z.iso.datetime({ offset: true }).max(128).nullable(),
  proposedCheckpoint: checkpoint,
}).strict();
const diagnosticSchema = z.object({
  code: z.enum(["retry", "rate-limit", "retrieval-failed"]),
  attempt: z.number().int().min(1).max(1_000),
  retryAfterSeconds: z.number().finite().min(0).max(86_400).optional(),
}).strict();

export type StageSourceRunOptions = {
  database: Kysely<DatabaseSchema>;
  adapter: SourceAdapter;
  request: CollectionRequest;
  policy: PreparationPolicy;
  acceptedTermsVersion: string;
  baseRevision: number;
};
export type StagedSourceRun = {
  runId: string;
  sourceKey: string;
  observationCount: number;
  observationBytes: number;
  // Evidence only, not a complete job payload. Finalization needs fresh collection plus
  // run-scoped identity/hash verification and renewed permission, terms and sync-state checks.
  status: "staged";
};

const assertActive = (request: CollectionRequest): void => {
  if (request.signal?.aborted) throw new Error("Source staging aborted");
};

export async function stageSourceRun(options: StageSourceRunOptions): Promise<StagedSourceRun> {
  const { database, adapter, request, policy, baseRevision } = options;
  const sourceKey = adapter.sourceKey;
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(sourceKey) ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/.test(request.runId) ||
    !["scheduled", "manual", "dry-run", "backfill"].includes(request.mode) ||
    !checkpoint.safeParse(request.checkpoint).success ||
    !Number.isSafeInteger(baseRevision) || baseRevision < 0 ||
    typeof options.acceptedTermsVersion !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/.test(options.acceptedTermsVersion)) {
    throw new Error("Invalid source staging request");
  }
  assertActive(request);
  const runId = await database.transaction().execute(async (tx) => {
    const registry = await tx.selectFrom("source_registry").selectAll()
      .where("source_key", "=", sourceKey).forUpdate().executeTakeFirst();
    if (!registry || registry.source_key !== sourceKey) throw new Error("Source ingestion denied: invalid-registry");
    const permission = evaluateSourcePermission(registry, options.acceptedTermsVersion);
    if (permission !== "permitted") throw new Error(`Source ingestion denied: ${permission}`);
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/.test(registry.terms_version)) {
      throw new Error("Source ingestion denied: invalid terms identifier");
    }
    const previous = await tx.selectFrom("ingestion_run").select("id")
      .where("source_key", "=", sourceKey).where("run_key", "=", request.runId).executeTakeFirst();
    if (previous) throw new Error("Source staging run replay conflict");
    const state = await tx.selectFrom("source_sync_state").selectAll()
      .where("source_key", "=", sourceKey).forUpdate().executeTakeFirst();
    if ((state?.revision ?? 0) !== baseRevision || (state?.checkpoint ?? null) !== request.checkpoint) {
      throw new Error("Stale source checkpoint or revision");
    }
    assertActive(request);
    const run = await tx.insertInto("ingestion_run").values({
      source_key: sourceKey, run_key: request.runId, mode: request.mode, status: "staged",
      base_checkpoint: request.checkpoint, base_revision: baseRevision, proposed_checkpoint: null,
      manifest: null, started_at: new Date(), completed_at: null,
    }).returning("id").executeTakeFirstOrThrow();
    await tx.insertInto("source_staging_run").values({
      run_id: run.id, source_key: sourceKey, permission_status: registry.permission_status,
      terms_version: registry.terms_version, accepted_terms_version: options.acceptedTermsVersion,
      observation_count: 0, observation_bytes: 0,
    }).execute();
    return run.id;
  });
  try {
    let count = 0;
    let bytes = 0;
    let eventCount = 0;
    let diagnosticCount = 0;
    let unidentifiedRejections = 0;
    let rejected = 0;
    let duplicateIdentities = 0;
    const identities = new Map<string, string>();
    let manifest: CollectionManifest | null = null;
    let batch: { run_id: string; ordinal: number; prepared: string }[] = [];
    let batchBytes = 0;
    const flush = async () => {
      if (batch.length) {
        const rows = batch;
        await database.transaction().execute(async (tx) => {
          await tx.insertInto("source_staging_observation").values(rows).execute();
        });
        batch = [];
        batchBytes = 0;
      }
    };
    for await (const event of adapter.collect(request)) {
      assertActive(request);
      if (++eventCount > MAX_OBSERVATIONS + 1_025 || !event || typeof event !== "object" || manifest) {
        throw new Error("Invalid or excessive source collection events");
      }
      if (event.kind === "observation") {
        if (count >= MAX_OBSERVATIONS) throw new Error("Source staging observation limit exceeded");
        const prepared = prepareObservation(event.observation, policy);
        if (event.observation?.kind !== "rejected" && prepared.sourceListingId === null) {
          throw new Error("Invalid source observation identity");
        }
        // IDs are persisted even for rejected observations; URL-like IDs can carry secrets.
        if (prepared.sourceListingId !== null && (/[?@#\\\s]/.test(prepared.sourceListingId) ||
          /(?:https?:\/\/|\/\/)/i.test(prepared.sourceListingId))) {
          throw new Error("Unsafe source observation identity");
        }
        if (prepared.kind === "rejected" && prepared.sourceListingId === null) unidentifiedRejections++;
        if (prepared.kind === "rejected") rejected++;
        // Retain only identity, hash and safety evidence from validated preparation. Originals,
        // free text and destinations may contain contact details or approved query secrets.
        const staged = prepared.kind === "listing" ? {
          kind: prepared.kind, sourceListingId: prepared.sourceListingId,
          contentHash: prepared.contentHash, safety: prepared.safety,
        } : prepared;
        const encoded = JSON.stringify(staged);
        if (prepared.sourceListingId !== null) {
          const previous = identities.get(prepared.sourceListingId);
          if (previous !== undefined && previous !== encoded) {
            throw new Error("Conflicting observations for one Source identity");
          }
          if (previous !== undefined) duplicateIdentities++;
          identities.set(prepared.sourceListingId, encoded);
        }
        const size = Buffer.byteLength(encoded);
        if (size > MAX_ROW_BYTES || bytes + size > MAX_BYTES) throw new Error("Source staging byte limit exceeded");
        batch.push({ run_id: runId, ordinal: count, prepared: encoded });
        count++;
        bytes += size;
        batchBytes += size;
        if (batch.length >= BATCH_ROWS || batchBytes >= BATCH_BYTES) await flush();
      } else if (event.kind === "diagnostic") {
        if (++diagnosticCount > 1_024 || !diagnosticSchema.safeParse(event.diagnostic).success) {
          throw new Error("Invalid or excessive source diagnostics");
        }
      } else if (event.kind === "manifest") {
        const parsed = manifestSchema.safeParse(event.manifest);
        if (!parsed.success) throw new Error("Invalid source manifest");
        manifest = parsed.data;
      } else throw new Error("Invalid source collection event");
    }
    assertActive(request);
    if (!manifest || manifest.observedCount !== count) throw new Error("Source collection requires matching terminal manifest");
    const expected = new Set(manifest.expectedPartitions);
    const completed = new Set(manifest.completedPartitions);
    if (expected.size !== manifest.expectedPartitions.length || completed.size !== manifest.completedPartitions.length ||
      [...completed].some((partition) => !expected.has(partition)) ||
      (manifest.complete && (manifest.scope !== "complete" || expected.size === 0 || completed.size !== expected.size ||
        unidentifiedRejections > 0 || rejected > 0 || duplicateIdentities > 0))) {
      throw new Error("Invalid source manifest partitions");
    }
    await flush();
    await database.transaction().execute(async (tx) => {
      const registry = await tx.selectFrom("source_registry").selectAll()
        .where("source_key", "=", sourceKey).forUpdate().executeTakeFirst();
      if (!registry || registry.source_key !== sourceKey) throw new Error("Source ingestion denied: invalid-registry");
      const permission = evaluateSourcePermission(registry, options.acceptedTermsVersion);
      if (permission !== "permitted") throw new Error(`Source ingestion denied: ${permission}`);
      const state = await tx.selectFrom("source_sync_state").selectAll()
        .where("source_key", "=", sourceKey).forUpdate().executeTakeFirst();
      if ((state?.revision ?? 0) !== baseRevision || (state?.checkpoint ?? null) !== request.checkpoint) {
        throw new Error("Stale source checkpoint or revision");
      }
      const run = await tx.selectFrom("ingestion_run").selectAll()
        .where("id", "=", runId).where("source_key", "=", sourceKey).forUpdate().executeTakeFirst();
      if (!run || run.status !== "staged" || run.run_key !== request.runId ||
        run.mode !== request.mode || run.base_revision !== baseRevision ||
        run.base_checkpoint !== request.checkpoint || run.manifest !== null) {
        throw new Error("Source staging run identity changed");
      }
      const staged = await tx.selectFrom("source_staging_run").selectAll()
        .where("run_id", "=", runId).forUpdate().executeTakeFirst();
      if (!staged || staged.source_key !== sourceKey || staged.permission_status !== "approved" ||
        staged.terms_version !== registry.terms_version ||
        staged.accepted_terms_version !== options.acceptedTermsVersion ||
        staged.observation_count !== 0 || Number(staged.observation_bytes) !== 0) {
        throw new Error("Source staging run identity changed");
      }
      assertActive(request);
      // Manifest is evidence only; checkpoint and completion remain unchanged.
      await tx.updateTable("source_staging_run").set({ observation_count: count, observation_bytes: bytes })
        .where("run_id", "=", runId).execute();
      await tx.updateTable("ingestion_run").set({ manifest: JSON.stringify(manifest), fetched_count: count })
        .where("id", "=", runId).execute();
    });
    return { runId, sourceKey: sourceKey, observationCount: count,
      observationBytes: bytes, status: "staged" as const };
  } catch (error) {
    try {
      await abortStagedSourceRun(database, sourceKey, runId);
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], "Source staging cleanup failed");
    }
    throw error;
  }
}

export async function abortStagedSourceRun(database: Kysely<DatabaseSchema>, sourceKey: string,
  runId: string): Promise<boolean> {
  return database.transaction().execute(async (tx) => {
    const run = await tx.selectFrom("ingestion_run").select(["id", "status"])
      .where("source_key", "=", sourceKey).where("id", "=", runId).forUpdate().executeTakeFirst();
    if (!run || run.status !== "staged") return false;
    const deleted = await tx.deleteFrom("source_staging_run").where("run_id", "=", run.id).executeTakeFirst();
    if (deleted.numDeletedRows !== 1n) return false;
    await tx.deleteFrom("ingestion_run").where("id", "=", run.id).execute();
    return true;
  });
}
