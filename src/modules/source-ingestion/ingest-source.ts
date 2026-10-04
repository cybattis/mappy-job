import { createHash } from "node:crypto";
import type { Kysely } from "kysely";
import { z } from "zod";
import type { DatabaseSchema } from "../../server/database.js";
import type { CollectionEvent, CollectionRequest, SourceAdapter } from "./adapter.js";
import { assessCollection } from "./assess-collection.js";
import { writeCanonicalObservations } from "./canonical-ingestion.js";
import { evaluateSourcePermission, type SourceRegistryEntry } from "./permission.js";
import { prepareObservation, type PreparationPolicy, type PreparedObservation } from "./prepare-observation.js";
import { isSafeSourceListingIdentity } from "./source-listing-identity.js";

// Small-source atomic slice, not the 250k-row evidence-only staging/export path.
const MAX_OBSERVATIONS = 5_000;
const MAX_PREPARED_BYTES = 32 * 1024 * 1024;
const MAX_DIAGNOSTICS = 1_024;
const instant = z.iso.datetime({ offset: true }).max(128).refine((value) => {
  const year = new Date(value).getUTCFullYear();
  return Number(value.slice(0, 4)) > 0 && year >= 1 && year <= 9_999;
});
// Current adapters propose UTC timestamps or null. No opaque URLs/query-bearing tokens.
const checkpoint = z.union([z.iso.datetime({ offset: false }), z.iso.datetime({ offset: false, precision: -1 })])
  .refine((value) => value.length <= 64 && instant.safeParse(value.length === 17 ? `${value.slice(0, -1)}:00Z` : value).success)
  .nullable();
// Compare validated UTC timestamps without losing accepted sub-millisecond precision.
const checkpointOrder = (value: string): string => {
  const [seconds, fraction = ""] = value.slice(0, -1).split(".");
  return `${seconds.length === 16 ? `${seconds}:00` : seconds}.${fraction.padEnd(64, "0")}`;
};
const partition = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/);
const manifestSchema = z.object({
  scope: z.enum(["complete", "incremental"]), complete: z.boolean(),
  expectedPartitions: z.array(partition).max(128), completedPartitions: z.array(partition).max(128),
  observedCount: z.number().int().min(0).max(MAX_OBSERVATIONS),
  sourceUpdatedAt: instant.nullable(), proposedCheckpoint: checkpoint,
}).strict();
const diagnosticSchema = z.object({
  code: z.enum(["retry", "rate-limit", "retrieval-failed"]), attempt: z.number().int().min(1).max(1_000),
  retryAfterSeconds: z.number().finite().min(0).max(86_400).optional(),
}).strict();
const reportSchema = z.object({
  counts: z.object({ fetched: z.number().int().nonnegative(), accepted: z.number().int().nonnegative(),
    quarantined: z.number().int().nonnegative(), updated: z.number().int().nonnegative(), withdrawn: z.number().int().nonnegative() }).strict(),
  checkpoint, revision: z.number().int().nonnegative(),
}).strict();
export type SourceIngestionResult = z.infer<typeof reportSchema> & {
  runId: string | null; status: "completed" | "incomplete" | "dry-run"; complete: boolean; replayed: boolean;
};
export type SourceIngestionOptions = {
  database: Kysely<DatabaseSchema>; adapter: SourceAdapter; request: CollectionRequest;
  policy: PreparationPolicy; baseRevision: number;
};
class SourceIngestionError extends Error {}
const assertActive = (request: CollectionRequest): void => {
  if (request.signal?.aborted) throw new SourceIngestionError("Source ingestion cancelled");
};
const assertPermission = (registry: SourceRegistryEntry | undefined): SourceRegistryEntry => {
  if (!registry) throw new SourceIngestionError("Source ingestion denied: invalid-registry");
  const permission = evaluateSourcePermission(registry);
  if (permission !== "permitted") throw new SourceIngestionError(`Source ingestion denied: ${permission}`);
  return registry;
};
// Informational terms never authorize or invalidate a run. Capture no adapter/credential metadata.
const approvedFingerprint = (entry: SourceRegistryEntry): string => createHash("sha256").update(JSON.stringify([
  entry.source_key, entry.permission_status, entry.display_name, entry.allowed_operations,
  entry.permitted_domains, entry.cadence, entry.retention_policy, entry.attribution,
])).digest("hex");
function capturePolicy(policy: PreparationPolicy, registry: SourceRegistryEntry): PreparationPolicy {
  const domains = registry.permitted_domains.split(",").map((value) => value.trim());
  const copy = (hosts: readonly string[], rules: PreparationPolicy["applicationUrlRules"]) => {
    if (hosts.length > 128 || (rules?.length ?? 0) > 128 || !hosts.every((host) => domains.includes(host)) ||
      rules?.some((rule) => !hosts.includes(rule.hostname) || !(rule.path instanceof RegExp) ||
        !rule.path.source.startsWith("^") || !rule.path.source.endsWith("$") ||
        Object.values(rule.query ?? {}).some((pattern) => !(pattern instanceof RegExp) ||
          !pattern.source.startsWith("^") || !pattern.source.endsWith("$")))) {
      throw new SourceIngestionError("Source ingestion denied: invalid URL policy");
    }
    // Missing rules remain fail-closed in preparation; only configured public shapes are approved.
    return { hosts: [...hosts], rules: rules?.map((rule) => ({ hostname: rule.hostname,
      path: new RegExp(rule.path.source, rule.path.flags), query: rule.query ? Object.fromEntries(
        Object.entries(rule.query).map(([key, value]) => [key, new RegExp(value.source, value.flags)])) : undefined })) };
  };
  const applications = copy(policy.permittedApplicationHostnames, policy.applicationUrlRules);
  const originals = copy(policy.permittedOriginalHostnames, policy.originalUrlRules);
  return { permittedApplicationHostnames: applications.hosts, applicationUrlRules: applications.rules,
    permittedOriginalHostnames: originals.hosts, originalUrlRules: originals.rules };
}

