import type { Kysely } from "kysely";
import type { DatabaseSchema } from "../../server/database.js";
import { FranceTravailAdapter, type FranceTravailExhaustiveOptions } from "./france-travail-adapter.js";
import { createFranceTravailTransport } from "./france-travail-transport.js";
import { readFranceTravailCredentials } from "./france-travail-credentials.js";
import { evaluateSourcePermission } from "./permission.js";
import { ingestSource, SourceIngestionError, type SourceIngestionProgress, type SourceIngestionResult } from "./ingest-source.js";
import { franceTravailPolicy } from "./france-travail-policy.js";
import type { DestinationDependencies } from "./check-destination.js";
import { createStoredDestinationDependencies } from "./destination-cooldown.js";
import { withFranceTravailLock } from "./france-travail-lock.js";
import type { CollectionRequest, Diagnostic } from "./adapter.js";
import { z } from "zod";
import { destinationCheckConcurrency } from "./check-destination.js";

export { franceTravailPolicy } from "./france-travail-policy.js";

export type FranceTravailSynchronizationOptions = {
  database: Kysely<DatabaseSchema>;
  runId: string;
  env?: NodeJS.ProcessEnv;
  fetch?: typeof globalThis.fetch;
  signal?: AbortSignal;
  destinationDependencies?: DestinationDependencies;
  mode?: CollectionRequest["mode"];
  scope?: "complete" | "incremental";
  creationWindow?: FranceTravailExhaustiveOptions["creationWindow"];
  transportRetryLimit?: 0 | 2;
  onDiagnostic?: (diagnostic: Diagnostic) => void;
  onProgress?: (progress: SourceIngestionProgress) => Promise<void>;
};

// Manual and replay use the same atomic module boundary. No Source mechanics escape the Adapter.
export async function synchronizeFranceTravail(options: FranceTravailSynchronizationOptions): Promise<SourceIngestionResult> {
  try {
  return await withFranceTravailLock(options.database, async (database) => {
  const { runId, signal } = options;
  const concurrency = destinationCheckConcurrency((options.env ?? process.env).FRANCE_TRAVAIL_LINK_CHECK_CONCURRENCY);
  const scope = options.creationWindow ? "incremental" : options.scope ?? "complete";
  const authorize = async (): Promise<void> => {
    signal?.throwIfAborted();
    const entry = await database.selectFrom("source_registry").selectAll()
      .where("source_key", "=", "france-travail").executeTakeFirst();
    if (!entry || evaluateSourcePermission(entry) !== "permitted" ||
      !entry.permitted_domains.split(",").map((domain) => domain.trim()).includes("api.francetravail.io")) {
      throw new Error("FRANCE_TRAVAIL_SYNCHRONIZATION_DENIED");
    }
  };
  await authorize();
  // Fail before collection if a configured secret source is invalid; no value enters diagnostics.
  const credentials = readFranceTravailCredentials(options.env);
  if (!credentials.clientId || !credentials.clientSecret) throw new Error("FRANCE_TRAVAIL_CREDENTIALS_REQUIRED");
  let progress: SourceIngestionProgress = { phase: "collecting",
    counts: { fetched: 0, accepted: 0, quarantined: 0, updated: 0, withdrawn: 0 } };
  const emitProgress = async (next = progress) => {
    progress = { phase: next.phase, counts: { ...next.counts } };
    await options.onProgress?.({ phase: progress.phase, counts: { ...progress.counts } });
  };
  const transport = createFranceTravailTransport({ authorize, credentials: () => readFranceTravailCredentials(options.env),
    fetch: options.fetch, retryLimit: options.transportRetryLimit, onDiagnostic: options.onDiagnostic,
    onActivity: () => emitProgress() });
  const adapter = new FranceTravailAdapter(transport, {
    scope,
    creationWindow: options.creationWindow,
    previousIds: async function* () {
      let cursor: string | undefined;
      while (true) {
        signal?.throwIfAborted();
        let query = database.selectFrom("job_listing").select("source_listing_id")
          .where("source_key", "=", "france-travail").where("lifecycle", "!=", "withdrawn");
        if (cursor !== undefined) query = query.where("source_listing_id", ">", cursor);
        const rows = await query.orderBy("source_listing_id", "asc").limit(1_000).execute();
        for (const row of rows) yield row.source_listing_id;
        if (rows.length < 1_000) return;
        cursor = rows.at(-1)!.source_listing_id;
      }
    },
  });
  const previous = await database.selectFrom("ingestion_run").select(["base_checkpoint", "base_revision", "manifest"])
    .where("source_key", "=", "france-travail").where("run_key", "=", runId).executeTakeFirst();
  if (previous) {
    const saved = z.object({ collection: z.object({ scope: z.enum(["complete", "incremental"]) }).optional(),
      collectionSummary: z.object({ scope: z.enum(["complete", "incremental"]) }).optional() }).safeParse(previous.manifest);
    const priorScope = saved.success ? saved.data.collection?.scope ?? saved.data.collectionSummary?.scope : undefined;
    if (priorScope !== undefined && priorScope !== scope)
      throw new SourceIngestionError("Conflicting source run reuse");
  }
  const state = previous ? undefined : await database.selectFrom("source_sync_state").selectAll()
    .where("source_key", "=", "france-travail").executeTakeFirst();
  const pinned = options.destinationDependencies ? undefined : createStoredDestinationDependencies(database,"france-travail",{ signal, concurrency });
  try { return await ingestSource({ database, adapter, policy: franceTravailPolicy, allowPartialObservations: true,
    onProgress: emitProgress,
    destinationDependencies: options.destinationDependencies ?? pinned, destinationCheckConcurrency: concurrency,
    baseRevision: previous?.base_revision ?? state?.revision ?? 0,
    request: { runId, mode: options.mode ?? "manual", checkpoint: previous ? previous.base_checkpoint : state?.checkpoint ?? null, signal } });
  } finally { pinned?.close(); }
  });
  } catch (error: unknown) {
    if (options.signal?.aborted) throw new SourceIngestionError("Source ingestion cancelled");
    if (error instanceof SourceIngestionError) throw error;
    if (error instanceof Error && ["FRANCE_TRAVAIL_SYNCHRONIZATION_DENIED", "FRANCE_TRAVAIL_CREDENTIALS_REQUIRED",
      "FRANCE_TRAVAIL_CREDENTIALS_INVALID"].includes(error.message)) throw error;
    throw new Error("FRANCE_TRAVAIL_SYNCHRONIZATION_FAILED");
  }
}
