import type { Kysely } from "kysely";
import { FranceTravailAdapter } from "../../modules/source-ingestion/france-travail-adapter.js";
import { createFranceTravailTransport, franceTravailCredentialsFromEnv } from "../../modules/source-ingestion/france-travail-transport.js";
import { evaluateSourcePermission, type SourceRegistryEntry } from "../../modules/source-ingestion/permission.js";
import { createDatabase, type DatabaseSchema } from "../database.js";

export type FranceTravailCollectionSummary = {
  source: "france-travail";
  mode: "manual";
  status: "incomplete";
  complete: false;
  observed: number;
  listings: number;
  rejected: number;
  retrievalFailures: number;
  boundedPartitionCovered: boolean;
  canonicalMutation: false;
};
export type FranceTravailCollectionDependencies = {
  readRegistry: () => Promise<SourceRegistryEntry | undefined>;
  env?: NodeJS.ProcessEnv;
  fetch?: typeof globalThis.fetch;
  signal?: AbortSignal;
};

export async function collectFranceTravail(dependencies: FranceTravailCollectionDependencies): Promise<FranceTravailCollectionSummary> {
  const authorize = async (): Promise<void> => {
    const entry = await dependencies.readRegistry();
    if (!entry || entry.source_key !== "france-travail" || evaluateSourcePermission(entry) !== "permitted") {
      throw new Error("FRANCE_TRAVAIL_COLLECTION_DENIED");
    }
  };
  try {
    const adapter = new FranceTravailAdapter(createFranceTravailTransport({
      authorize, credentials: () => franceTravailCredentialsFromEnv(dependencies.env), fetch: dependencies.fetch,
    }));
    const summary: FranceTravailCollectionSummary = {
      source: "france-travail", mode: "manual", status: "incomplete", complete: false,
      observed: 0, listings: 0, rejected: 0, retrievalFailures: 0,
      boundedPartitionCovered: false, canonicalMutation: false,
    };
    // Discard all listing values/IDs immediately. No staging, checkpoints or canonical writes.
    for await (const event of adapter.collect({ runId: "manual-france-travail", mode: "manual", checkpoint: null,
      signal: dependencies.signal })) {
      if (event.kind === "observation") {
        summary.observed++;
        if (event.observation.kind === "listing") summary.listings++;
        if (event.observation.kind === "rejected") summary.rejected++;
      } else if (event.kind === "diagnostic" && event.diagnostic.code === "retrieval-failed") {
        summary.retrievalFailures++;
      } else if (event.kind === "manifest") {
        summary.boundedPartitionCovered = event.manifest.completedPartitions.length === 1;
      }
    }
    // Adapter diagnostics are not successful CLI collection, even after some observations.
    if (summary.retrievalFailures > 0) throw new Error("FRANCE_TRAVAIL_COLLECTION_FAILED");
    return summary;
  } catch {
    throw new Error("FRANCE_TRAVAIL_COLLECTION_FAILED");
  }
}

export const readFranceTravailRegistry = (database: Kysely<DatabaseSchema>): Promise<SourceRegistryEntry | undefined> =>
  database.selectFrom("source_registry").selectAll().where("source_key", "=", "france-travail").executeTakeFirst();

export async function runCollectFranceTravailCommand(args: readonly string[],
  dependencies: FranceTravailCollectionDependencies): Promise<string> {
  if (args.length !== 1 || args[0] !== "--manual") throw new Error("FRANCE_TRAVAIL_MANUAL_FLAG_REQUIRED");
  return `FRANCE_TRAVAIL_COLLECTION: ${JSON.stringify(await collectFranceTravail(dependencies))}`;
}

if (process.argv[1]?.endsWith("/collect-france-travail.js") || process.argv[1]?.endsWith("/collect-france-travail.ts")) {
  const main = async (): Promise<string> => {
    if (process.argv.length !== 3 || process.argv[2] !== "--manual") throw new Error("FRANCE_TRAVAIL_MANUAL_FLAG_REQUIRED");
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL_REQUIRED");
    const database = createDatabase(process.env.DATABASE_URL);
    try {
      return await runCollectFranceTravailCommand(process.argv.slice(2), {
        readRegistry: () => readFranceTravailRegistry(database),
      });
    } finally {
      await database.destroy();
    }
  };
  main().then((summary) => console.log(summary))
    .catch(() => { console.error("FRANCE_TRAVAIL_COLLECTION_FAILED"); process.exitCode = 1; });
}
