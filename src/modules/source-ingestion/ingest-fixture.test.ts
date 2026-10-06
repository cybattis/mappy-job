import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql, type Kysely } from "kysely";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createDatabase, type DatabaseSchema } from "../../server/database.js";
import { runMigrations } from "../../server/commands/migrate.js";
import { startIsolatedPostgis, type IsolatedDatabase } from "../../test/postgis-harness.js";
import type { Observation, ListingValues } from "./adapter.js";
import { FixtureAdapter, type FixtureBatch } from "./fixture-adapter.js";
import type { PreparationPolicy } from "./prepare-observation.js";
import { ingestFixture } from "./ingest-fixture.js";

let isolated: IsolatedDatabase;
let database: Kysely<DatabaseSchema>;
let backupDir: string;
const policy: PreparationPolicy = {
  permittedApplicationHostnames: ["jobs.example.org"],
  permittedOriginalHostnames: ["jobs.example.org"],
  applicationUrlRules: [{ hostname: "jobs.example.org", path: /^\/apply\/[a-z0-9-]+$/ }],
  originalUrlRules: [{ hostname: "jobs.example.org", path: /^\/listing\/[a-z0-9-]+$/ }],
};
const listing = (id: string, overrides: Partial<ListingValues> = {}): Observation => ({
  kind: "listing", sourceListingId: id, values: {
    title: "Synthetic engineer", description: "Synthetic fixture description", employerName: "Fixture employer",
    publishedAt: "2026-01-01T12:00:00+01:00", updatedAt: null, expiresAt: null,
    originalUrl: `https://jobs.example.org/listing/${id}`,
    applicationUrls: [`https://jobs.example.org/apply/${id}`], contractCode: null,
    occupationCodes: [], workLocationMode: "on-site",
    location: { label: "Paris", communeCode: "75056", postalCode: "75001",
      latitude: 48.8566, longitude: 2.3522, precision: "commune" },
    upstreamPublisher: { name: "Synthetic publisher", listingId: `upstream-${id}` }, ...overrides,
  },
});
const batch = (observations: readonly Observation[], overrides: Partial<FixtureBatch["manifest"]> = {}): FixtureBatch => ({
  previousCheckpoint: null, observations, manifest: {
    scope: "complete", complete: true, expectedPartitions: ["fixture"], completedPartitions: ["fixture"],
    sourceUpdatedAt: "2026-01-02T00:00:00Z", proposedCheckpoint: "one", ...overrides,
  },
});
const ingest = (adapter: FixtureAdapter, options: {
  runId?: string; checkpoint?: string | null; baseRevision?: number;
  mode?: "manual" | "dry-run" | "backfill"; approvedBackfillWithdrawals?: boolean;
  signal?: AbortSignal;
} = {}) => ingestFixture({ database, adapter, policy, acceptedTermsVersion: "fixture-only-v1",
  request: { runId: options.runId ?? "run-one", checkpoint: options.checkpoint ?? null,
    mode: options.mode ?? "manual", signal: options.signal },
  baseRevision: options.baseRevision ?? 0, approvedBackfillWithdrawals: options.approvedBackfillWithdrawals,
});

const deferred = () => {
  let resolve = () => {};
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
};
const snapshot = async () => ({
  registry: await database.selectFrom("source_registry").selectAll().orderBy("source_key").execute(),
  state: await database.selectFrom("source_sync_state").selectAll().orderBy("source_key").execute(),
  runs: await database.selectFrom("ingestion_run").selectAll().orderBy("id").execute(),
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
  backupDir = await mkdtemp(join(tmpdir(), "fixture-ingestion-"));
  await runMigrations(isolated.connectionString, backupDir, {
    create: isolated.createBackup, verify: isolated.verifyBackup,
  });
  database = createDatabase(isolated.connectionString);
}, 60_000);
afterAll(async () => {
  await database?.destroy();
  await isolated?.stop();
  if (backupDir) await rm(backupDir, { recursive: true, force: true });
});
beforeEach(async () => {
  await sql`truncate source_sync_state, ingestion_run, job_listing, employment_opportunity cascade`.execute(database);
  await database.deleteFrom("source_registry").where("source_key", "=", "fixture").execute();
  await database.insertInto("source_registry").values({
    source_key: "fixture", display_name: "Offline synthetic fixture", permission_status: "offline-fixture",
    terms_version: "fixture-only-v1", allowed_operations: "offline fixture collection",
    permitted_domains: "jobs.example.org", cadence: "explicit offline runs only",
    retention_policy: "approved fixture fields; minimal tombstones 90 days", attribution: "Synthetic fixture",
  }).execute();
});

