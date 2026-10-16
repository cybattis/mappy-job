import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql, type Kysely } from "kysely";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createDatabase, type DatabaseSchema } from "../../server/database.js";
import { runMigrations } from "../../server/commands/migrate.js";
import { startIsolatedPostgis, type IsolatedDatabase } from "../../test/postgis-harness.js";
import type { CollectionEvent, CollectionManifest, CollectionRequest, ListingValues, Observation, SourceAdapter } from "./adapter.js";
import type { PreparationPolicy } from "./prepare-observation.js";
import { ingestSource } from "./ingest-source.js";
import { pruneFailedRuns } from "./failed-runs.js";
import { PreparedSpool } from "./prepared-spool.js";
import { LbaExportAdapter } from "./lba-export-adapter.js";
import { attestedLbaExport, lbaJobRecord } from "../../test/lba-export-fixture.js";

let isolated: IsolatedDatabase;
let database: Kysely<DatabaseSchema>;
let backupDir: string;
const one = "2026-01-02T00:00:00Z";
const two = "2026-01-03T00:00:00Z";
const policy: PreparationPolicy = {
  permittedApplicationHostnames: ["jobs.example.org"],
  permittedOriginalHostnames: ["jobs.example.org"],
  applicationUrlRules: [{ hostname: "jobs.example.org", path: /^\/apply\/[a-z0-9-]+$/ }],
  originalUrlRules: [{ hostname: "jobs.example.org", path: /^\/listing\/[a-z0-9-]+$/ }],
};
const listing = (id: string, overrides: Partial<ListingValues> = {}): Observation => ({
  kind: "listing", sourceListingId: id, values: {
    title: "Synthetic engineer", description: "Approved synthetic description", employerName: "Synthetic employer",
    publishedAt: "2026-01-01T12:00:00+01:00", updatedAt: null, expiresAt: null,
    originalUrl: `https://jobs.example.org/listing/${id}`,
    applicationUrls: [`https://jobs.example.org/apply/${id}`], contractCode: null,
    occupationCodes: [], workLocationMode: "on-site",
    location: { label: "Paris", communeCode: "75056", postalCode: "75001",
      latitude: 48.8566, longitude: 2.3522, precision: "commune" },
    upstreamPublisher: { name: "Synthetic publisher", listingId: `upstream-${id}` }, ...overrides,
  },
});
const events = (observations: readonly Observation[], overrides: Partial<CollectionManifest> = {}): CollectionEvent[] => [
  ...observations.map((observation): CollectionEvent => ({ kind: "observation", observation })),
  { kind: "manifest", manifest: { scope: "complete", complete: true,
    expectedPartitions: ["synthetic"], completedPartitions: ["synthetic"],
    observedCount: observations.length, sourceUpdatedAt: one, proposedCheckpoint: one, ...overrides } },
];
const adapter = (collection: readonly CollectionEvent[], sourceKey = "france-travail"): SourceAdapter => ({
  sourceKey, collect: vi.fn(async function* () { yield* collection; }),
});
const ingest = (source: SourceAdapter, options: {
  runId?: string; checkpoint?: string | null; baseRevision?: number;
  mode?: CollectionRequest["mode"]; signal?: AbortSignal; allowPartialObservations?: boolean;
} = {}) => ingestSource({ database, adapter: source, policy, allowPartialObservations: options.allowPartialObservations,
  request: { runId: options.runId ?? "run-one", mode: options.mode ?? "manual",
    checkpoint: options.checkpoint ?? null, signal: options.signal }, baseRevision: options.baseRevision ?? 0,
});
const canonical = async () => ({
  state: await database.selectFrom("source_sync_state").selectAll().orderBy("source_key").execute(),
  listings: await database.selectFrom("job_listing").selectAll().orderBy("id").execute(),
  opportunities: await database.selectFrom("employment_opportunity").selectAll().orderBy("id").execute(),
  memberships: await database.selectFrom("opportunity_membership").selectAll().orderBy("job_listing_id").execute(),
  destinations: await database.selectFrom("application_destination").selectAll().orderBy("id").execute(),
  locations: await database.selectFrom("location_claim").selectAll().orderBy("id").execute(),
  observations: await database.selectFrom("listing_observation").selectAll().orderBy("run_id").orderBy("ordinal").execute(),
  changes: await database.selectFrom("change_log").selectAll().orderBy("id").execute(),
});
beforeAll(async () => {
  isolated = await startIsolatedPostgis();
  backupDir = await mkdtemp(join(tmpdir(), "source-ingestion-"));
  await runMigrations(isolated.connectionString, backupDir, { create: isolated.createBackup, verify: isolated.verifyBackup });
  database = createDatabase(isolated.connectionString);
}, 60_000);
afterAll(async () => {
  await database?.destroy();
  await isolated?.stop();
  if (backupDir) await rm(backupDir, { recursive: true, force: true });
});
beforeEach(async () => {
  await sql`truncate source_sync_state, ingestion_run, job_listing, employment_opportunity cascade`.execute(database);
  await database.updateTable("source_registry").set({ permission_status: "approved", terms_version: "pending",
    display_name: "France Travail", cadence: "synthetic tests only", retention_policy: "approved fields only",
    attribution: "Synthetic test", allowed_operations: "authenticated API ingestion, application linking",
    permitted_domains: "api.francetravail.io, jobs.example.org" }).where("source_key", "=", "france-travail").execute();
});

it("expires only failed diagnostics after 24 hours and preserves committed receipts and canonical state", async () => {
  await ingest(adapter(events([listing("one")])));
  const before = await canonical();
  const old = new Date(Date.now() - 25 * 60 * 60 * 1_000);
  for (const [runKey, started] of [["old-failure", old], ["fresh-failure", new Date()]] as const) {
    await database.insertInto("ingestion_run").values({ source_key: "france-travail", run_key: runKey,
      mode: "manual", status: "failed", base_checkpoint: null, proposed_checkpoint: null, base_revision: 0,
      manifest: JSON.stringify({ code: "ingestion-failed" }), diagnostics: JSON.stringify([{ code: "ingestion-failed", count: 1 }]),
      started_at: started, completed_at: started }).execute();
  }
  await database.updateTable("ingestion_run").set({ started_at: old, completed_at: old })
    .where("run_key", "=", "run-one").execute();
  await pruneFailedRuns(database);
  expect((await database.selectFrom("ingestion_run").select("run_key").orderBy("run_key").execute())
    .map((row) => row.run_key)).toEqual(["fresh-failure", "run-one"]);
  expect(await canonical()).toEqual(before);
});

