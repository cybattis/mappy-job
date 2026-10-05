import type { Kysely } from "kysely";
import type { DatabaseSchema } from "../../server/database.js";
import { FranceTravailAdapter } from "./france-travail-adapter.js";
import { createFranceTravailTransport } from "./france-travail-transport.js";
import { readFranceTravailCredentials } from "./france-travail-credentials.js";
import { evaluateSourcePermission } from "./permission.js";
import { ingestSource, SourceIngestionError, type SourceIngestionResult } from "./ingest-source.js";
import { franceTravailPolicy } from "./france-travail-policy.js";
import type { DestinationDependencies } from "./check-destination.js";
import { createPinnedDestinationDependencies } from "./pinned-destination-transport.js";

export { franceTravailPolicy } from "./france-travail-policy.js";

export type FranceTravailSynchronizationOptions = {
  database: Kysely<DatabaseSchema>;
  runId: string;
  env?: NodeJS.ProcessEnv;
  fetch?: typeof globalThis.fetch;
  signal?: AbortSignal;
  destinationDependencies?: DestinationDependencies;
};

// Manual and replay use the same atomic module boundary. No Source mechanics escape the Adapter.
export async function synchronizeFranceTravail(options: FranceTravailSynchronizationOptions): Promise<SourceIngestionResult> {
  try {
  const { database, runId, signal } = options;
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
  const transport = createFranceTravailTransport({ authorize, credentials: () => readFranceTravailCredentials(options.env),
    fetch: options.fetch });
  const adapter = new FranceTravailAdapter(transport, {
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
  const previous = await database.selectFrom("ingestion_run").select(["base_checkpoint", "base_revision"])
    .where("source_key", "=", "france-travail").where("run_key", "=", runId).executeTakeFirst();
  const state = previous ? undefined : await database.selectFrom("source_sync_state").selectAll()
    .where("source_key", "=", "france-travail").executeTakeFirst();
  return await ingestSource({ database, adapter, policy: franceTravailPolicy,
    destinationDependencies: options.destinationDependencies ?? createPinnedDestinationDependencies({ signal }),
    baseRevision: previous?.base_revision ?? state?.revision ?? 0,
    request: { runId, mode: "manual", checkpoint: previous ? previous.base_checkpoint : state?.checkpoint ?? null, signal } });
  } catch (error: unknown) {
    if (options.signal?.aborted) throw new SourceIngestionError("Source ingestion cancelled");
    if (error instanceof SourceIngestionError) throw error;
    if (error instanceof Error && ["FRANCE_TRAVAIL_SYNCHRONIZATION_DENIED", "FRANCE_TRAVAIL_CREDENTIALS_REQUIRED",
      "FRANCE_TRAVAIL_CREDENTIALS_INVALID"].includes(error.message)) throw error;
    throw new Error("FRANCE_TRAVAIL_SYNCHRONIZATION_FAILED");
  }
}