it("replays committed run before checking stale checkpoint, rejects conflicting run identity", async () => {
  const first = await ingest(new FixtureAdapter([batch([listing("one")])]));
  const before = await database.selectFrom("change_log").selectAll().execute();
  const replay = await ingest(new FixtureAdapter([]));
  expect(replay).toEqual({ ...first, replayed: true });
  expect(await database.selectFrom("change_log").selectAll().execute()).toEqual(before);
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toHaveLength(1);
  await expect(ingest(new FixtureAdapter([]), { checkpoint: "one", baseRevision: 1 }))
    .rejects.toThrow("Conflicting fixture run reuse");
  await expect(ingest(new FixtureAdapter([]), { mode: "backfill" }))
    .rejects.toThrow("Conflicting fixture run reuse");
  await expect(ingest(new FixtureAdapter([]), { checkpoint: "" }))
    .rejects.toThrow("Conflicting fixture run reuse");
  await expect(ingest(new FixtureAdapter([]), { baseRevision: 1 }))
    .rejects.toThrow("Conflicting fixture run reuse");
  await expect(ingest(new FixtureAdapter([]), { runId: "stale-revision", checkpoint: "one" }))
    .rejects.toThrow("Stale fixture checkpoint or revision");
  await expect(ingest(new FixtureAdapter([]), { runId: "run-two" }))
    .rejects.toThrow("Stale fixture checkpoint or revision");
});

it("keeps stable IDs and only seen bookkeeping for equal content, updates changed prepared content", async () => {
  await ingest(new FixtureAdapter([batch([listing("one")])]));
  const initial = await database.selectFrom("job_listing").selectAll().executeTakeFirstOrThrow();
  const membership = await database.selectFrom("opportunity_membership").selectAll().executeTakeFirstOrThrow();
  const equal = await ingest(new FixtureAdapter([{ ...batch([listing("one")], { scope: "incremental", proposedCheckpoint: null }), previousCheckpoint: "one" }]),
    { runId: "equal", checkpoint: "one", baseRevision: 1 });
  expect(equal.counts.updated).toBe(0);
  expect(equal).toMatchObject({ checkpoint: "one", revision: 2 });
  expect(await database.selectFrom("change_log").selectAll().execute()).toHaveLength(1);
  const changed = await ingest(new FixtureAdapter([{ ...batch([listing("one", { title: "Changed title" })], { scope: "incremental", proposedCheckpoint: "two" }), previousCheckpoint: "one" }]),
    { runId: "changed", checkpoint: "one", baseRevision: 2 });
  expect(changed.counts.updated).toBe(1);
  const row = await database.selectFrom("job_listing").selectAll().executeTakeFirstOrThrow();
  expect(row.id).toBe(initial.id);
  expect(row.deduplication_fingerprint).toBe(initial.deduplication_fingerprint);
  expect(row.original_values).toMatchObject({ title: "Changed title" });
  expect(await database.selectFrom("opportunity_membership").selectAll().executeTakeFirstOrThrow()).toEqual(membership);
  expect(await database.selectFrom("employment_opportunity").selectAll().execute()).toHaveLength(1);
});

it("keeps known rejected listing seen, withdraws only absent listings, then reinstates stable IDs", async () => {
  await ingest(new FixtureAdapter([batch([listing("one"), listing("two")])]));
  const initial = await database.selectFrom("job_listing").selectAll().orderBy("source_listing_id").execute();
  const membership = await database.selectFrom("opportunity_membership").selectAll().orderBy("job_listing_id").execute();
  const result = await ingest(new FixtureAdapter([{ ...batch([{ kind: "rejected", sourceListingId: "one", code: "invalid-record" }], { proposedCheckpoint: "two" }), previousCheckpoint: "one" }]),
    { runId: "reconcile", checkpoint: "one", baseRevision: 1 });
  expect(result).toMatchObject({ complete: true, counts: { fetched: 1, accepted: 0, quarantined: 1, withdrawn: 1 } });
  const rows = await database.selectFrom("job_listing").selectAll().orderBy("source_listing_id").execute();
  expect(rows[0]).toEqual(initial[0]);
  expect(rows[1]).toMatchObject({ id: initial[1]?.id, lifecycle: "withdrawn", original_values: null,
    normalized_values: null, normalization_metadata: {}, content_hash: null, published_at: null, expires_at: null,
    upstream_publisher_name: "Synthetic publisher", upstream_listing_id: "upstream-two",
    deduplication_fingerprint: initial[1]?.deduplication_fingerprint });
  expect(rows[1]?.withdrawn_at).toBeInstanceOf(Date);
  expect((rows[1]?.purge_after?.getTime() ?? 0) - (rows[1]?.withdrawn_at?.getTime() ?? 0)).toBe(90 * 86_400_000);
  expect(await database.selectFrom("application_destination").select("job_listing_id").execute())
    .toEqual([{ job_listing_id: initial[0]?.id }]);
  expect(await database.selectFrom("location_claim").select("job_listing_id").execute())
    .toEqual([{ job_listing_id: initial[0]?.id }]);
  await ingest(new FixtureAdapter([{ ...batch([listing("one"), listing("two")], { proposedCheckpoint: "three" }), previousCheckpoint: "two" }]),
    { runId: "reinstate", checkpoint: "two", baseRevision: 2 });
  expect(await database.selectFrom("opportunity_membership").selectAll().orderBy("job_listing_id").execute()).toEqual(membership);
  expect(await database.selectFrom("job_listing").select(["id", "lifecycle"]).orderBy("source_listing_id").execute())
    .toEqual(initial.map((row) => ({ id: row.id, lifecycle: "suppressed" })));
  expect(await database.selectFrom("employment_opportunity").selectAll().execute()).toHaveLength(2);
});