it("atomically ingests approved injected Source snapshot with pending destinations and stable membership", async () => {
  const result = await ingest(adapter(events([listing("one")])));
  expect(result).toMatchObject({ status: "completed", complete: true, replayed: false, checkpoint: one, revision: 1,
    counts: { fetched: 1, accepted: 1, quarantined: 0, updated: 1, withdrawn: 0 } });
  const records = await canonical();
  expect(records.listings).toHaveLength(1);
  expect(records.listings[0]).toMatchObject({ source_key: "france-travail", source_listing_id: "one",
    lifecycle: "suppressed", suppression_reason: "destination-unchecked", original_values: { title: "Synthetic engineer" } });
  expect(records.destinations[0]).toMatchObject({ check_status: "pending", last_checked_at: null });
  expect(records.locations[0]).toMatchObject({ latitude: 48.85637977, longitude: 2.35248592, precision: "commune",
    original_evidence: { latitude: 48.8566, longitude: 2.3522 }, transformation_version: "geography-v1" });
  expect(records.locations[0]?.point_geography).not.toBeNull();
  expect(records.memberships).toHaveLength(1);
  expect(records.opportunities).toHaveLength(1);
  expect(records.changes[0]).toMatchObject({ origin: "source", action: "listing-created" });
});

it("replays receipt without Adapter call and rejects conflicting reuse and stale bases before retrieval", async () => {
  const first = await ingest(adapter(events([listing("one")])));
  const before = await canonical();
  const replay = adapter([]);
  expect(await ingest(replay)).toEqual({ ...first, replayed: true });
  expect(replay.collect).not.toHaveBeenCalled();
  expect(await canonical()).toEqual(before);
  for (const options of [{ checkpoint: one }, { baseRevision: 1 }, { mode: "backfill" as const }]) {
    await expect(ingest(replay, options)).rejects.toThrow("Conflicting source run reuse");
  }
  await expect(ingest(replay, { runId: "stale-checkpoint" })).rejects.toThrow("Stale source checkpoint or revision");
  await expect(ingest(replay, { runId: "stale-revision", checkpoint: one })).rejects.toThrow("Stale source checkpoint or revision");
  expect(replay.collect).not.toHaveBeenCalled();
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toHaveLength(1);
});

it("keeps IDs, children and opportunity stable for equal content; changed content resets checks", async () => {
  await ingest(adapter(events([listing("one")])));
  const initial = await canonical();
  const equal = await ingest(adapter(events([listing("one")], { scope: "incremental", proposedCheckpoint: null })),
    { runId: "equal", checkpoint: one, baseRevision: 1 });
  expect(equal).toMatchObject({ checkpoint: one, revision: 2, counts: { updated: 0 } });
  const same = await canonical();
  expect(same.destinations).toEqual(initial.destinations);
  expect(same.locations).toEqual(initial.locations);
  expect(same.memberships).toEqual(initial.memberships);
  expect(same.changes).toEqual(initial.changes);
  await database.updateTable("application_destination").set({ check_status: "valid", last_checked_at: new Date() }).execute();
  await database.updateTable("job_listing").set({ lifecycle: "available", suppression_reason: null }).execute();
  const changed = await ingest(adapter(events([listing("one", { title: "Changed title", publishedAt: "2026-01-04T00:00:00Z" })],
    { scope: "incremental", proposedCheckpoint: two })), { runId: "changed", checkpoint: one, baseRevision: 2 });
  expect(changed.counts.updated).toBe(1);
  const after = await canonical();
  expect(after.listings[0]).toMatchObject({ id: initial.listings[0]?.id,
    deduplication_fingerprint: initial.listings[0]?.deduplication_fingerprint,
    lifecycle: "suppressed", suppression_reason: "destination-unchecked", original_values: { title: "Changed title" } });
  expect(after.memberships).toEqual(initial.memberships);
  expect(after.opportunities).toHaveLength(1);
  expect(after.opportunities[0]?.earliest_published_at).toEqual(initial.opportunities[0]?.earliest_published_at);
  expect(after.destinations[0]).toMatchObject({ check_status: "pending", last_checked_at: null });
  expect(after.state[0]?.last_complete_at).toEqual(initial.state[0]?.last_complete_at);
  expect(after.state[0]?.source_view_updated_at).toEqual(initial.state[0]?.source_view_updated_at);
});

it.each(["incomplete", "unidentified", "identified", "failed-retrieval"] as const)(
  "%s evidence stores code/count-only receipt and preserves canonical records and checkpoint byte-for-byte", async (evidence) => {
    await ingest(adapter(events([listing("one"), listing("two")])));
    const before = await canonical();
    const collection = events([listing("three", { description: "Must never persist partial body" }),
      { kind: "deleted", sourceListingId: "one" },
      ...(evidence === "unidentified" || evidence === "identified" ? [{ kind: "rejected" as const,
        sourceListingId: evidence === "identified" ? "two" : null, code: "invalid-record" as const }] : [])],
    { complete: evidence !== "incomplete", proposedCheckpoint: two });
    if (evidence === "failed-retrieval") collection.unshift({ kind: "diagnostic", diagnostic: { code: "retrieval-failed", attempt: 1 } });
    const partial = await ingest(adapter(collection), { runId: evidence, checkpoint: one, baseRevision: 1 });
    expect(partial).toMatchObject({ status: "incomplete", complete: false, checkpoint: one, revision: 1,
      counts: { accepted: 1, updated: 0, withdrawn: 0 } });
    expect(await canonical()).toEqual(before);
    const receipt = await database.selectFrom("ingestion_run").selectAll().where("id", "=", partial.runId!).executeTakeFirstOrThrow();
    expect(receipt.proposed_checkpoint).toBeNull();
    expect(receipt.manifest).toMatchObject({ code: evidence === "unidentified" || evidence === "identified" ? "rejected-evidence" : "incomplete-evidence",
      sourceReport: { counts: partial.counts, checkpoint: one, revision: 1 } });
    expect(JSON.stringify(receipt)).not.toContain("Must never persist partial body");
    expect(JSON.stringify(receipt)).not.toContain("synthetic");
    expect(await database.selectFrom("source_staging_run").selectAll().execute()).toEqual([]);
    const replay = adapter([]);
    expect(await ingest(replay, { runId: evidence, checkpoint: one, baseRevision: 1 })).toEqual({ ...partial, replayed: true });
    expect(replay.collect).not.toHaveBeenCalled();
  });

it("commits opted-in partial observations without deletion, checkpoint or freshness advancement and fences stale writers", async () => {
  await ingest(adapter(events([listing("one"), listing("two")])));
  const before = await canonical();
  const collection = events([listing("one", { title: "Observed change" }), listing("three"),
    { kind: "deleted", sourceListingId: "two" }], { complete: false, completedPartitions: [], proposedCheckpoint: null });
  expect(await ingest(adapter(collection), { runId: "partial-preview", checkpoint: one, baseRevision: 1,
    mode: "dry-run", allowPartialObservations: true })).toMatchObject({
    complete: false, revision: 1, checkpoint: one, counts: { updated: 2, withdrawn: 0 } });
  expect(await canonical()).toEqual(before);
  const partial = await ingest(adapter(collection), { runId: "partial", checkpoint: one, baseRevision: 1, allowPartialObservations: true });
  expect(partial).toMatchObject({ status: "incomplete", complete: false, checkpoint: one, revision: 2,
    counts: { fetched: 3, accepted: 2, updated: 2, withdrawn: 0 } });
  const after = await canonical();
  expect(after.state[0]).toEqual({ ...before.state[0], revision: 2 });
  expect(after.listings.find(row => row.source_listing_id === "two")).toEqual(before.listings.find(row => row.source_listing_id === "two"));
  expect(after.listings.find(row => row.source_listing_id === "one")?.original_values).toMatchObject({ title: "Observed change" });
  expect(after.listings).toHaveLength(3);
  await expect(ingest(adapter(events([])), { runId: "stale-partial-base", checkpoint: one, baseRevision: 1 })).rejects.toThrow("Stale source checkpoint or revision");
  const replay = adapter([]);
  expect(await ingest(replay, { runId: "partial", checkpoint: one, baseRevision: 1, allowPartialObservations: true })).toEqual({ ...partial, replayed: true });
  expect(replay.collect).not.toHaveBeenCalled();
  expect(await canonical()).toEqual(after);
});