export async function ingestSource(options: SourceIngestionOptions): Promise<SourceIngestionResult> {
  const { database, adapter, baseRevision } = options;
  const request = { ...options.request };
  try {
    const sourceKey = adapter.sourceKey;
    if (!/^[a-z][a-z0-9-]{0,63}$/.test(sourceKey) ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/.test(request.runId) ||
      !["scheduled", "manual", "dry-run", "backfill"].includes(request.mode) ||
      !checkpoint.safeParse(request.checkpoint).success || !Number.isSafeInteger(baseRevision) || baseRevision < 0) {
      throw new SourceIngestionError("Invalid source ingestion request");
    }
    assertActive(request);
    const started = new Date();
    const registry = assertPermission(await database.selectFrom("source_registry").selectAll()
      .where("source_key", "=", sourceKey).executeTakeFirst());
    const fingerprint = approvedFingerprint(registry);
    const policy = capturePolicy(options.policy, registry);
    const previous = await database.selectFrom("ingestion_run").selectAll()
      .where("source_key", "=", sourceKey).where("run_key", "=", request.runId).executeTakeFirst();
    if (previous) {
      if (previous.mode !== request.mode || previous.base_checkpoint !== request.checkpoint || previous.base_revision !== baseRevision) {
        throw new SourceIngestionError("Conflicting source run reuse");
      }
      if (previous.status !== "completed" && previous.status !== "incomplete") throw new SourceIngestionError("Source run is not committed");
      const report = z.object({ sourceReport: reportSchema }).parse(previous.manifest).sourceReport;
      assertActive(request);
      return { ...report, runId: previous.id, status: previous.status, complete: previous.status === "completed", replayed: true };
    }
    const state = await database.selectFrom("source_sync_state").selectAll().where("source_key", "=", sourceKey).executeTakeFirst();
    const currentCheckpoint = state?.checkpoint ?? null;
    const currentRevision = state?.revision ?? 0;
    if (currentCheckpoint !== request.checkpoint || currentRevision !== baseRevision) throw new SourceIngestionError("Stale source checkpoint or revision");
    assertActive(request);

    // No open transaction, registry lock or persisted payload during upstream retrieval.
    const observations: PreparedObservation[] = [];
    const collected: CollectionEvent[] = [];
    const identities = new Set<string>();
    const diagnosticCounts = new Map<string, number>();
    let bytes = 0;
    let diagnostics = 0;
    let terminal = false;
    for await (const event of adapter.collect({ ...request })) {
      assertActive(request);
      if (!event || typeof event !== "object" || terminal) throw new SourceIngestionError("Invalid source collection events");
      if (event.kind === "observation") {
        if (observations.length >= MAX_OBSERVATIONS) throw new SourceIngestionError("Source ingestion observation limit exceeded");
        // Never persist URL-like or query-bearing IDs, including on rejected records.
        const rawId = event.observation?.sourceListingId;
        if (rawId !== null && rawId !== undefined && !isSafeSourceListingIdentity(sourceKey, rawId)) throw new SourceIngestionError("Invalid source observation identity");
        const prepared = prepareObservation(event.observation, policy);
        if (prepared.sourceListingId !== null) {
          if (identities.has(prepared.sourceListingId)) throw new SourceIngestionError("Duplicate source observation identity");
          identities.add(prepared.sourceListingId);
        }
        bytes += Buffer.byteLength(JSON.stringify(prepared));
        if (bytes > MAX_PREPARED_BYTES) throw new SourceIngestionError("Source ingestion prepared byte limit exceeded");
        observations.push(prepared);
        collected.push({ kind: "observation", observation: prepared.kind === "listing"
          ? { kind: "listing", sourceListingId: prepared.sourceListingId, values: prepared.originals } : prepared });
      } else if (event.kind === "diagnostic") {
        if (++diagnostics > MAX_DIAGNOSTICS) throw new SourceIngestionError("Source ingestion diagnostic limit exceeded");
        const parsed = diagnosticSchema.safeParse(event.diagnostic);
        if (!parsed.success) throw new SourceIngestionError("Invalid source diagnostic");
        diagnosticCounts.set(parsed.data.code, (diagnosticCounts.get(parsed.data.code) ?? 0) + 1);
        collected.push({ kind: "diagnostic", diagnostic: parsed.data });
      } else if (event.kind === "manifest") {
        const parsed = manifestSchema.safeParse(event.manifest);
        if (!parsed.success) throw new SourceIngestionError("Invalid source manifest");
        collected.push({ kind: "manifest", manifest: parsed.data });
        terminal = true;
      } else throw new SourceIngestionError("Invalid source collection event");
    }
    assertActive(request);
    const assessment = assessCollection(collected, { mode: request.mode });
    const last = collected.at(-1);
    if (last?.kind !== "manifest") throw new SourceIngestionError("Invalid source manifest");
    const manifest = last.manifest;
    const counts = { fetched: observations.length, accepted: observations.filter((row) => row.kind === "listing").length,
      quarantined: observations.filter((row) => row.kind === "rejected").length, updated: 0, withdrawn: 0 };
    const complete = assessment.complete && counts.quarantined === 0 && !diagnosticCounts.has("retrieval-failed");
    if (complete && currentCheckpoint !== null && manifest.proposedCheckpoint !== null &&
      checkpointOrder(manifest.proposedCheckpoint) < checkpointOrder(currentCheckpoint)) {
      throw new SourceIngestionError("Backward source checkpoint");
    }

    return await database.transaction().execute(async (tx): Promise<SourceIngestionResult> => {
      const currentRegistry = assertPermission(await tx.selectFrom("source_registry").selectAll()
        .where("source_key", "=", sourceKey).forUpdate().noWait().executeTakeFirst());
      if (approvedFingerprint(currentRegistry) !== fingerprint) throw new SourceIngestionError("Source approval metadata changed");
      const currentState = await tx.selectFrom("source_sync_state").selectAll().where("source_key", "=", sourceKey)
        .forUpdate().noWait().executeTakeFirst();
      if ((currentState?.checkpoint ?? null) !== request.checkpoint || (currentState?.revision ?? 0) !== baseRevision) {
        throw new SourceIngestionError("Stale source checkpoint or revision");
      }
      const concurrent = await tx.selectFrom("ingestion_run").select("id").where("source_key", "=", sourceKey)
        .where("run_key", "=", request.runId).executeTakeFirst();
      if (concurrent) throw new SourceIngestionError("Source run committed concurrently");
      assertActive(request);
      if (request.mode === "dry-run") {
        if (complete) {
          for (const row of observations) {
            if (row.kind !== "listing") continue;
            const existing = await tx.selectFrom("job_listing").select(["content_hash", "lifecycle", "suppression_reason"])
              .where("source_key", "=", sourceKey).where("source_listing_id", "=", row.sourceListingId).executeTakeFirst();
            const reason = row.safety.status === "suppression-needed" ? row.safety.code : "destination-unchecked";
            if (!existing || existing.content_hash !== row.contentHash || existing.lifecycle !== "suppressed" || existing.suppression_reason !== reason) counts.updated++;
          }
          const proposed = assessCollection(collected, { mode: "manual" });
          const deleted = proposed.deletedSourceListingIds;
          const seen = proposed.seenSourceListingIds;
          const count = await tx.selectFrom("job_listing").select((eb) => eb.fn.countAll<string>().as("count"))
            .where("source_key", "=", sourceKey).where("lifecycle", "!=", "withdrawn").where((eb) => eb.or([
              deleted.length ? eb("source_listing_id", "in", deleted) : eb.val(false),
              proposed.absenceWithdrawalEligible ? seen.length ? eb("source_listing_id", "not in", seen) : eb.val(true) : eb.val(false),
            ])).executeTakeFirstOrThrow();
          counts.withdrawn = Number(count.count);
        }
        assertActive(request);
        return { runId: null, status: "dry-run", complete, replayed: false, checkpoint: currentCheckpoint, revision: currentRevision, counts };
      }
      const nextCheckpoint = complete ? manifest.proposedCheckpoint ?? currentCheckpoint : currentCheckpoint;
      const nextRevision = currentRevision + (complete ? 1 : 0);
      if (!Number.isSafeInteger(nextRevision) || nextRevision > 2_147_483_647) throw new SourceIngestionError("Source revision limit exceeded");
      const receipt = () => JSON.stringify({ code: complete ? "complete" : counts.quarantined > 0 ? "rejected-evidence" : "incomplete-evidence",
        sourceReport: { counts, checkpoint: nextCheckpoint, revision: nextRevision } });
      const run = await tx.insertInto("ingestion_run").values({ source_key: sourceKey, run_key: request.runId,
        mode: request.mode, status: complete ? "completed" : "incomplete", base_checkpoint: request.checkpoint,
        proposed_checkpoint: complete ? manifest.proposedCheckpoint : null, base_revision: baseRevision,
        manifest: receipt(), diagnostics: JSON.stringify([...diagnosticCounts].map(([code, count]) => ({ code, count }))),
        fetched_count: counts.fetched, accepted_count: counts.accepted, quarantined_count: counts.quarantined,
        started_at: started, completed_at: new Date() }).returning("id").executeTakeFirstOrThrow();
      if (complete) {
        Object.assign(counts, await writeCanonicalObservations(tx, { sourceKey, observations, assessment,
          runId: run.id, started, assertActive: () => assertActive(request) }));
        const advanced = await tx.insertInto("source_sync_state").values({ source_key: sourceKey, checkpoint: nextCheckpoint, revision: nextRevision,
          last_complete_at: manifest.scope === "complete" ? started : currentState?.last_complete_at ?? null,
          source_view_updated_at: manifest.scope === "complete" ? manifest.sourceUpdatedAt : currentState?.source_view_updated_at ?? null,
        }).onConflict((conflict) => conflict.column("source_key").doUpdateSet({ checkpoint: nextCheckpoint, revision: nextRevision,
          last_complete_at: manifest.scope === "complete" ? started : currentState?.last_complete_at ?? null,
          source_view_updated_at: manifest.scope === "complete" ? manifest.sourceUpdatedAt : currentState?.source_view_updated_at ?? null,
        }).where("source_sync_state.revision", "=", baseRevision)
          .where("source_sync_state.checkpoint", request.checkpoint === null ? "is" : "=", request.checkpoint))
          .returning("source_key").executeTakeFirst();
        if (!advanced) throw new SourceIngestionError("Stale source checkpoint or revision");
      }
      await tx.updateTable("ingestion_run").set({ withdrawn_count: counts.withdrawn, manifest: receipt(), completed_at: new Date() })
        .where("id", "=", run.id).execute();
      assertActive(request);
      return { runId: run.id, status: complete ? "completed" : "incomplete", complete, replayed: false,
        checkpoint: nextCheckpoint, revision: nextRevision, counts };
    });
  } catch (error: unknown) {
    assertActive(request);
    if (error instanceof SourceIngestionError) throw error;
    const databaseError = z.object({ code: z.string() }).safeParse(error);
    if (databaseError.success && databaseError.data.code === "55P03") throw new SourceIngestionError("Source busy");
    // No provider/parser/driver message or cancellation reason crosses this boundary.
    throw new SourceIngestionError("Source ingestion failed");
  }
}