it("dry-run stages diff without writing runs, observations, children, checkpoints or withdrawals", async () => {
  await ingest(new FixtureAdapter([batch([listing("one"), listing("two")])]));
  const before = await snapshot();
  const result = await ingest(new FixtureAdapter([{ ...batch([listing("one", { title: "Dry change" }), listing("three")], { proposedCheckpoint: "two" }), previousCheckpoint: "one" }]),
    { runId: "dry", checkpoint: "one", baseRevision: 1, mode: "dry-run" });
  expect(result).toMatchObject({ runId: null, status: "dry-run", complete: true, checkpoint: "one", revision: 1,
    counts: { fetched: 2, accepted: 2, updated: 2, withdrawn: 1 } });
  expect(await snapshot()).toEqual(before);
});

it("unknown-ID rejection makes run incomplete but valid rows upsert and explicit deletions preserve prior state", async () => {
  await ingest(new FixtureAdapter([batch([listing("one"), listing("two")])]));
  const before = await database.selectFrom("job_listing").selectAll().orderBy("source_listing_id").execute();
  const state = await database.selectFrom("source_sync_state").selectAll().execute();
  const result = await ingest(new FixtureAdapter([{ ...batch([
    listing("three"), { kind: "deleted", sourceListingId: "one" },
    { kind: "rejected", sourceListingId: null, code: "invalid-record" },
  ], { proposedCheckpoint: "two" }), previousCheckpoint: "one" }]),
    { runId: "partial", checkpoint: "one", baseRevision: 1 });
  expect(result).toMatchObject({ complete: false, status: "incomplete", checkpoint: "one", revision: 1,
    counts: { fetched: 3, accepted: 1, quarantined: 1, updated: 1, withdrawn: 0 } });
  expect(await database.selectFrom("source_sync_state").selectAll().execute()).toEqual(state);
  expect(await database.selectFrom("job_listing").selectAll().where("source_listing_id", "in", ["one", "two"]).orderBy("source_listing_id").execute()).toEqual(before);
  expect(await database.selectFrom("listing_observation").select("outcome").where("run_id", "=", result.runId!).orderBy("ordinal").execute())
    .toEqual([{ outcome: "accepted" }, { outcome: "deleted" }, { outcome: "rejected" }]);
  expect(await ingest(new FixtureAdapter([]), { runId: "partial", checkpoint: "one", baseRevision: 1 }))
    .toEqual({ ...result, replayed: true });
});

it("incomplete partition evidence never deletes, complete incremental deletes only explicit known IDs", async () => {
  await ingest(new FixtureAdapter([batch([listing("one"), listing("two")])]));
  const before = await database.selectFrom("job_listing").selectAll().orderBy("id").execute();
  const partial = await ingest(new FixtureAdapter([{ ...batch([{ kind: "deleted", sourceListingId: "one" }], {
    scope: "incremental", complete: false, completedPartitions: [], proposedCheckpoint: "two",
  }), previousCheckpoint: "one" }]), { runId: "incomplete-delete", checkpoint: "one", baseRevision: 1 });
  expect(partial).toMatchObject({ status: "incomplete", checkpoint: "one", revision: 1, counts: { withdrawn: 0 } });
  expect(await database.selectFrom("job_listing").selectAll().orderBy("id").execute()).toEqual(before);
  const complete = await ingest(new FixtureAdapter([{ ...batch([
    { kind: "deleted", sourceListingId: "one" }, { kind: "deleted", sourceListingId: "unknown" },
  ], { scope: "incremental", proposedCheckpoint: "two" }), previousCheckpoint: "one" }]),
    { runId: "complete-delete", checkpoint: "one", baseRevision: 1 });
  expect(complete).toMatchObject({ checkpoint: "two", revision: 2, counts: { fetched: 2, withdrawn: 1 } });
  expect(await database.selectFrom("job_listing").select(["source_listing_id", "lifecycle"]).orderBy("source_listing_id").execute())
    .toEqual([{ source_listing_id: "one", lifecycle: "withdrawn" }, { source_listing_id: "two", lifecycle: "suppressed" }]);
  expect((await database.selectFrom("ingestion_run").select("withdrawn_count").where("id", "=", complete.runId!).executeTakeFirstOrThrow()).withdrawn_count).toBe(1);
});