it("creates initial partial state without claiming reconciliation, and partial dry-run does not mutate", async () => {
  const source = adapter(events([listing("one")], { complete: false, completedPartitions: [], proposedCheckpoint: null }));
  const before = await canonical();
  expect(await ingest(source, { mode: "dry-run", allowPartialObservations: true })).toMatchObject({
    complete: false, revision: 0, checkpoint: null, counts: { updated: 1, withdrawn: 0 } });
  expect(await canonical()).toEqual(before);
  expect(await ingestSource({ database, adapter: source, policy, allowPartialObservations: true, baseRevision: 0,
    request: { runId: "run-one", mode: "manual", checkpoint: null },
    destinationDependencies: { resolve: async () => ["8.8.8.8"], head: async () => ({ status: 200 }) },
  })).toMatchObject({
    complete: false, revision: 1, checkpoint: null, counts: { updated: 1, withdrawn: 0 } });
  const after = await canonical();
  expect(after.state[0]).toMatchObject({ revision: 1, checkpoint: null, last_complete_at: null, source_view_updated_at: null });
  expect(after.listings[0]?.lifecycle).toBe("available");
});

it.each(["throw", "missing", "invalid"] as const)("never salvages opted-in partial observations after %s terminal evidence", async (failure) => {
  const source: SourceAdapter = { sourceKey: "france-travail", collect: async function* () {
    yield { kind: "observation", observation: listing("one") };
    if (failure === "throw") throw new Error("Provider failed");
    if (failure === "invalid") yield { kind: "manifest", manifest: {
      scope: "complete", complete: false, expectedPartitions: ["synthetic"], completedPartitions: [],
      observedCount: 2, sourceUpdatedAt: null, proposedCheckpoint: null,
    } };
  } };
  const before = await canonical();
  await expect(ingest(source, { allowPartialObservations: true })).rejects.toThrow();
  expect(await canonical()).toEqual(before);
});

it.each([null, "bad"])("commits valid opted-in partial observations alongside quarantined identity %s", async identity => {
  const collection = events([listing("one"), { kind: "rejected", sourceListingId: identity, code: "invalid-record" }],
    { complete: false, completedPartitions: [], proposedCheckpoint: null });
  const report = await ingest(adapter(collection), { allowPartialObservations: true });
  expect(report).toMatchObject({ status: "incomplete", complete: false, revision: 1, checkpoint: null,
    counts: { fetched: 2, accepted: 1, quarantined: 1, updated: 1, withdrawn: 0 } });
  const saved = await canonical();
  expect(saved.listings).toHaveLength(1);
  expect(saved.listings[0]?.source_listing_id).toBe("one");
  expect(saved.state[0]).toMatchObject({ checkpoint: null, last_complete_at: null });
  expect(saved.observations.find(row => row.outcome === "rejected")).toMatchObject({
    source_listing_id: identity, outcome: "rejected", reason_code: "invalid-record",
  });
});

it.each(["quarantine", "retrieval-failed"] as const)("does not commit opted-in invalid or failed collection evidence with %s", async (failure) => {
  const collection = events([listing("one"), ...(failure === "quarantine" ?
    [{ kind: "rejected" as const, sourceListingId: "bad", code: "invalid-record" as const }] : [])],
    { complete: failure === "quarantine", completedPartitions: failure === "quarantine" ? ["synthetic"] : [], proposedCheckpoint: null });
  if (failure === "retrieval-failed") collection.unshift({ kind: "diagnostic", diagnostic: { code: "retrieval-failed", attempt: 1 } });
  const before = await canonical();
  expect(await ingest(adapter(collection), { allowPartialObservations: true })).toMatchObject({
    complete: false, revision: 0, checkpoint: null, counts: { updated: 0, withdrawn: 0 } });
  expect(await canonical()).toEqual(before);
});

it.each([
  { base: two, proposed: one },
  { base: "2026-01-02T00:00:00.0002Z", proposed: "2026-01-02T00:00:00.0001Z" },
  { base: "2026-01-02T00:01Z", proposed: "2026-01-02T00:00:59Z" },
])("rejects backward complete UTC checkpoint $proposed from $base without any mutation", async ({ base, proposed }) => {
  await ingest(adapter(events([listing("one"), listing("two")], { proposedCheckpoint: base })));
  const before = await canonical();
  const receipts = await database.selectFrom("ingestion_run").selectAll().execute();
  for (const mode of ["manual", "scheduled", "backfill", "dry-run"] as const) {
    await expect(ingest(adapter(events([listing("three")], { proposedCheckpoint: proposed })),
      { runId: `backward-${mode}`, checkpoint: base, baseRevision: 1, mode }))
      .rejects.toThrow("Backward source checkpoint");
    expect(await canonical()).toEqual(before);
    expect(await database.selectFrom("ingestion_run").selectAll().execute()).toEqual(receipts);
  }
});

it.each([
  { base: one, proposed: "2026-01-02T00:00:00.000Z" },
  { base: "2026-01-02T00:00Z", proposed: "2026-01-02T00:00:00Z" },
  { base: one, proposed: "2026-01-02T00:00Z" },
  { base: one, proposed: two },
  { base: one, proposed: null },
  { base: null, proposed: one },
])("accepts non-backward complete UTC checkpoint $proposed from $base", async ({ base, proposed }) => {
  const seed = await ingest(adapter(events([listing("one")], { proposedCheckpoint: base })));
  expect(await ingest(adapter(events([listing("one")], { proposedCheckpoint: proposed })),
    { runId: "non-backward", checkpoint: seed.checkpoint, baseRevision: 1 }))
    .toMatchObject({ complete: true, revision: 2, checkpoint: proposed ?? base, counts: { updated: 0 } });
});

it("ignores backward proposed checkpoint on incomplete evidence without canonical changes", async () => {
  await ingest(adapter(events([listing("one")], { proposedCheckpoint: two })));
  const before = await canonical();
  expect(await ingest(adapter(events([listing("two")], { complete: false, proposedCheckpoint: one })),
    { runId: "incomplete-backward", checkpoint: two, baseRevision: 1 }))
    .toMatchObject({ status: "incomplete", complete: false, checkpoint: two, revision: 1 });
  expect(await canonical()).toEqual(before);
});

