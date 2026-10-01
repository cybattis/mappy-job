import { sql, type Kysely } from "kysely";
import { z } from "zod";
import type { DatabaseSchema } from "../../server/database.js";
import type { CollectionEvent, CollectionRequest } from "./adapter.js";
import { assessCollection } from "./assess-collection.js";
import { FixtureAdapter } from "./fixture-adapter.js";
import { writeCanonicalObservations } from "./canonical-ingestion.js";
import { prepareObservation, type PreparationPolicy, type PreparedObservation } from "./prepare-observation.js";

export type FixtureIngestionResult = {
  // Persisted UUID, distinct from request.runId (run_key); dry-run has no receipt.
  runId: string | null;
  status: "completed" | "incomplete" | "dry-run";
  complete: boolean;
  replayed: boolean;
  checkpoint: string | null;
  revision: number;
  // Source observation counts include duplicates; updated counts distinct changed rows.
  // Dry-run updated/withdrawn are proposed changes, not committed mutations.
  counts: { fetched: number; accepted: number; quarantined: number; updated: number; withdrawn: number };
};
export type FixtureIngestionOptions = {
  database: Kysely<DatabaseSchema>;
  adapter: FixtureAdapter;
  request: CollectionRequest;
  policy: PreparationPolicy;
  acceptedTermsVersion?: string;
  baseRevision: number;
  approvedBackfillWithdrawals?: boolean;
};
class FixtureIngestionError extends Error {}
const assertNotCancelled = (request: CollectionRequest): void => {
  if (request.signal?.aborted) throw new FixtureIngestionError("Fixture ingestion cancelled");
};
const instant = z.iso.datetime({ offset: true }).max(128).refine((value) => {
  const parsed = new Date(value);
  const utcYear = parsed.getUTCFullYear();
  // Gregorian validity belongs to Zod; offsets must not cross the supported AD year bounds.
  return Number(value.slice(0, 4)) > 0 && Number.isFinite(parsed.getTime()) && utcYear >= 1 && utcYear <= 9_999;
});
const checkpoint = z.string().max(2_048).refine((value) => !/[\u0000-\u001f\u007f]/.test(value)).nullable();
const manifestSchema = z.object({
  scope: z.enum(["complete", "incremental"]), complete: z.boolean(),
  expectedPartitions: z.array(z.string().min(1).max(128)).max(128),
  completedPartitions: z.array(z.string().min(1).max(128)).max(128),
  observedCount: z.number().int().min(0).max(1_000), sourceUpdatedAt: instant.nullable(),
  proposedCheckpoint: checkpoint,
}).strict();
const diagnosticSchema = z.object({ code: z.enum(["retry", "rate-limit", "retrieval-failed"]),
  attempt: z.number().int().min(1).max(1_000), retryAfterSeconds: z.number().finite().min(0).max(86_400).optional(),
}).strict();

// Fixture-only permission deliberately does not weaken the fail-closed live Source gate.
function assertFixturePermission(entry: DatabaseSchema["source_registry"] | undefined,
  policy: PreparationPolicy): void {
  if (!entry || entry.source_key !== "fixture" ||
    entry.permission_status !== "offline-fixture" ||
    [entry.display_name, entry.terms_version, entry.cadence, entry.retention_policy, entry.attribution].some((value) => value.trim().length === 0) ||
    !entry.allowed_operations.split(",").map((value) => value.trim()).includes("offline fixture collection")) {
    throw new FixtureIngestionError("Fixture ingestion denied: offline registration required");
  }
  const syntheticHostname = (value: string) => /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*example\.(?:org|com|net)$/.test(value) && value.length <= 253;
  const domains = entry.permitted_domains.split(",").map((value) => value.trim());
  if (domains.length === 0 || !domains.every(syntheticHostname)) throw new FixtureIngestionError("Fixture ingestion denied: synthetic domains required");
  for (const [hostnames, rules] of [[policy.permittedApplicationHostnames, policy.applicationUrlRules],
    [policy.permittedOriginalHostnames, policy.originalUrlRules]] as const) {
    if (hostnames.length === 0 || !rules?.length || !hostnames.every((hostname) =>
      syntheticHostname(hostname) && domains.includes(hostname)) ||
      !rules.every((rule) => hostnames.includes(rule.hostname) && rule.path instanceof RegExp &&
        rule.path.source.startsWith("^") && rule.path.source.endsWith("$") &&
        Object.values(rule.query ?? {}).every((pattern) => pattern instanceof RegExp &&
          pattern.source.startsWith("^") && pattern.source.endsWith("$"))) ||
      !hostnames.every((hostname) => rules.some((rule) => rule.hostname === hostname))) {
      throw new FixtureIngestionError("Fixture ingestion denied: explicit positive URL rules required");
    }
  }
}