it("conflicting duplicates cannot commit even when unsafe URL redaction leaves identical approved originals", async () => {
  const before = await snapshot();
  await expect(ingest(new FixtureAdapter([batch([
    listing("one", { originalUrl: null, applicationUrls: [] }),
    listing("one", { originalUrl: null, applicationUrls: ["https://evil.invalid/apply?token=private"] }),
  ])]))).rejects.toThrow("Conflicting observations for one Source identity");
  expect(await snapshot()).toEqual(before);
});

it("unsafe destination immediately suppresses existing listing on incomplete commit, stores no tokenized URLs", async () => {
  await ingest(new FixtureAdapter([batch([listing("one")])]));
  await database.updateTable("job_listing").set({ lifecycle: "available", suppression_reason: null }).execute();
  const previous = await database.selectFrom("job_listing").selectAll().executeTakeFirstOrThrow();
  const result = await ingest(new FixtureAdapter([{ ...batch([listing("one", {
    originalUrl: "https://jobs.example.org/listing/one?token=private-original",
    applicationUrls: ["https://jobs.example.org/apply/one?token=private-application"],
    description: "Text https://evil.invalid/?token=private-body", publishedAt: "unknown",
  })], { complete: false, completedPartitions: [], proposedCheckpoint: "two" }), previousCheckpoint: "one" }]),
    { runId: "unsafe", checkpoint: "one", baseRevision: 1 });
  expect(result).toMatchObject({ status: "incomplete", checkpoint: "one", revision: 1, counts: { accepted: 1, updated: 1 } });
  const row = await database.selectFrom("job_listing").selectAll().executeTakeFirstOrThrow();
  expect(row).toMatchObject({ id: previous.id, lifecycle: "suppressed", suppression_reason: "unsafe-destination", published_at: null });
  expect(row.original_values).toMatchObject({ originalUrl: null, applicationUrls: [], description: "Text [URL]", publishedAt: "unknown" });
  expect(await database.selectFrom("application_destination").selectAll().execute()).toEqual([]);
  const persisted = JSON.stringify(await snapshot());
  expect(persisted).not.toContain("private-original");
  expect(persisted).not.toContain("private-application");
  expect(persisted).not.toContain("private-body");
});

it("consumes entire Adapter stream before canonical writes and rolls back adapter failures with sanitized error", async () => {
  const adapter = new FixtureAdapter([]);
  const before = await snapshot();
  let streamEnded = false;
  const writes: { kind: string; afterEof: boolean }[] = [];
  const observedDatabase = database.withPlugin({
    transformQuery(args) {
      if (["InsertQueryNode", "UpdateQueryNode", "DeleteQueryNode"].includes(args.node.kind)) {
        writes.push({ kind: args.node.kind, afterEof: streamEnded });
      }
      return args.node;
    },
    async transformResult(args) { return args.result; },
  });
  const observedIngest = (fixture: FixtureAdapter, runId: string) => ingestFixture({ database: observedDatabase, adapter: fixture,
    policy, acceptedTermsVersion: "fixture-only-v1", baseRevision: 0,
    request: { runId, mode: "manual", checkpoint: null },
  });
  vi.spyOn(adapter, "collect").mockImplementation(async function* () {
    yield { kind: "observation", observation: listing("one") };
    throw new Error("upstream contact secret@example.org https://evil.invalid/?token=secret");
  });
  await expect(observedIngest(adapter, "failed-stream")).rejects.toThrow("Fixture ingestion failed");
  expect(writes).toEqual([]);
  expect(await snapshot()).toEqual(before);
  const success = new FixtureAdapter([batch([listing("one")])]);
  const collect = success.collect.bind(success);
  vi.spyOn(success, "collect").mockImplementation(async function* (request) {
    yield* collect(request);
    streamEnded = true;
  });
  expect(await observedIngest(success, "completed-stream")).toMatchObject({ status: "completed" });
  expect(writes.length).toBeGreaterThan(0);
  expect(writes.every((write) => write.afterEof)).toBe(true);
});