it("complete incremental snapshot deletes explicit IDs only; full scope absence purges bodies and children; reinstatement keeps IDs", async () => {
  await ingest(adapter(events([listing("one"), listing("two"), listing("three")])));
  const initial = await canonical();
  const removed = await ingest(adapter(events([{ kind: "deleted", sourceListingId: "one" }],
    { scope: "incremental", proposedCheckpoint: two })), { runId: "delete", checkpoint: one, baseRevision: 1 });
  expect(removed).toMatchObject({ complete: true, counts: { updated: 0, withdrawn: 1 }, revision: 2 });
  const full = await ingest(adapter(events([listing("two")], { proposedCheckpoint: null })),
    { runId: "full", checkpoint: two, baseRevision: 2 });
  expect(full.counts.withdrawn).toBe(1);
  const withdrawn = await database.selectFrom("job_listing").selectAll().where("source_listing_id", "in", ["one", "three"]).execute();
  for (const row of withdrawn) {
    expect(row).toMatchObject({ lifecycle: "withdrawn", original_values: null, normalized_values: null,
      normalization_metadata: {}, content_hash: null, published_at: null, expires_at: null });
    expect(row.deduplication_fingerprint).not.toBeNull();
    expect(row.purge_after!.getTime() - row.withdrawn_at!.getTime()).toBe(90 * 86_400_000);
  }
  expect(await database.selectFrom("application_destination").select("job_listing_id").execute()).toEqual([
    { job_listing_id: initial.listings.find((row) => row.source_listing_id === "two")?.id },
  ]);
  expect(await database.selectFrom("location_claim").selectAll().execute()).toHaveLength(1);
  const reinstated = await ingest(adapter(events([listing("one"), listing("two"), listing("three")], { proposedCheckpoint: null })),
    { runId: "reinstate", checkpoint: two, baseRevision: 3 });
  expect(reinstated.counts.updated).toBe(2);
  const after = await canonical();
  expect(after.memberships).toEqual(initial.memberships);
  expect(after.listings.map((row) => row.id)).toEqual(initial.listings.map((row) => row.id));
  expect(after.listings.every((row) => row.lifecycle === "suppressed")).toBe(true);
  expect(after.changes.filter((row) => row.action === "listing-reinstated")).toHaveLength(2);
});

it("dry-run proposes changes without writes; unapproved backfill never withdraws absent listings", async () => {
  await ingest(adapter(events([listing("one"), listing("two")])));
  const before = await canonical();
  const receipts = await database.selectFrom("ingestion_run").selectAll().execute();
  const dry = await ingest(adapter(events([listing("one", { title: "Dry change" }), listing("three")], { proposedCheckpoint: two })),
    { runId: "dry", mode: "dry-run", checkpoint: one, baseRevision: 1 });
  expect(dry).toMatchObject({ runId: null, status: "dry-run", complete: true, checkpoint: one, revision: 1,
    counts: { updated: 2, withdrawn: 1 } });
  expect(await canonical()).toEqual(before);
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toEqual(receipts);
  const backfill = await ingest(adapter(events([listing("one")], { proposedCheckpoint: two })),
    { runId: "backfill", mode: "backfill", checkpoint: one, baseRevision: 1 });
  expect(backfill).toMatchObject({ complete: true, revision: 2, counts: { withdrawn: 0 } });
  expect(await database.selectFrom("job_listing").selectAll().where("source_listing_id", "=", "two").executeTakeFirstOrThrow())
    .toEqual(before.listings.find((row) => row.source_listing_id === "two"));
});

it.each([
  { permission_status: "proposed" },
  { permission_status: "denied" },
  { allowed_operations: "application linking" },
  { permitted_domains: "jobs.example.org" },
  { permitted_domains: "api.francetravail.io, https://jobs.example.org?token=secret" },
  { retention_policy: "" },
] as const)("denies current invalid/unapproved registry %j before Adapter call", async (changes) => {
  await database.updateTable("source_registry").set(changes).where("source_key", "=", "france-travail").execute();
  const source = adapter(events([listing("one")]));
  await expect(ingest(source)).rejects.toThrow("Source ingestion denied:");
  expect(source.collect).not.toHaveBeenCalled();
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toEqual([]);
});

it("denies missing registry and domains outside approval before retrieval", async () => {
  const missing = adapter([], "unregistered-source");
  await expect(ingest(missing)).rejects.toThrow("invalid-registry");
  expect(missing.collect).not.toHaveBeenCalled();
  const source = adapter(events([listing("one")]));
  await expect(ingestSource({ database, adapter: source, policy: {
    ...policy, permittedApplicationHostnames: ["outside.example.org"],
  }, request: { runId: "bad-policy", mode: "manual", checkpoint: null }, baseRevision: 0 })).rejects.toThrow("invalid URL policy");
  expect(source.collect).not.toHaveBeenCalled();
});

it("ingests one attested LBA export row with stable composite identity and pending destinations", async () => {
  await database.updateTable("source_registry").set({ permission_status: "approved", terms_version: "pending",
    allowed_operations: "jobs API ingestion, application linking", attribution: "Synthetic test",
    permitted_domains: "labonnealternance.apprentissage.beta.gouv.fr, jobs.example.org" })
    .where("source_key", "=", "la-bonne-alternance").execute();
  const source = new LbaExportAdapter(async (signal) => attestedLbaExport([lbaJobRecord()], one, signal),
    () => new Date("2026-01-02T12:00:00Z"));
  const result = await ingest(source);
  expect(result).toMatchObject({ status: "completed", complete: true, checkpoint: "2026-01-02T00:00:00.000Z", revision: 1,
    counts: { fetched: 1, accepted: 1, quarantined: 0, updated: 1, withdrawn: 0 } });
  const before = await canonical();
  expect(before.listings).toHaveLength(1);
  expect(before.listings[0]).toMatchObject({ source_key: "la-bonne-alternance", source_listing_id: '["Partner X","posted"]',
    lifecycle: "suppressed", suppression_reason: "destination-unchecked",
    original_values: { upstreamPublisher: { name: "Partner X", listingId: "posted" } } });
  expect(before.destinations[0]).toMatchObject({ check_status: "pending", last_checked_at: null });
  expect(before.locations[0]).toMatchObject({ precision: "point", longitude: 2.3, latitude: 48.8 });
  expect(before.locations[0]?.point_geography).not.toBeNull();
  expect(JSON.stringify(before)).not.toContain("private-contact");
  expect(JSON.stringify(before)).not.toContain("private-secret");
  const equal = await ingest(source, { runId: "lba-equal", checkpoint: result.checkpoint, baseRevision: 1 });
  expect(equal).toMatchObject({ complete: true, revision: 2, counts: { updated: 0 } });
  const after = await canonical();
  expect(after.listings[0]?.id).toBe(before.listings[0]?.id);
  expect(after.memberships).toEqual(before.memberships);
  expect(after.destinations).toEqual(before.destinations);
  expect(after.locations).toEqual(before.locations);
});

