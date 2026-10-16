import { createHash } from "node:crypto";
import { sql, type Kysely } from "kysely";
import { z } from "zod";
import type { DatabaseSchema } from "../../server/database.js";
import type { AdapterFailureDetails, CollectionManifest, CollectionRequest, SourceAdapter } from "./adapter.js";
import { assessCollectionEvidence } from "./assess-collection.js";
import { listingPublication, writeCanonicalObservations } from "./canonical-ingestion.js";
import { evaluateSourcePermission, type SourceRegistryEntry } from "./permission.js";
import { prepareObservation, type PreparationPolicy, type PreparedObservation } from "./prepare-observation.js";
import { adapterFailureSchema, readAdapterFailure, validateCollectionManifest } from "./adapter-contract.js";
import { PreparedSpool, PREPARED_RECORD_LIMIT } from "./prepared-spool.js";
import { checkDestination, type DestinationDependencies } from "./check-destination.js";
import { isSafeSourceListingIdentity } from "./source-listing-identity.js";
import { pruneFailedRuns } from "./failed-runs.js";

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
  reconciliation: z.literal("explicit-deletions").optional(),
  coverage: z.object({ method: z.literal("matching-traversals"), passes: z.literal(2),
    partitions: z.number().int().min(2).max(100_000_000), records: z.number().int().min(0).max(PREPARED_RECORD_LIMIT),
    digest: z.string().regex(/^[0-9a-f]{64}$/), }).strict().optional(),
  expectedPartitions: z.array(partition).max(128), completedPartitions: z.array(partition).max(128),
  observedCount: z.number().int().min(0).max(PREPARED_RECORD_LIMIT),
  sourceUpdatedAt: instant.nullable(), proposedCheckpoint: checkpoint,
}).strict();
const diagnosticSchema = z.object({
  code: z.enum(["retry", "rate-limit", "retrieval-failed"]), attempt: z.number().int().min(1).max(1_000),
  retryAfterSeconds: z.number().finite().min(0).max(86_400).optional(),
  retryAfterUnsupported: z.literal(true).optional(),
}).strict().refine(value => value.retryAfterUnsupported !== true || value.retryAfterSeconds === undefined);
const reportSchema = z.object({
  counts: z.object({ fetched: z.number().int().nonnegative(), accepted: z.number().int().nonnegative(),
    quarantined: z.number().int().nonnegative(), updated: z.number().int().nonnegative(), withdrawn: z.number().int().nonnegative() }).strict(),
  checkpoint, revision: z.number().int().nonnegative(),
}).strict();
export type SourceIngestionResult = z.infer<typeof reportSchema> & {
  runId: string | null; status: "completed" | "incomplete" | "dry-run"; complete: boolean; replayed: boolean;
};
export type SourceIngestionProgress = {
  phase: "collecting" | "committing";
  counts: SourceIngestionResult["counts"];
};
export type SourceIngestionOptions = {
  database: Kysely<DatabaseSchema>; adapter: SourceAdapter; request: CollectionRequest;
  policy: PreparationPolicy; baseRevision: number; destinationDependencies?: DestinationDependencies;
  allowPartialObservations?: boolean;
  onProgress?: (progress: SourceIngestionProgress) => Promise<void>;
};
export class SourceIngestionError extends Error {
  readonly failure?: AdapterFailureDetails;
  constructor(message: string, failure?: AdapterFailureDetails) {
    super(message);
    const parsed = adapterFailureSchema.safeParse(failure);
    if (parsed.success) this.failure = parsed.data;
  }
}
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
  let spool: PreparedSpool | undefined;
  let failureContext: { sourceKey: string; fingerprint: string; started: Date } | undefined;
  const failureCounts = { fetched: 0, accepted: 0, quarantined: 0 };
  const failureDiagnostics = new Map<string, number>();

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
    if (request.mode !== "dry-run") await pruneFailedRuns(database);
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
    if (request.mode !== "dry-run") failureContext = { sourceKey, fingerprint, started };
    spool = await PreparedSpool.create();
    const observations = spool;
    let manifest: CollectionManifest | undefined;
    const deleted: string[] = [];
    let fetched = 0, accepted = 0, quarantined = 0, unidentifiedRejections = 0;
    const identities = new Set<string>();
    const diagnosticCounts = new Map<string, number>();
    let diagnostics = 0;
    let terminal = false;
    const progress = async (phase: SourceIngestionProgress["phase"]) => options.onProgress?.({ phase,
      counts: { fetched, accepted, quarantined, updated: 0, withdrawn: 0 } });
    await progress("collecting");
    for await (const event of adapter.collect({ ...request })) {
      assertActive(request);
      if (!event || typeof event !== "object" || terminal) throw new SourceIngestionError("Invalid source collection events");
      if (event.kind === "observation") {
        // Never persist URL-like or query-bearing IDs, including on rejected records.
        const rawId = event.observation?.sourceListingId;
        if (rawId !== null && rawId !== undefined && !isSafeSourceListingIdentity(sourceKey, rawId)) throw new SourceIngestionError("Invalid source observation identity");
        const prepared = prepareObservation(event.observation, policy);
        if (prepared.sourceListingId !== null) {
          if (identities.has(prepared.sourceListingId)) throw new SourceIngestionError("Duplicate source observation identity");
          identities.add(prepared.sourceListingId);
        }
        if (prepared.kind === "listing" && options.destinationDependencies && prepared.safety.status === "pending-active-checks") {
          const checks = [];
          for (const destination of prepared.destinations.applications) {
            assertActive(request);
            const rule = policy.applicationUrlRules?.find((candidate) => candidate.hostname === destination.hostname);
            if (!rule) throw new SourceIngestionError("Source ingestion denied: invalid URL policy");
            const result = await checkDestination(destination.url, rule, options.destinationDependencies);
            // Observation-only imports can retain an unchecked destination as
            // pending/suppressed. One job host failure must not replay the batch.
            if (result.status === "retry" && !options.allowPartialObservations) throw new SourceIngestionError("Source destination check failed");
            checks.push({ url: destination.url, result, checkedAt: new Date().toISOString() });
          }
          prepared.destinationChecks = checks;
        }
        await observations.append(prepared);
        fetched++; failureCounts.fetched++;
        if (prepared.kind === "listing") { accepted++; failureCounts.accepted++; }
        if (prepared.kind === "rejected") { quarantined++; failureCounts.quarantined++; if (prepared.sourceListingId === null) unidentifiedRejections++; }
        if (prepared.kind === "deleted") deleted.push(prepared.sourceListingId);
        await progress("collecting");
      } else if (event.kind === "diagnostic") {
        if (++diagnostics > MAX_DIAGNOSTICS) throw new SourceIngestionError("Source ingestion diagnostic limit exceeded");
        const parsed = diagnosticSchema.safeParse(event.diagnostic);
        if (!parsed.success) throw new SourceIngestionError("Invalid source diagnostic");
        diagnosticCounts.set(parsed.data.code, (diagnosticCounts.get(parsed.data.code) ?? 0) + 1);
        failureDiagnostics.set(parsed.data.code, (failureDiagnostics.get(parsed.data.code) ?? 0) + 1);
      } else if (event.kind === "manifest") {
        const parsed = manifestSchema.safeParse(event.manifest);
        if (!parsed.success) throw new SourceIngestionError("Invalid source manifest");
        manifest = parsed.data;
        terminal = true;
      } else throw new SourceIngestionError("Invalid source collection event");
    }
    assertActive(request);
    if (!manifest) throw new SourceIngestionError("Invalid source manifest");
    try { validateCollectionManifest(manifest, fetched); }
    catch { throw new SourceIngestionError("Invalid source manifest"); }
    const evidence = { seenSourceListingIds: [...identities], deletedSourceListingIds: deleted,
      unidentifiedRejections, duplicateObservations: 0 };
    const assessment = assessCollectionEvidence(manifest, evidence, { mode: request.mode });
    const counts = { fetched, accepted, quarantined, updated: 0, withdrawn: 0 };
    const complete = assessment.complete && counts.quarantined === 0 && !diagnosticCounts.has("retrieval-failed");
    // Partial evidence may refresh observed listings, never reconciliation or freshness.
    const writable = complete || (options.allowPartialObservations === true && !manifest.complete &&
      !diagnosticCounts.has("retrieval-failed"));
    const writeAssessment = complete ? assessment : { ...assessment, complete: false,
      checkpointEligible: false, explicitDeletionEligible: false, absenceWithdrawalEligible: false };
    const completeReconciliation = complete && manifest.scope === "complete";
    if (complete && currentCheckpoint !== null && manifest.proposedCheckpoint !== null &&
      checkpointOrder(manifest.proposedCheckpoint) < checkpointOrder(currentCheckpoint)) {
      throw new SourceIngestionError("Backward source checkpoint");
    }

    await progress("committing");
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
        if (writable) {
          for await (const row of observations.rows()) {
            if (row.kind !== "listing") continue;
            const existing = await tx.selectFrom("job_listing").select(["content_hash", "lifecycle", "suppression_reason"])
              .where("source_key", "=", sourceKey).where("source_listing_id", "=", row.sourceListingId).executeTakeFirst();
            const publication = listingPublication(row);
            if (!existing || existing.content_hash !== row.contentHash || existing.lifecycle !== publication.lifecycle ||
              existing.suppression_reason !== publication.suppressionReason) counts.updated++;
          }
          const proposed = complete ? assessCollectionEvidence(manifest, evidence, { mode: "manual" }) : writeAssessment;
          const deleted = proposed.explicitDeletionEligible ? proposed.deletedSourceListingIds : [];
          const seen = proposed.seenSourceListingIds;
          const count = await tx.selectFrom("job_listing").select((eb) => eb.fn.countAll<string>().as("count"))
            .where("source_key", "=", sourceKey).where("lifecycle", "!=", "withdrawn").where((eb) => eb.or([
              deleted.length ? sql<boolean>`source_listing_id = ANY(${deleted}::text[])` : eb.val(false),
              proposed.absenceWithdrawalEligible ? seen.length ? sql<boolean>`NOT (source_listing_id = ANY(${seen}::text[]))` : eb.val(true) : eb.val(false),
            ])).executeTakeFirstOrThrow();
          counts.withdrawn = Number(count.count);
        }
        assertActive(request);
        return { runId: null, status: "dry-run", complete, replayed: false, checkpoint: currentCheckpoint, revision: currentRevision, counts };
      }
      const nextCheckpoint = complete ? manifest.proposedCheckpoint ?? currentCheckpoint : currentCheckpoint;
      const nextRevision = currentRevision + (writable ? 1 : 0);
      if (!Number.isSafeInteger(nextRevision) || nextRevision > 2_147_483_647) throw new SourceIngestionError("Source revision limit exceeded");
      const receipt = () => JSON.stringify({ code: complete ? "complete" : counts.quarantined > 0 ? "rejected-evidence" : "incomplete-evidence",
        ...(complete ? { collection: manifest } : {}), approval: { status: "approved", fingerprint },
        collectionSummary: { scope: manifest.scope, complete,
          expectedPartitions: manifest.expectedPartitions.length, completedPartitions: manifest.completedPartitions.length },
        sourceReport: { counts, checkpoint: nextCheckpoint, revision: nextRevision } });
      const run = await tx.insertInto("ingestion_run").values({ source_key: sourceKey, run_key: request.runId,
        mode: request.mode, status: complete ? "completed" : "incomplete", base_checkpoint: request.checkpoint,
        proposed_checkpoint: complete ? manifest.proposedCheckpoint : null, base_revision: baseRevision,
        manifest: receipt(), diagnostics: JSON.stringify([...diagnosticCounts].map(([code, count]) => ({ code, count }))),
        fetched_count: counts.fetched, accepted_count: counts.accepted, quarantined_count: counts.quarantined,
        started_at: started, completed_at: new Date() }).returning("id").executeTakeFirstOrThrow();
      if (writable) {
        Object.assign(counts, await writeCanonicalObservations(tx, { sourceKey, observations: observations.rows(), assessment: writeAssessment,
          runId: run.id, started, completeReconciliation, assertActive: () => assertActive(request) }));
        const advanced = await tx.insertInto("source_sync_state").values({ source_key: sourceKey, checkpoint: nextCheckpoint, revision: nextRevision,
          last_complete_at: completeReconciliation ? started : currentState?.last_complete_at ?? null,
          source_view_updated_at: completeReconciliation ? manifest.sourceUpdatedAt : currentState?.source_view_updated_at ?? null,
        }).onConflict((conflict) => conflict.column("source_key").doUpdateSet({ checkpoint: nextCheckpoint, revision: nextRevision,
          last_complete_at: completeReconciliation ? started : currentState?.last_complete_at ?? null,
          source_view_updated_at: completeReconciliation ? manifest.sourceUpdatedAt : currentState?.source_view_updated_at ?? null,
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
    const databaseError = z.object({ code: z.string() }).safeParse(error);
    const cancelled = request.signal?.aborted === true;
    const busy = databaseError.success && databaseError.data.code === "55P03";
    const limit = error instanceof Error && /^Source ingestion (observation|prepared byte) limit exceeded$/.test(error.message);
    const failure = readAdapterFailure(error);
    const runtimeFailure = !(error instanceof SourceIngestionError) || error.message === "Source destination check failed";
    if (failureContext && !busy && (cancelled || limit || runtimeFailure)) {
      // Separate transaction runs only after canonical rollback. Never overwrite a winning receipt.
      const context = failureContext;
      const code = cancelled ? "cancelled" : limit ? "prepared-limit" : "ingestion-failed";
      try {
        await database.transaction().execute(async (tx) => {
          const current = await tx.selectFrom("source_registry").selectAll()
            .where("source_key", "=", context.sourceKey).forUpdate().noWait().executeTakeFirst();
          if (!current || evaluateSourcePermission(current) !== "permitted" || approvedFingerprint(current) !== context.fingerprint) return;
          await tx.insertInto("ingestion_run").values({ source_key: context.sourceKey, run_key: request.runId,
            mode: request.mode, status: "failed", base_checkpoint: request.checkpoint, proposed_checkpoint: null,
            base_revision: baseRevision, manifest: JSON.stringify({ code, ...(failure ? { failure } : {}) }),
            diagnostics: JSON.stringify([{ code, count: 1 }, ...[...failureDiagnostics].map(([code, count]) => ({ code, count }))]), fetched_count: failureCounts.fetched,
            accepted_count: failureCounts.accepted, quarantined_count: failureCounts.quarantined,
            started_at: context.started, completed_at: new Date(),
          }).onConflict((conflict) => conflict.columns(["source_key", "run_key"]).doNothing()).execute();
        });
      } catch { console.warn("Source ingestion failure receipt unavailable"); }
    }
    if (cancelled) throw new SourceIngestionError("Source ingestion cancelled");
    if (error instanceof SourceIngestionError) throw error;
    if (busy) throw new SourceIngestionError("Source busy");
    // No provider/parser/driver message or cancellation reason crosses this boundary.
    if (limit) throw new SourceIngestionError((error as Error).message);
    throw new SourceIngestionError("Source ingestion failed", failure);
  } finally {
    try { await spool?.dispose(); }
    catch { console.warn("Source ingestion prepared cleanup failed"); }
  }
}