it("invalid protocol and cancellation roll back staged records, run receipt and checkpoint", async () => {
  const before = await snapshot();
  const invalid = new FixtureAdapter([batch([listing("one")], {
    expectedPartitions: ["fixture", "missing"], completedPartitions: ["fixture"],
  })]);
  await expect(ingest(invalid)).rejects.toThrow("Fixture ingestion failed");
  expect(await snapshot()).toEqual(before);
  const duplicateManifest = new FixtureAdapter([batch([listing("one")])]);
  const collect = duplicateManifest.collect.bind(duplicateManifest);
  vi.spyOn(duplicateManifest, "collect").mockImplementation(async function* (request) {
    yield* collect(request);
    yield { kind: "manifest", manifest: { ...batch([]).manifest, observedCount: 1 } };
  });
  await expect(ingest(duplicateManifest)).rejects.toThrow("Fixture ingestion failed");
  expect(await snapshot()).toEqual(before);
  const controller = new AbortController();
  const cancelled = new FixtureAdapter([]);
  vi.spyOn(cancelled, "collect").mockImplementation(async function* () {
    yield { kind: "observation", observation: listing("one") };
    controller.abort("private cancellation text");
    yield { kind: "manifest", manifest: { ...batch([]).manifest, observedCount: 1 } };
  });
  await expect(ingest(cancelled, { signal: controller.signal })).rejects.toThrow("Fixture ingestion cancelled");
  expect(await snapshot()).toEqual(before);
});

it("SQL failure after canonical mutations rolls back listing updates, children, audits, receipt and checkpoint", async () => {
  await ingest(new FixtureAdapter([batch([listing("one")])]));
  const before = await snapshot();
  await sql`alter table job_listing add constraint injected_fixture_failure check (source_listing_id <> 'two')`.execute(database);
  try {
    await expect(ingest(new FixtureAdapter([{ ...batch([listing("one", { title: "Must roll back" }), listing("two")],
      { proposedCheckpoint: "two" }), previousCheckpoint: "one" }]),
      { runId: "sql-failure", checkpoint: "one", baseRevision: 1 })).rejects.toThrow("Fixture ingestion failed");
    expect(await snapshot()).toEqual(before);
  } finally {
    await sql`alter table job_listing drop constraint injected_fixture_failure`.execute(database);
  }
});

it("Source-exclusive NOWAIT lock rejects second connection before collecting", async () => {
  const secondDatabase = createDatabase(isolated.connectionString);
  const started = deferred();
  const release = deferred();
  const firstAdapter = new FixtureAdapter([batch([listing("one")])]);
  const collect = firstAdapter.collect.bind(firstAdapter);
  vi.spyOn(firstAdapter, "collect").mockImplementation(async function* (request) {
    started.resolve();
    await release.promise;
    yield* collect(request);
  });
  const secondAdapter = new FixtureAdapter([batch([listing("two")])]);
  const secondCollect = vi.spyOn(secondAdapter, "collect");
  const first = ingest(firstAdapter);
  try {
    await started.promise;
    await expect(ingestFixture({ database: secondDatabase, adapter: secondAdapter, policy,
      acceptedTermsVersion: "fixture-only-v1", baseRevision: 0,
      request: { runId: "concurrent", mode: "manual", checkpoint: null },
    })).rejects.toThrow("Fixture Source busy");
    expect(secondCollect).not.toHaveBeenCalled();
  } finally {
    release.resolve();
    await first;
    await secondDatabase.destroy();
  }
  expect(await database.selectFrom("job_listing").select("source_listing_id").execute()).toEqual([{ source_listing_id: "one" }]);
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toHaveLength(1);
});