it.each([
  { permission_status: "denied" },
  { allowed_operations: "application linking" },
  { permitted_domains: "api.francetravail.io" },
  { cadence: "changed approved cadence" },
  { attribution: "changed approved attribution" },
] as const)("rechecks current approval metadata %j after retrieval, rolls back before writes", async (changes) => {
  const before = await canonical();
  const source: SourceAdapter = { sourceKey: "france-travail", collect: async function* () {
    await database.updateTable("source_registry").set(changes).where("source_key", "=", "france-travail").execute();
    yield* events([listing("one")]);
  } };
  await expect(ingest(source)).rejects.toThrow(/Source ingestion denied:|Source approval metadata changed/);
  expect(await canonical()).toEqual(before);
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toEqual([]);
});

it("keeps terms informative; Adapter sees request only, no transaction or registry lock during fetch", async () => {
  const source: SourceAdapter = { sourceKey: "france-travail", collect: vi.fn(async function* (request) {
    expect(Object.keys(request).sort()).toEqual(["checkpoint", "mode", "runId", "signal"]);
    expect(await sql<{ count: string }>`select count(*) from pg_stat_activity
      where datname = current_database() and state = 'idle in transaction'`.execute(database)).toMatchObject({ rows: [{ count: "0" }] });
    await database.transaction().execute(async (tx) => {
      await tx.selectFrom("source_registry").select("source_key").where("source_key", "=", "france-travail")
        .forUpdate().noWait().executeTakeFirstOrThrow();
      await tx.updateTable("source_registry").set({ terms_version: "changed-informative-terms" }).where("source_key", "=", "france-travail").execute();
    });
    yield* events([listing("one")]);
  }) };
  expect(await ingest(source)).toMatchObject({ complete: true, revision: 1 });
});

it.each([
  { observedCount: 2 }, { observedCount: -1 }, { observedCount: 0.5 },
  { expectedPartitions: [] as string[], completedPartitions: [] as string[] },
  { expectedPartitions: ["synthetic", "synthetic"] },
  { completedPartitions: ["synthetic", "synthetic"] },
  { completedPartitions: ["outside"] }, { completedPartitions: [] as string[] },
  { expectedPartitions: ["https://secret.example.org?token=secret"] },
  { scope: "unknown" }, { complete: "true" },
  { sourceUpdatedAt: "not-a-date" }, { sourceUpdatedAt: "0000-01-01T00:00:00Z" },
  { proposedCheckpoint: "https://secret.example.org?token=secret" },
  { proposedCheckpoint: "2026-01-02T01:00:00+01:00" },
  { diagnostic: "unsafe free-form token=secret" },
])("rejects malformed terminal manifest %j without receipt or canonical writes", async (changes) => {
  const collection = events([listing("one")], changes as Partial<CollectionManifest>);
  await expect(ingest(adapter(collection))).rejects.toThrow(/^Source ingestion failed$|^Invalid source manifest$/);
  expect((await canonical()).listings).toEqual([]);
  expect((await canonical()).state).toEqual([]);
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toEqual([]);
});

it.each(["missing", "duplicate", "observation-after", "diagnostic-after"] as const)(
  "rejects %s terminal event ordering without writes", async (kind) => {
    const collection = events([listing("one")]);
    if (kind === "missing") collection.pop();
    else if (kind === "duplicate") collection.push(collection.at(-1)!);
    else if (kind === "observation-after") collection.push({ kind: "observation", observation: listing("two") });
    else collection.push({ kind: "diagnostic", diagnostic: { code: "retry", attempt: 1 } });
    await expect(ingest(adapter(collection))).rejects.toThrow(/Invalid source/);
    expect(await database.selectFrom("ingestion_run").selectAll().execute()).toEqual([]);
  });

it.each(["duplicate", "conflicting", "deleted-conflict"] as const)("rejects %s listing identities", async (kind) => {
  const other = kind === "duplicate" ? listing("one") : kind === "conflicting"
    ? listing("one", { title: "Changed" }) : { kind: "deleted" as const, sourceListingId: "one" };
  await expect(ingest(adapter(events([listing("one"), other])))).rejects.toThrow("Duplicate source observation identity");
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toEqual([]);
});

it.each(["", "https://secret.example.org?token=secret", "id?token=secret", "id/secret", " ", "x".repeat(513)])(
  "rejects unsafe observation identity %s before persistence", async (id) => {
    await expect(ingest(adapter(events([{ kind: "rejected", sourceListingId: id, code: "invalid-record" }]))))
      .rejects.toThrow("Invalid source observation identity");
    expect(await database.selectFrom("ingestion_run").selectAll().execute()).toEqual([]);
  });

it.each([
  { code: "retry", attempt: 1, message: "token=secret" },
  { code: "unsafe-secret-message", attempt: 1 },
  { code: "retry", attempt: 0 },
  { code: "rate-limit", attempt: 1, retryAfterSeconds: Number.POSITIVE_INFINITY },
])("rejects unsafe diagnostic %j without leaking text or persisting receipts", async (diagnostic) => {
  const collection = events([listing("one")]);
  collection.unshift({ kind: "diagnostic", diagnostic } as CollectionEvent);
  await expect(ingest(adapter(collection))).rejects.toThrow("Invalid source diagnostic");
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toEqual([]);
});

it("aggregates allowlisted diagnostics as codes/counts only", async () => {
  const collection = events([listing("one")]);
  collection.unshift({ kind: "diagnostic", diagnostic: { code: "retry", attempt: 1 } },
    { kind: "diagnostic", diagnostic: { code: "retry", attempt: 2 } },
    { kind: "diagnostic", diagnostic: { code: "rate-limit", attempt: 3, retryAfterSeconds: 12 } });
  const result = await ingest(adapter(collection));
  expect(result.complete).toBe(true);
  expect((await database.selectFrom("ingestion_run").selectAll().executeTakeFirstOrThrow()).diagnostics)
    .toEqual([{ code: "retry", count: 2 }, { code: "rate-limit", count: 1 }]);
});

it.each(["id?token=secret", "https://secret.example.org?token=secret", " ", "x".repeat(257)])(
  "rejects unsafe run identity %s without Adapter call", async (runId) => {
    const source = adapter(events([]));
    await expect(ingest(source, { runId })).rejects.toThrow("Invalid source ingestion request");
    expect(source.collect).not.toHaveBeenCalled();
  });

it.each(["id?token=secret", "https://secret.example.org?token=secret", "0000-01-01T00:00:00Z", "2026-01-01T00:00:00+01:00",
  "0000-01-01T00:00Z", "2026-02-30T00:00Z", "2026-01-01T00:00", "2026-01-01T00:00+01:00", "2026-01-01T00:00Z\n"])(
  "rejects unsafe or unsupported checkpoint %s without Adapter call", async (checkpoint) => {
    const source = adapter(events([]));
    await expect(ingest(source, { checkpoint })).rejects.toThrow("Invalid source ingestion request");
    expect(source.collect).not.toHaveBeenCalled();
  });

