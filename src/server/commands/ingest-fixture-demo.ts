import type { Kysely } from "kysely";
import { FixtureAdapter, type FixtureBatch } from "../../modules/source-ingestion/fixture-adapter.js";
import { ingestFixture, type FixtureIngestionResult } from "../../modules/source-ingestion/ingest-fixture.js";
import type { ListingValues, Observation } from "../../modules/source-ingestion/adapter.js";
import type { PreparationPolicy } from "../../modules/source-ingestion/prepare-observation.js";
import { loadConfig } from "../config.js";
import { createDatabase, type DatabaseSchema } from "../database.js";

const policy: PreparationPolicy = {
  permittedApplicationHostnames: ["jobs.example.org"],
  permittedOriginalHostnames: ["jobs.example.org"],
  applicationUrlRules: [{ hostname: "jobs.example.org", path: /^\/apply\/[a-z0-9-]+$/ }],
  originalUrlRules: [{ hostname: "jobs.example.org", path: /^\/listing\/[a-z0-9-]+$/ }],
};

const listing = (id: string, title: string, location: ListingValues["location"]): Observation => ({
  kind: "listing", sourceListingId: id,
  values: {
    title, description: "Synthetic offline job for local catalog demonstration.",
    employerName: "Example Fixture Employer", publishedAt: "2026-01-01T12:00:00Z",
    updatedAt: null, expiresAt: null,
    originalUrl: `https://jobs.example.org/listing/${id}`,
    applicationUrls: [`https://jobs.example.org/apply/${id}`],
    contractCode: null, occupationCodes: [], workLocationMode: "on-site", location,
    upstreamPublisher: { name: "Synthetic fixture", listingId: id },
  },
});

const batch: FixtureBatch = {
  previousCheckpoint: null,
  observations: [
    listing("demo-paris", "Synthetic software engineer", {
      label: "Paris", communeCode: "75056", postalCode: "75001",
      latitude: 48.8566, longitude: 2.3522, precision: "commune",
    }),
    listing("demo-lyon", "Synthetic data analyst", {
      label: "Lyon", communeCode: "69123", postalCode: "69001",
      latitude: 45.764, longitude: 4.8357, precision: "commune",
    }),
    listing("demo-marseille", "Synthetic product designer", {
      label: "Marseille", communeCode: "13055", postalCode: "13001",
      latitude: 43.2965, longitude: 5.3698, precision: "commune",
    }),
  ],
  manifest: {
    scope: "complete", complete: true, expectedPartitions: ["fixture"], completedPartitions: ["fixture"],
    sourceUpdatedAt: "2026-01-02T00:00:00Z", proposedCheckpoint: "demo-v1",
  },
};

export async function ingestFixtureDemo(database: Kysely<DatabaseSchema>): Promise<FixtureIngestionResult> {
  // Clean migrated databases have no fixture row; never overwrite an existing permission decision.
  await database.insertInto("source_registry").values({
    source_key: "fixture", display_name: "Offline synthetic fixture", permission_status: "offline-fixture",
    terms_version: "fixture-only-v1", allowed_operations: "offline fixture collection",
    permitted_domains: "jobs.example.org", cadence: "explicit offline runs only",
    retention_policy: "synthetic fixture fields only", attribution: "Synthetic fixture",
  }).onConflict((conflict) => conflict.column("source_key").doNothing()).execute();
  const state = await database.selectFrom("source_sync_state").selectAll()
    .where("source_key", "=", "fixture").executeTakeFirst();
  const refresh = state && (!state.last_complete_at ||
    state.last_complete_at.getTime() <= Date.now() - 23 * 60 * 60 * 1_000);
  const previousCheckpoint = refresh ? state.checkpoint : null;
  const selectedBatch: FixtureBatch = refresh ? {
    ...batch, previousCheckpoint,
    manifest: { ...batch.manifest, proposedCheckpoint: previousCheckpoint },
  } : batch;
  return ingestFixture({ database, adapter: new FixtureAdapter([selectedBatch]), policy,
    acceptedTermsVersion: "fixture-only-v1", baseRevision: refresh ? state.revision : 0,
    request: { runId: refresh ? `offline-demo-refresh-${state.revision}` : "offline-demo-v1",
      checkpoint: previousCheckpoint, mode: "manual" },
  });
}

if (process.argv[1]?.endsWith("/ingest-fixture-demo.js") || process.argv[1]?.endsWith("/ingest-fixture-demo.ts")) {
  const main = async (): Promise<FixtureIngestionResult> => {
    // Require explicit DATABASE_URL; loadConfig's localhost default is unsafe for this command.
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL required");
    const database = createDatabase(loadConfig(process.env).DATABASE_URL);
    try {
      return await ingestFixtureDemo(database);
    } finally {
      await database.destroy();
    }
  };
  main()
    .then((result) => console.log(`OFFLINE_FIXTURE_DEMO: ${result.replayed ? "replayed" : "ingested"}; accepted=${result.counts.accepted}`))
    .catch(() => { console.error("OFFLINE_FIXTURE_DEMO_FAILED"); process.exitCode = 1; });
}