it("requires explicit offline fixture registration, operation and synthetic positive URL policy before collect", async () => {
  const adapter = new FixtureAdapter([batch([listing("one")])]);
  const collect = vi.spyOn(adapter, "collect");
  const entry = await database.selectFrom("source_registry").selectAll().where("source_key", "=", "fixture").executeTakeFirstOrThrow();
  await database.deleteFrom("source_registry").where("source_key", "=", "fixture").execute();
  await expect(ingest(adapter)).rejects.toThrow("offline registration required");
  expect(await database.selectFrom("source_registry").selectAll().where("source_key", "=", "fixture").execute()).toEqual([]);
  await database.insertInto("source_registry").values(entry).execute();
  for (const patch of [
    { permission_status: "approved" }, { terms_version: " " },
    { allowed_operations: "authenticated API ingestion" }, { permitted_domains: "api.francetravail.io" },
    { attribution: "" },
  ]) {
    await database.updateTable("source_registry").set(patch).where("source_key", "=", "fixture").execute();
    await expect(ingest(adapter)).rejects.toThrow("Fixture ingestion denied");
    await database.updateTable("source_registry").set(entry).where("source_key", "=", "fixture").execute();
  }
  await expect(ingestFixture({ database, adapter, policy: { ...policy, applicationUrlRules: undefined },
    baseRevision: 0, acceptedTermsVersion: "fixture-only-v1", request: { runId: "wrong-policy", mode: "manual", checkpoint: null } }))
    .rejects.toThrow("explicit positive URL rules required");
  await expect(Reflect.apply(ingestFixture, undefined, [{ database, adapter: { sourceKey: "fixture", collect: adapter.collect }, policy,
    baseRevision: 0, acceptedTermsVersion: "fixture-only-v1", request: { runId: "impostor", mode: "manual", checkpoint: null } }]))
    .rejects.toThrow("FixtureAdapter required");
  expect(collect).not.toHaveBeenCalled();
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toEqual([]);
});

it("treats offline terms and optional acceptance as informational", async () => {
  await database.updateTable("source_registry").set({ terms_version: "pending" })
    .where("source_key", "=", "fixture").execute();
  for (const [index, acceptedTermsVersion] of [undefined, "wrong"].entries()) {
    await expect(ingestFixture({ database, adapter: new FixtureAdapter([batch([listing("one")])]),
      policy, baseRevision: 0, acceptedTermsVersion,
      request: { runId: `terms-metadata-${index}`, mode: "dry-run", checkpoint: null },
    })).resolves.toMatchObject({ status: "dry-run", complete: true });
  }
});

it("complete backfill cannot withdraw without explicit approval", async () => {
  await ingest(new FixtureAdapter([batch([listing("one"), listing("two")])]));
  const before = await database.selectFrom("job_listing").selectAll().orderBy("id").execute();
  const unapproved = await ingest(new FixtureAdapter([{ ...batch([], { proposedCheckpoint: "two" }), previousCheckpoint: "one" }]),
    { runId: "backfill", checkpoint: "one", baseRevision: 1, mode: "backfill" });
  expect(unapproved).toMatchObject({ complete: true, checkpoint: "two", revision: 2, counts: { withdrawn: 0 } });
  expect(await database.selectFrom("job_listing").selectAll().orderBy("id").execute()).toEqual(before);
  const approved = await ingest(new FixtureAdapter([{ ...batch([], { proposedCheckpoint: "three" }), previousCheckpoint: "two" }]),
    { runId: "approved-backfill", checkpoint: "two", baseRevision: 2, mode: "backfill", approvedBackfillWithdrawals: true });
  expect(approved).toMatchObject({ checkpoint: "three", revision: 3, counts: { withdrawn: 2 } });
  expect(await database.selectFrom("job_listing").select("lifecycle").execute())
    .toEqual([{ lifecycle: "withdrawn" }, { lifecycle: "withdrawn" }]);
});

it("bounds staging before writes by observation count and approved content bytes", async () => {
  const before = await snapshot();
  await expect(ingest(new FixtureAdapter([batch(Array.from({ length: 1_001 }, () => listing("one")))])))
    .rejects.toThrow("Fixture staging limit exceeded");
  expect(await snapshot()).toEqual(before);
  await expect(ingest(new FixtureAdapter([batch(Array.from({ length: 500 }, (_, index) =>
    listing(`id-${index}`, { description: "x".repeat(32_768) })))])))
    .rejects.toThrow("Fixture staging limit exceeded");
  expect(await snapshot()).toEqual(before);
});

it("preserves Source observation accounting for duplicates and preparation rejections", async () => {
  const result = await ingest(new FixtureAdapter([batch([
    listing("one"), listing("one"), listing("bad", { title: "" }),
    { kind: "rejected", sourceListingId: "known-id", code: "unsupported-value" },
  ])]));
  expect(result).toMatchObject({ complete: true, counts: { fetched: 4, accepted: 2, quarantined: 2, updated: 1, withdrawn: 0 } });
  expect(await database.selectFrom("listing_observation").select(["source_listing_id", "outcome", "reason_code"]).orderBy("ordinal").execute())
    .toEqual([
      { source_listing_id: "one", outcome: "accepted", reason_code: null },
      { source_listing_id: "one", outcome: "accepted", reason_code: null },
      { source_listing_id: "bad", outcome: "rejected", reason_code: "missing-required-field" },
      { source_listing_id: "known-id", outcome: "rejected", reason_code: "unsupported-value" },
    ]);
  expect(await database.selectFrom("job_listing").selectAll().execute()).toHaveLength(1);
  expect(await database.selectFrom("change_log").selectAll().execute()).toHaveLength(1);
});