it("rejects Adapter and driver errors with constant sanitized message", async () => {
  const source: SourceAdapter = { sourceKey: "france-travail", collect: async function* () {
    yield { kind: "observation", observation: listing("one") };
    throw new Error("unsafe token=secret https://secret.example.org?token=secret");
  } };
  await expect(ingest(source)).rejects.toThrow(/^Source ingestion failed$/);
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toMatchObject([
    { status: "failed", manifest: { code: "ingestion-failed" }, diagnostics: [{ code: "ingestion-failed", count: 1 }], proposed_checkpoint: null },
  ]);
});

it.each(["before", "during"] as const)("sanitizes cancellation %s retrieval without writes", async (when) => {
  const abort = new AbortController();
  const source: SourceAdapter = { sourceKey: "france-travail", collect: vi.fn(async function* () {
    abort.abort("unsafe token=secret");
    yield* events([listing("one")]);
  }) };
  if (when === "before") abort.abort("unsafe token=secret");
  await expect(ingest(source, { signal: abort.signal })).rejects.toThrow(/^Source ingestion cancelled$/);
  if (when === "before") expect(source.collect).not.toHaveBeenCalled();
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toMatchObject(when === "before" ? [] : [
    { status: "failed", manifest: { code: "cancelled" }, diagnostics: [{ code: "cancelled", count: 1 }], proposed_checkpoint: null },
  ]);
});

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
};

it("rejects stale revision after competing complete commit during lock-free retrieval", async () => {
  const fetched = deferred();
  const release = deferred();
  const source: SourceAdapter = { sourceKey: "france-travail", collect: async function* () {
    fetched.resolve();
    await release.promise;
    yield* events([listing("loser")], { proposedCheckpoint: two });
  } };
  // Attach rejection assertion immediately to avoid an unhandled rejection while winner commits.
  const loser = expect(ingest(source, { runId: "loser" })).rejects.toThrow("Stale source checkpoint or revision");
  await fetched.promise;
  try {
    expect(await ingest(adapter(events([listing("winner")])))).toMatchObject({ revision: 1, complete: true });
  } finally { release.resolve(); }
  await loser;
  expect((await canonical()).listings.map((row) => row.source_listing_id)).toEqual(["winner"]);
  expect(await database.selectFrom("ingestion_run").select("run_key").execute()).toEqual([{ run_key: "run-one" }]);
});

it("rejects concurrently committed same incomplete run rather than silently collecting twice", async () => {
  const fetched = deferred();
  const release = deferred();
  const source: SourceAdapter = { sourceKey: "france-travail", collect: async function* () {
    fetched.resolve();
    await release.promise;
    yield* events([listing("loser")], { complete: false });
  } };
  const loser = expect(ingest(source)).rejects.toThrow("Source run committed concurrently");
  await fetched.promise;
  try { expect(await ingest(adapter(events([], { complete: false })))).toMatchObject({ status: "incomplete", revision: 0 }); }
  finally { release.resolve(); }
  await loser;
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toHaveLength(1);
  expect((await canonical()).listings).toEqual([]);
});

it.each(["source_registry", "source_sync_state"] as const)("rejects busy final %s lock without partial commits", async (table) => {
  await ingest(adapter(events([listing("one")])));
  const before = await canonical();
  const locked = deferred();
  const release = deferred();
  const holder = database.transaction().execute(async (tx) => {
    await tx.selectFrom(table).select("source_key").where("source_key", "=", "france-travail").forUpdate().executeTakeFirstOrThrow();
    locked.resolve();
    await release.promise;
  });
  await locked.promise;
  try {
    await expect(ingest(adapter(events([listing("one", { title: "Blocked change" })], { proposedCheckpoint: two })),
      { runId: "blocked", checkpoint: one, baseRevision: 1 })).rejects.toThrow(/^Source busy$/);
  } finally { release.resolve(); await holder; }
  expect(await canonical()).toEqual(before);
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toHaveLength(1);
});

it("SQL failure after earlier canonical writes rolls back receipt, records, children and checkpoint", async () => {
  await ingest(adapter(events([listing("one")])));
  const before = await canonical();
  const receipts = await database.selectFrom("ingestion_run").selectAll().execute();
  await sql`alter table job_listing add constraint synthetic_blocked check (source_listing_id <> 'blocked')`.execute(database);
  try {
    await expect(ingest(adapter(events([listing("one", { title: "Must roll back" }), listing("new"), listing("blocked")],
      { proposedCheckpoint: two })), { runId: "sql-fail", checkpoint: one, baseRevision: 1 }))
      .rejects.toThrow(/^Source ingestion failed$/);
  } finally { await sql`alter table job_listing drop constraint synthetic_blocked`.execute(database); }
  expect(await canonical()).toEqual(before);
  const after = await database.selectFrom("ingestion_run").selectAll().execute();
  expect(after.filter((row) => row.run_key !== "sql-fail")).toEqual(receipts);
  expect(after.find((row) => row.run_key === "sql-fail")).toMatchObject({ status: "failed", manifest: { code: "ingestion-failed" },
    diagnostics: [{ code: "ingestion-failed", count: 1 }], proposed_checkpoint: null });
});

it("cancellation after real canonical update rolls back every mutation", async () => {
  await ingest(adapter(events([listing("one")])));
  const before = await canonical();
  const abort = new AbortController();
  let abortAfterQuery = false;
  let observedUpdate = false;
  const observed = database.withPlugin({
    transformQuery(args) { abortAfterQuery = args.node.kind === "UpdateQueryNode"; return args.node; },
    async transformResult(args) {
      if (abortAfterQuery) { observedUpdate = true; abort.abort("private token=secret"); }
      return args.result;
    },
  });
  await expect(ingestSource({ database: observed, adapter: adapter(events([listing("one", { title: "Cancelled" }), listing("two")],
    { proposedCheckpoint: two })), policy, baseRevision: 1,
  request: { runId: "cancel-write", checkpoint: one, mode: "manual", signal: abort.signal } }))
    .rejects.toThrow(/^Source ingestion cancelled$/);
  expect(observedUpdate).toBe(true);
  expect(await canonical()).toEqual(before);
  expect(await database.selectFrom("ingestion_run").selectAll().where("run_key", "=", "cancel-write").execute()).toMatchObject([
    { status: "failed", manifest: { code: "cancelled" }, diagnostics: [{ code: "cancelled", count: 1 }], proposed_checkpoint: null },
  ]);
});

it("streams more than 5000 observations into an incomplete receipt without canonical writes", async () => {
  const source: SourceAdapter = { sourceKey: "france-travail", collect: async function* () {
    for (let i = 0; i < 5_001; i++) yield { kind: "observation", observation: { kind: "deleted", sourceListingId: `id-${i}` } };
    yield { kind: "manifest", manifest: { scope: "complete", complete: false, expectedPartitions: ["synthetic"],
      completedPartitions: [], observedCount: 5_001, sourceUpdatedAt: null, proposedCheckpoint: null } };
  } };
  expect(await ingest(source)).toMatchObject({ status: "incomplete", revision: 0,
    counts: { fetched: 5_001, accepted: 0, updated: 0, withdrawn: 0 } });
  expect((await canonical()).listings).toEqual([]);
});