export async function ingestFixture(options: FixtureIngestionOptions): Promise<FixtureIngestionResult> {
  const { database, adapter, request, policy, baseRevision } = options;
  if (!(adapter instanceof FixtureAdapter) || adapter.sourceKey !== "fixture") throw new FixtureIngestionError("FixtureAdapter required");
  if (!Number.isSafeInteger(baseRevision) || baseRevision < 0 ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/.test(request.runId) ||
    !["scheduled", "manual", "dry-run", "backfill"].includes(request.mode) || !checkpoint.safeParse(request.checkpoint).success) {
    throw new FixtureIngestionError("Invalid fixture ingestion request");
  }
  assertNotCancelled(request);
  const transaction = request.mode === "dry-run" ? database.transaction().setIsolationLevel("repeatable read") : database.transaction();
  return transaction.execute(async (tx): Promise<FixtureIngestionResult> => {
    const started = new Date();
    let registryQuery = tx.selectFrom("source_registry").selectAll().where("source_key", "=", "fixture");
    if (request.mode !== "dry-run") registryQuery = registryQuery.forUpdate().noWait();
    else await sql`set transaction read only`.execute(tx);
    const registry = await registryQuery.executeTakeFirst();
    assertFixturePermission(registry, policy);
    const state = await tx.selectFrom("source_sync_state").selectAll().where("source_key", "=", "fixture").executeTakeFirst();
    const currentCheckpoint = state?.checkpoint ?? null;
    const currentRevision = state?.revision ?? 0;
    const previousRun = await tx.selectFrom("ingestion_run").selectAll().where("source_key", "=", "fixture")
      .where("run_key", "=", request.runId).executeTakeFirst();
    if (previousRun) {
      if (previousRun.mode !== request.mode || previousRun.base_checkpoint !== request.checkpoint ||
        previousRun.base_revision !== baseRevision) throw new FixtureIngestionError("Conflicting fixture run reuse");
      if (previousRun.status !== "completed" && previousRun.status !== "incomplete") throw new FixtureIngestionError("Fixture run is not committed");
      const report = z.object({ fixtureReport: z.object({
        counts: z.object({ fetched: z.number().int().nonnegative(), accepted: z.number().int().nonnegative(),
          quarantined: z.number().int().nonnegative(), updated: z.number().int().nonnegative(), withdrawn: z.number().int().nonnegative() }),
        checkpoint, revision: z.number().int().nonnegative(),
      }) }).parse(previousRun.manifest).fixtureReport;
      return { runId: previousRun.id, status: previousRun.status, complete: previousRun.status === "completed", replayed: true, ...report };
    }
    if (currentCheckpoint !== request.checkpoint || currentRevision !== baseRevision) throw new FixtureIngestionError("Stale fixture checkpoint or revision");

    const observations: PreparedObservation[] = [];
    const events: CollectionEvent[] = [];
    let bytes = 0;
    for await (const event of adapter.collect(request)) {
      assertNotCancelled(request);
      if (events.length >= 2_048) throw new FixtureIngestionError("Fixture staging limit exceeded");
      if (event.kind === "observation") {
        if (observations.length >= 1_000) throw new FixtureIngestionError("Fixture staging limit exceeded");
        const prepared = prepareObservation(event.observation, policy);
        observations.push(prepared);
        // Core evidence validates prepared Source-neutral values; no unsafe payload reaches storage.
        events.push({ kind: "observation", observation: prepared.kind === "listing"
          ? { kind: "listing", sourceListingId: prepared.sourceListingId, values: prepared.originals }
          : prepared });
        bytes += Buffer.byteLength(JSON.stringify(prepared));
      } else if (event.kind === "manifest") {
        const parsed = manifestSchema.safeParse(event.manifest);
        if (!parsed.success) throw new FixtureIngestionError("Invalid fixture manifest");
        events.push({ kind: "manifest", manifest: parsed.data });
      } else if (event.kind === "diagnostic") {
        events.push({ kind: "diagnostic", diagnostic: diagnosticSchema.parse(event.diagnostic) });
      } else throw new FixtureIngestionError("Invalid fixture collection event");
      if (bytes > 16 * 1024 * 1024) throw new FixtureIngestionError("Fixture staging limit exceeded");
    }
    assertNotCancelled(request);
    const preparedIdentities = new Map<string, string>();
    for (const observation of observations) {
      if (observation.sourceListingId === null) continue;
      const fingerprint = observation.kind === "listing" ? observation.contentHash : JSON.stringify(observation);
      const previous = preparedIdentities.get(observation.sourceListingId);
      if (previous !== undefined && previous !== fingerprint) throw new FixtureIngestionError("Conflicting observations for one Source identity");
      preparedIdentities.set(observation.sourceListingId, fingerprint);
    }
    const assessment = assessCollection(events, { mode: request.mode, approvedBackfillWithdrawals: options.approvedBackfillWithdrawals });
    const terminal = events.at(-1);
    if (terminal?.kind !== "manifest") throw new FixtureIngestionError("Collection requires exactly one terminal manifest");
    const manifest = terminal.manifest;
    const counts = { fetched: observations.length, accepted: observations.filter((row) => row.kind === "listing").length,
      quarantined: observations.filter((row) => row.kind === "rejected").length, updated: 0, withdrawn: 0 };
    const nextCheckpoint = assessment.checkpointEligible ? manifest.proposedCheckpoint ?? currentCheckpoint : currentCheckpoint;
    const nextRevision = currentRevision + (assessment.checkpointEligible ? 1 : 0);
    if (request.mode === "dry-run") {
      const unique = new Map(observations.filter((row) => row.kind === "listing").map((row) => [row.sourceListingId, row]));
      for (const listing of unique.values()) {
        const existing = await tx.selectFrom("job_listing").select(["content_hash", "lifecycle", "suppression_reason"])
          .where("source_key", "=", "fixture").where("source_listing_id", "=", listing.sourceListingId).executeTakeFirst();
        const reason = listing.safety.status === "suppression-needed" ? listing.safety.code : "destination-unchecked";
        if (!existing || existing.content_hash !== listing.contentHash || existing.lifecycle !== "suppressed" || existing.suppression_reason !== reason) counts.updated += 1;
      }
      const potential = assessCollection(events, { mode: "manual" });
      if (potential.explicitDeletionEligible) {
        const deleted = potential.deletedSourceListingIds;
        const seenIds = potential.seenSourceListingIds;
        const count = await tx.selectFrom("job_listing").select((eb) => eb.fn.countAll<string>().as("count"))
          .where("source_key", "=", "fixture").where("lifecycle", "!=", "withdrawn").where((eb) => eb.or([
            deleted.length > 0 ? eb("source_listing_id", "in", deleted) : eb.val(false),
            potential.absenceWithdrawalEligible
              ? seenIds.length > 0 ? eb("source_listing_id", "not in", seenIds) : eb.val(true) : eb.val(false),
          ])).executeTakeFirstOrThrow();
        counts.withdrawn = Number(count.count);
      }
      assertNotCancelled(request);
      return { runId: null, status: "dry-run", complete: assessment.complete, replayed: false,
        checkpoint: currentCheckpoint, revision: currentRevision, counts };
    }
    const run = await tx.insertInto("ingestion_run").values({ source_key: "fixture", run_key: request.runId,
      mode: request.mode, status: assessment.complete ? "completed" : "incomplete", base_checkpoint: request.checkpoint,
      proposed_checkpoint: manifest.proposedCheckpoint, base_revision: baseRevision,
      manifest: JSON.stringify(manifest), diagnostics: JSON.stringify(events.filter((event) => event.kind === "diagnostic").map((event) => event.diagnostic)),
      fetched_count: counts.fetched, accepted_count: counts.accepted, quarantined_count: counts.quarantined,
      started_at: started, completed_at: new Date(),
    }).returning("id").executeTakeFirstOrThrow();
    Object.assign(counts, await writeCanonicalObservations(tx, { sourceKey: "fixture", observations,
      assessment, runId: run.id, started, assertActive: () => assertNotCancelled(request) }));
    if (assessment.checkpointEligible) {
      const lastCompleteAt = manifest.scope === "complete" ? started : state?.last_complete_at ?? null;
      const sourceViewUpdatedAt = manifest.scope === "complete" ? manifest.sourceUpdatedAt : state?.source_view_updated_at ?? null;
      await tx.insertInto("source_sync_state").values({ source_key: "fixture", checkpoint: nextCheckpoint, revision: nextRevision,
        last_complete_at: lastCompleteAt, source_view_updated_at: sourceViewUpdatedAt }).onConflict((conflict) => conflict.column("source_key")
        .doUpdateSet({ checkpoint: nextCheckpoint, revision: nextRevision, last_complete_at: lastCompleteAt, source_view_updated_at: sourceViewUpdatedAt })).execute();
    }
    await tx.updateTable("ingestion_run").set({ withdrawn_count: counts.withdrawn, manifest: JSON.stringify({ ...manifest, fixtureReport: {
      counts, checkpoint: nextCheckpoint, revision: nextRevision,
    } }), completed_at: new Date() }).where("id", "=", run.id).execute();
    assertNotCancelled(request);
    return { runId: run.id, status: assessment.complete ? "completed" : "incomplete", complete: assessment.complete,
      replayed: false, checkpoint: nextCheckpoint, revision: nextRevision, counts };
  }).catch((error: unknown) => {
    if (error instanceof FixtureIngestionError) throw error;
    assertNotCancelled(request);
    const databaseError = z.object({ code: z.string() }).safeParse(error);
    if (databaseError.success && databaseError.data.code === "55P03") throw new FixtureIngestionError("Fixture Source busy");
    // Driver details, Adapter error messages and parser failures can contain unapproved content.
    throw new FixtureIngestionError("Fixture ingestion failed");
  });
}