it("incremental checkpoint progress preserves full-reconciliation freshness timestamps", async () => {
  await ingest(new FixtureAdapter([batch([listing("one")])]));
  const before = await database.selectFrom("source_sync_state").selectAll().executeTakeFirstOrThrow();
  await ingest(new FixtureAdapter([{ ...batch([listing("one")], {
    scope: "incremental", proposedCheckpoint: "two", sourceUpdatedAt: "2026-02-01T00:00:00Z",
  }), previousCheckpoint: "one" }]), { runId: "incremental", checkpoint: "one", baseRevision: 1 });
  expect(await database.selectFrom("source_sync_state").selectAll().executeTakeFirstOrThrow())
    .toEqual({ ...before, checkpoint: "two", revision: 2 });
});

it("opportunity publication history survives approved Source date correction, withdrawal and reinstatement", async () => {
  await ingest(new FixtureAdapter([batch([listing("one")])]));
  const opportunity = await database.selectFrom("employment_opportunity").selectAll().executeTakeFirstOrThrow();
  await ingest(new FixtureAdapter([{ ...batch([listing("one", { publishedAt: "2025-12-01T00:00:00Z" })], { proposedCheckpoint: null }), previousCheckpoint: "one" }]),
    { runId: "correct-publication", checkpoint: "one", baseRevision: 1 });
  expect((await database.selectFrom("employment_opportunity").selectAll().executeTakeFirstOrThrow()).earliest_published_at?.toISOString())
    .toBe("2025-12-01T00:00:00.000Z");
  await ingest(new FixtureAdapter([{ ...batch([], { proposedCheckpoint: null }), previousCheckpoint: "one" }]),
    { runId: "withdraw-publication", checkpoint: "one", baseRevision: 2 });
  expect((await database.selectFrom("employment_opportunity").selectAll().executeTakeFirstOrThrow()).earliest_published_at?.toISOString()).toBe("2025-12-01T00:00:00.000Z");
  await ingest(new FixtureAdapter([{ ...batch([listing("one")], { proposedCheckpoint: null }), previousCheckpoint: "one" }]),
    { runId: "reinstate-publication", checkpoint: "one", baseRevision: 3 });
  expect(await database.selectFrom("employment_opportunity").selectAll().executeTakeFirstOrThrow()).toEqual({ ...opportunity, earliest_published_at: new Date("2025-12-01T00:00:00.000Z") });
  await ingest(new FixtureAdapter([{ ...batch([listing("one", { publishedAt: "unknown" })], { proposedCheckpoint: null }), previousCheckpoint: "one" }]),
    { runId: "unknown-publication", checkpoint: "one", baseRevision: 4 });
  expect((await database.selectFrom("employment_opportunity").selectAll().executeTakeFirstOrThrow()).earliest_published_at?.toISOString()).toBe("2025-12-01T00:00:00.000Z");
});

it("dry-run report uses one read-only snapshot while concurrent writer commits", async () => {
  await ingest(new FixtureAdapter([batch([listing("one"), listing("two")])]));
  const started = deferred();
  const release = deferred();
  const adapter = new FixtureAdapter([{ ...batch([listing("one")], { proposedCheckpoint: "two" }), previousCheckpoint: "one" }]);
  const collect = adapter.collect.bind(adapter);
  vi.spyOn(adapter, "collect").mockImplementation(async function* (request) {
    started.resolve();
    await release.promise;
    yield* collect(request);
  });
  const dryRun = ingest(adapter, { runId: "snapshot-dry", mode: "dry-run", checkpoint: "one", baseRevision: 1 });
  let result;
  try {
    await started.promise;
    await ingest(new FixtureAdapter([{ ...batch([listing("one", { title: "Concurrent change" })], { proposedCheckpoint: "two" }), previousCheckpoint: "one" }]),
      { runId: "concurrent-writer", checkpoint: "one", baseRevision: 1 });
  } finally {
    release.resolve();
    result = await dryRun;
  }
  expect(result).toMatchObject({ status: "dry-run", checkpoint: "one", revision: 1,
    counts: { fetched: 1, accepted: 1, updated: 0, withdrawn: 1 } });
  expect(await database.selectFrom("ingestion_run").select("run_key").orderBy("run_key").execute())
    .toEqual([{ run_key: "concurrent-writer" }, { run_key: "run-one" }]);
});