it("streams more than 32MiB of prepared bytes and caps diagnostics before canonical writes", async () => {
  const source: SourceAdapter = { sourceKey: "france-travail", collect: async function* () {
    for (let i = 0; i < 1_100; i++) yield { kind: "observation", observation: listing(`id-${i}`, { description: "x".repeat(32_768) }) };
    yield { kind: "manifest", manifest: { scope: "complete", complete: false, expectedPartitions: ["synthetic"],
      completedPartitions: [], observedCount: 1_100, sourceUpdatedAt: null, proposedCheckpoint: null } };
  } };
  expect(await ingest(source)).toMatchObject({ status: "incomplete", counts: { fetched: 1_100, accepted: 1_100 } });
  const before = await canonical();
  const noisy = events([]);
  noisy.unshift(...Array.from({ length: 1_025 }, (): CollectionEvent => ({ kind: "diagnostic", diagnostic: { code: "retry", attempt: 1 } })));
  await expect(ingest(adapter(noisy), { runId: "over-diagnostics" })).rejects.toThrow("Source ingestion diagnostic limit exceeded");
  expect(await canonical()).toEqual(before);
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toHaveLength(1);
});

it("persists prepared fields only, strips unsafe embedded and destination URLs, never promotes visibility", async () => {
  const secretUrl = "https://jobs.example.org/apply/one?token=private-secret";
  const raw = listing("one", { description: `Unsafe link ${secretUrl}`, originalUrl: secretUrl, applicationUrls: [secretUrl] });
  const source: SourceAdapter = { sourceKey: "france-travail", collect: async function* () {
    const rawWithMetadata = { ...raw, rawPayload: { token: "private-secret" }, credentials: "private-secret" };
    yield* events([rawWithMetadata]);
  } };
  const result = await ingest(source);
  expect(result).toMatchObject({ complete: true, counts: { accepted: 1, updated: 1 } });
  const after = await canonical();
  expect(JSON.stringify(after)).not.toContain("private-secret");
  expect(JSON.stringify(after)).not.toContain("rawPayload");
  expect(JSON.stringify(after)).not.toContain("credentials");
  expect(after.destinations).toEqual([]);
  expect(after.listings[0]?.lifecycle).toBe("suppressed");
  expect(after.listings[0]?.suppression_reason).not.toBe("destination-unchecked");
});

it("snapshots supplied preparation policy before Adapter can mutate it during retrieval", async () => {
  const hosts = ["jobs.example.org"];
  const rules = [{ hostname: "jobs.example.org", path: /^\/apply\/[a-z0-9-]+$/ }];
  const mutablePolicy = { ...policy, permittedApplicationHostnames: hosts, applicationUrlRules: rules };
  const source: SourceAdapter = { sourceKey: "france-travail", collect: async function* () {
    hosts.push("outside.example.org");
    rules.push({ hostname: "outside.example.org", path: /^\/apply\/[a-z0-9-]+$/ });
    yield* events([listing("one", { applicationUrls: ["https://outside.example.org/apply/one"] })]);
  } };
  await ingestSource({ database, adapter: source, policy: mutablePolicy, baseRevision: 0,
    request: { runId: "policy-snapshot", mode: "manual", checkpoint: null } });
  expect((await canonical()).destinations).toEqual([]);
});

it("explicit-deletion complete scope preserves absent rows while advancing freshness", async () => {
  await ingest(adapter(events([listing("one"), listing("two")])));
  await ingest(adapter(events([{ kind: "deleted", sourceListingId: "two" }], { reconciliation: "explicit-deletions", proposedCheckpoint: two })),
    { runId: "explicit", checkpoint: one, baseRevision: 1 });
  const rows = (await canonical()).listings;
  expect(rows.find((row) => row.source_listing_id === "one")?.lifecycle).toBe("suppressed");
  expect(rows.find((row) => row.source_listing_id === "two")?.lifecycle).toBe("withdrawn");
  expect((await canonical()).state[0]).toMatchObject({ checkpoint: two, revision: 2 });
});

it("promotes only valid actively checked destinations and preserves prior state on retry", async () => {
  const dependencies = { resolve: async () => ["8.8.8.8"], head: vi.fn(async () => ({ status: 200 })) };
  await ingestSource({ database, adapter: adapter(events([listing("one")])), policy, destinationDependencies: dependencies,
    baseRevision: 0, request: { runId: "checked", mode: "manual", checkpoint: null } });
  await database.updateTable("application_destination").set({ last_checked_at: new Date(Date.now() - 86_400_001) }).execute();
  const before = await canonical();
  expect(before.listings[0]?.lifecycle).toBe("available");
  expect(before.destinations[0]?.check_status).toBe("valid");
  expect(before.destinations[0]?.last_checked_at).not.toBeNull();
  dependencies.head.mockResolvedValue({ status: 503 });
  await expect(ingestSource({ database, adapter: adapter(events([listing("one")], { proposedCheckpoint: two })), policy,
    destinationDependencies: dependencies, baseRevision: 1, request: { runId: "retry", mode: "manual", checkpoint: one } }))
    .rejects.toThrow("Source destination check failed");
  expect(await canonical()).toEqual(before);
});


it("preserves committed success when prepared cleanup reports failure", async () => {
  const dispose = PreparedSpool.prototype.dispose;
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  const cleanup = vi.spyOn(PreparedSpool.prototype, "dispose").mockImplementation(async function (this: PreparedSpool) {
    await dispose.call(this);
    throw new Error("unsafe token=secret");
  });
  try {
    expect(await ingest(adapter(events([listing("one")])))).toMatchObject({ complete: true, revision: 1 });
    expect(warning).toHaveBeenCalledExactlyOnceWith("Source ingestion prepared cleanup failed");
    expect(await database.selectFrom("ingestion_run").select("status").execute()).toEqual([{ status: "completed" }]);
  } finally { cleanup.mockRestore(); warning.mockRestore(); }
});

it("never replaces successful concurrent receipt with retrieval failure", async () => {
  const fetched = deferred();
  const release = deferred();
  const source: SourceAdapter = { sourceKey: "france-travail", collect: async function* () {
    fetched.resolve();
    await release.promise;
    throw new Error("unsafe token=secret");
  } };
  const loser = expect(ingest(source)).rejects.toThrow(/^Source ingestion failed$/);
  await fetched.promise;
  try { await ingest(adapter(events([listing("one")]))); }
  finally { release.resolve(); }
  await loser;
  expect(await database.selectFrom("ingestion_run").select("status").execute()).toEqual([{ status: "completed" }]);
  expect((await canonical()).state[0]?.revision).toBe(1);
});