it("cancellation after real canonical update rolls back all mutations before commit", async () => {
  await ingest(new FixtureAdapter([batch([listing("one")])]));
  const before = await snapshot();
  const controller = new AbortController();
  let abortAfterQuery = false;
  let observedUpdate = false;
  const observedDatabase = database.withPlugin({
    transformQuery(args) {
      abortAfterQuery = args.node.kind === "UpdateQueryNode";
      return args.node;
    },
    async transformResult(args) {
      if (abortAfterQuery) {
        observedUpdate = true;
        controller.abort("private cancellation reason");
      }
      return args.result;
    },
  });
  await expect(ingestFixture({ database: observedDatabase,
    adapter: new FixtureAdapter([{ ...batch([listing("one", { title: "Cancelled change" }), listing("two")],
      { proposedCheckpoint: "two" }), previousCheckpoint: "one" }]),
    policy, acceptedTermsVersion: "fixture-only-v1", baseRevision: 1,
    request: { runId: "cancel-after-write", checkpoint: "one", mode: "manual", signal: controller.signal },
  })).rejects.toThrow("Fixture ingestion cancelled");
  expect(observedUpdate).toBe(true);
  expect(await snapshot()).toEqual(before);
});

it("rejects invalid calendar or PostgreSQL-incompatible UTC manifest dates before canonical writes", async () => {
  const before = await snapshot();
  const writes: string[] = [];
  const observedDatabase = database.withPlugin({
    transformQuery(args) {
      if (["InsertQueryNode", "UpdateQueryNode", "DeleteQueryNode"].includes(args.node.kind)) writes.push(args.node.kind);
      return args.node;
    },
    async transformResult(args) { return args.result; },
  });
  for (const sourceUpdatedAt of ["2026-02-31T00:00:00Z", "2026-02-29T00:00:00Z",
    "0000-01-01T00:00:00Z", "0001-01-01T00:00:00+01:00", "9999-12-31T23:30:00-01:00"]) {
    await expect(ingestFixture({ database: observedDatabase,
      adapter: new FixtureAdapter([batch([listing("one")], { sourceUpdatedAt })]),
      policy, acceptedTermsVersion: "fixture-only-v1", baseRevision: 0,
      request: { runId: "invalid-manifest-date", checkpoint: null, mode: "manual" },
    })).rejects.toThrow("Invalid fixture manifest");
    expect(writes).toEqual([]);
    expect(await snapshot()).toEqual(before);
  }
  await ingest(new FixtureAdapter([batch([listing("one")], { sourceUpdatedAt: "2400-02-29T00:00:00+01:00" })]));
  expect((await database.selectFrom("source_sync_state").selectAll().executeTakeFirstOrThrow()).source_view_updated_at?.toISOString())
    .toBe("2400-02-28T23:00:00.000Z");
});

it("commits first complete fixture as suppressed listing, opportunity, evidence and checkpoint", async () => {
  const result = await ingest(new FixtureAdapter([batch([listing("one")])]));
  expect(result).toMatchObject({ status: "completed", replayed: false, complete: true,
    counts: { fetched: 1, accepted: 1, quarantined: 0, updated: 1, withdrawn: 0 },
    checkpoint: "one", revision: 1 });
  const row = await database.selectFrom("job_listing").selectAll().executeTakeFirstOrThrow();
  expect(row).toMatchObject({ source_key: "fixture", source_listing_id: "one", lifecycle: "suppressed",
    suppression_reason: "destination-unchecked", transformation_version: "prepare-v2",
    upstream_publisher_name: "Synthetic publisher", upstream_listing_id: "upstream-one" });
  expect(row.published_at?.toISOString()).toBe("2026-01-01T11:00:00.000Z");
  expect(row.original_values).toMatchObject({ title: "Synthetic engineer" });
  expect(row.deduplication_fingerprint).toMatch(/^[0-9a-f]{64}$/);
  const membership = await database.selectFrom("opportunity_membership").selectAll().executeTakeFirstOrThrow();
  expect(membership.job_listing_id).toBe(row.id);
  expect(await database.selectFrom("employment_opportunity").selectAll().execute()).toHaveLength(1);
  expect(await database.selectFrom("application_destination").select("check_status").execute())
    .toEqual([{ check_status: "pending" }]);
  expect(await database.selectFrom("location_claim").select(["precision", "latitude", "longitude"]).execute())
    .toEqual([{ precision: "commune", latitude: 48.85637977, longitude: 2.35248592 }]);
  expect(await database.selectFrom("source_sync_state").select(["checkpoint", "revision"]).execute())
    .toEqual([{ checkpoint: "one", revision: 1 }]);
  expect(await database.selectFrom("listing_observation").select("outcome").execute()).toEqual([{ outcome: "accepted" }]);
});