it("refreshes unchanged destination checks without content history", async () => {
  const dependencies = { resolve: async () => ["8.8.8.8"], head: async () => ({ status: 200 }) };
  await ingestSource({ database, adapter: adapter(events([listing("one")])), policy, destinationDependencies: dependencies,
    baseRevision: 0, request: { runId: "checked", mode: "manual", checkpoint: null } });
  const before = await canonical();
  await database.updateTable("application_destination").set({ last_checked_at: new Date("2025-01-01T00:00:00Z") }).execute();
  const result = await ingestSource({ database, adapter: adapter(events([listing("one")], { proposedCheckpoint: two })),
    policy, destinationDependencies: dependencies, baseRevision: 1,
    request: { runId: "refresh", mode: "manual", checkpoint: one } });
  const after = await canonical();
  expect(result.counts.updated).toBe(0);
  expect(after.listings[0]?.lifecycle).toBe("available");
  expect(after.destinations[0]?.id).toBe(before.destinations[0]?.id);
  expect(after.destinations[0]?.check_status).toBe("valid");
  expect(after.destinations[0]?.last_checked_at?.getTime()).toBeGreaterThan(new Date("2025-01-01T00:00:00Z").getTime());
  expect(after.observations).toHaveLength(2);
  expect(after.observations.map((row) => row.content_hash)).toEqual([before.observations[0]?.content_hash, before.observations[0]?.content_hash]);
  expect(after.changes).toEqual(before.changes);
});

it.each([1, 2, 4, 16])("bounds active destination checks to configured concurrency %i", async concurrency => {
  const started = deferred(); const release = deferred();
  let active = 0, maximum = 0, calls = 0;
  const dependencies = { resolve: async () => ["8.8.8.8"], head: vi.fn(async () => {
    calls++; active++; maximum = Math.max(maximum, active);
    if (active === concurrency) started.resolve();
    await release.promise;
    active--; return {status:200};
  }) };
  const pending = ingestSource({database,adapter:adapter(events(Array.from({length:20},(_,i)=>listing(`parallel-${i}`)))),
    policy,destinationDependencies:dependencies,destinationCheckConcurrency:concurrency,
    baseRevision:0,request:{runId:"parallel",mode:"manual",checkpoint:null}});
  try {
    await started.promise;
    expect(active).toBe(concurrency); expect(calls).toBe(concurrency);
    expect(await database.selectFrom("job_listing").selectAll().execute()).toEqual([]);
  } finally { release.resolve(); }
  expect(await pending).toMatchObject({complete:true,counts:{accepted:20}});
  expect(maximum).toBe(concurrency); expect(active).toBe(0); expect(calls).toBe(20);
});

it("reuses only fresh successful checks for the same Source identity and exact approved URL without refreshing their timestamp", async () => {
  const dependencies = {resolve:vi.fn(async()=>["8.8.8.8"]),head:vi.fn(async()=>({status:200}))};
  const run = (runId:string, baseRevision:number, observations:Observation[]) => ingestSource({database,
    adapter:adapter(events(observations)),policy,destinationDependencies:dependencies,destinationCheckConcurrency:4,
    baseRevision,request:{runId,mode:"manual",checkpoint:baseRevision ? one : null}});
  await run("cache-initial",0,[listing("one")]);
  const checkedAt = new Date(Date.now()-60_000);
  await database.updateTable("application_destination").set({last_checked_at:checkedAt}).execute();
  dependencies.resolve.mockClear(); dependencies.head.mockClear();
  await run("cache-fresh",1,[listing("one",{title:"Updated content, unchanged URL"})]);
  expect(dependencies.resolve).not.toHaveBeenCalled(); expect(dependencies.head).not.toHaveBeenCalled();
  expect((await canonical()).destinations[0]?.last_checked_at).toEqual(checkedAt);
  expect((await canonical()).listings[0]?.lifecycle).toBe("available");
  await run("cache-different-identity",2,[listing("two",{applicationUrls:["https://jobs.example.org/apply/one"]})]);
  expect(dependencies.head).toHaveBeenCalledTimes(1);
  await run("cache-changed-url",3,[listing("one",{applicationUrls:["https://jobs.example.org/apply/changed"]})]);
  expect(dependencies.head).toHaveBeenCalledTimes(2);
});

it.each(["expired","future","invalid","pending","failure"] as const)("does not reuse %s destination evidence",async evidence=>{
  const dependencies = {resolve:vi.fn(async()=>["8.8.8.8"]),head:vi.fn(async()=>({status:200}))};
  const run = (runId:string, baseRevision:number) => ingestSource({database,adapter:adapter(events([listing("one")])),
    policy,destinationDependencies:dependencies,destinationCheckConcurrency:4,baseRevision,
    request:{runId,mode:"manual",checkpoint:baseRevision?one:null}});
  await run("cache-seed",0);
  await database.updateTable("application_destination").set({
    last_checked_at:new Date(Date.now()+(evidence==="expired"?-86_400_000:evidence==="future"?60_000:-60_000)),
    check_status:evidence==="invalid"?"invalid":evidence==="pending"?"pending":"valid",
    failure_code:evidence==="failure"?"transport-error":null,
  }).execute();
  dependencies.head.mockClear();
  await run("cache-recheck",1);
  expect(dependencies.head).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({hostname:"jobs.example.org"}));
  expect((await canonical()).destinations[0]).toMatchObject({check_status:"valid",failure_code:null});
});

it("does not publish a cached success invalidated before the write transaction",async()=>{
  const dependencies = {resolve:vi.fn(async()=>["8.8.8.8"]),head:vi.fn(async()=>({status:200}))};
  await ingestSource({database,adapter:adapter(events([listing("one")])),policy,destinationDependencies:dependencies,
    baseRevision:0,request:{runId:"cache-seed",mode:"manual",checkpoint:null}});
  dependencies.head.mockClear();
  const source:SourceAdapter = {sourceKey:"france-travail",collect:async function*(){
    yield* events([listing("one")]);
    // The manifest flushes prepared checks; mutate current proof before commit.
    await database.updateTable("application_destination").set({check_status:"invalid",failure_code:"gone"}).execute();
  }};
  await ingestSource({database,adapter:source,policy,destinationDependencies:dependencies,destinationCheckConcurrency:4,
    baseRevision:1,request:{runId:"cache-invalidated",mode:"manual",checkpoint:one}});
  expect(dependencies.head).not.toHaveBeenCalled();
  expect((await canonical()).listings[0]).toMatchObject({lifecycle:"suppressed",suppression_reason:"destination-unchecked"});
  expect((await canonical()).destinations[0]?.check_status).not.toBe("valid");
});

it("drains concurrent checks on cancellation without committing prepared listings",async()=>{
  const controller = new AbortController(); const started = deferred(); const release = deferred(); let active=0;
  const dependencies = {resolve:async()=>["8.8.8.8"],head:async()=>{
    active++; if(active===4)started.resolve(); await release.promise; active--; return {status:200};
  }};
  const pending = expect(ingestSource({database,adapter:adapter(events(Array.from({length:5},(_,i)=>listing(`cancel-${i}`)))),
    policy,destinationDependencies:dependencies,destinationCheckConcurrency:4,baseRevision:0,
    request:{runId:"parallel-cancel",mode:"manual",checkpoint:null,signal:controller.signal}})).rejects.toThrow("Source ingestion cancelled");
  await started.promise; controller.abort(); release.resolve(); await pending;
  expect(active).toBe(0); expect((await canonical()).listings).toEqual([]);
});
