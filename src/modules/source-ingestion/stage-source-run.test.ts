import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql, type Kysely } from "kysely";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { runMigrations } from "../../server/commands/migrate.js";
import { createDatabase, type DatabaseSchema } from "../../server/database.js";
import { startIsolatedPostgis, type IsolatedDatabase } from "../../test/postgis-harness.js";
import type { CollectionEvent, CollectionRequest, SourceAdapter } from "./adapter.js";
import { abortStagedSourceRun, stageSourceRun } from "./stage-source-run.js";
import { LbaExportAdapter } from "./lba-export-adapter.js";
import { attestedLbaExport, lbaJobRecord } from "../../test/lba-export-fixture.js";

let isolated: IsolatedDatabase;
let database: Kysely<DatabaseSchema>;
let backupDir: string;
const sourceKey = "france-travail";
const terms = "test-approved-terms-v1";
const policy = {
  permittedApplicationHostnames: ["francetravail.fr"], permittedOriginalHostnames: ["francetravail.fr"],
  applicationUrlRules: [{ hostname: "francetravail.fr", path: /^\/apply\/[a-z0-9-]+$/ }],
  originalUrlRules: [{ hostname: "francetravail.fr", path: /^\/jobs\/[a-z0-9-]+$/,
    query: { token: /^[a-z0-9-]+$/ } }],
};
const observation = (id: string): CollectionEvent => ({ kind: "observation", observation: {
  kind: "listing", sourceListingId: id,
  values: {
    title: "Job contact person@example.org", description: "PRIVATE_DESCRIPTION https://evil.example/?token=secret-value", employerName: null,
    publishedAt: null, updatedAt: null, expiresAt: null,
    originalUrl: `https://francetravail.fr/jobs/${id}?token=secret-value`, applicationUrls: [
      `https://francetravail.fr/apply/${id}`, "https://evil.example/?token=secret-value"],
    contractCode: null, occupationCodes: [], workLocationMode: "on-site",
    location: { label: null, communeCode: null, postalCode: null,
      latitude: null, longitude: null, precision: "unknown" }, upstreamPublisher: null,
    ...{ rawSecret: "unapproved raw payload field" },
  },
} });
const manifest = (count: number): CollectionEvent => ({ kind: "manifest", manifest: {
  scope: "incremental", complete: false, expectedPartitions: ["page-1"],
  completedPartitions: ["page-1"], observedCount: count, sourceUpdatedAt: null,
  proposedCheckpoint: "2026-01-02T00:00:00.000Z",
} });
const adapter = (events: () => AsyncIterable<CollectionEvent>): SourceAdapter => ({
  sourceKey, collect: events,
});
const run = (source: SourceAdapter, runId = "run-one", signal?: AbortSignal) =>
  stageSourceRun({ database, adapter: source, policy, acceptedTermsVersion: terms,
    request: { runId, mode: "manual", checkpoint: null, signal }, baseRevision: 0 });
const stream = async function* (count: number): AsyncIterable<CollectionEvent> {
  for (let i = 0; i < count; i++) yield observation(`job-${i}`);
  yield manifest(count);
};

beforeAll(async () => {
  isolated = await startIsolatedPostgis();
  backupDir = await mkdtemp(join(tmpdir(), "source-staging-"));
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
  await sql`truncate source_sync_state, ingestion_run cascade`.execute(database);
  await database.updateTable("source_registry").set({ permission_status: "approved", terms_version: terms })
    .where("source_key", "=", sourceKey).execute();
});

it("denies revoked or invalid registry before invoking collect", async () => {
  let calls = 0;
  const source = adapter(() => { calls++; return stream(0); });
  await database.updateTable("source_registry").set({ permission_status: "revoked" })
    .where("source_key", "=", sourceKey).execute();
  await expect(run(source)).rejects.toThrow("Source ingestion denied: not-approved");
  await database.updateTable("source_registry").set({ permission_status: "approved", terms_version: " " })
    .where("source_key", "=", sourceKey).execute();
  await expect(run(source)).rejects.toThrow("Source ingestion denied: invalid-registry");
  expect(calls).toBe(0);
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toEqual([]);
});

it("stages without acceptance and ignores changed informational terms", async () => {
  await database.updateTable("source_registry").set({ terms_version: "owner-confirmed-at-runtime" })
    .where("source_key", "=", sourceKey).execute();
  const result = await stageSourceRun({ database, policy, baseRevision: 0,
    request: { runId: "no-acceptance", mode: "manual", checkpoint: null },
    adapter: adapter(async function* () {
      await database.updateTable("source_registry").set({ terms_version: "new terms metadata" })
        .where("source_key", "=", sourceKey).execute();
      await database.updateTable("source_staging_run").set({ terms_version: "unknown",
        accepted_terms_version: "old-version" }).where("source_key", "=", sourceKey).execute();
      yield manifest(0);
    }),
  });
  expect(result.status).toBe("staged");
});

it("ignores blank and mismatched acceptance metadata with placeholder terms", async () => {
  await database.updateTable("source_registry").set({ terms_version: "pending" })
    .where("source_key", "=", sourceKey).execute();
  for (const [index, acceptedTermsVersion] of [" ", "old terms version"].entries()) {
    await expect(stageSourceRun({ database, policy, baseRevision: 0, acceptedTermsVersion,
      request: { runId: `metadata-${index}`, mode: "manual", checkpoint: null },
      adapter: adapter(() => stream(0)),
    })).resolves.toMatchObject({ status: "staged" });
  }
});

it("persists bounded prepared rows in batches without raw URL or canonical writes", async () => {
  const result = await run(adapter(() => stream(405)));
  expect(result).toMatchObject({ observationCount: 405, status: "staged", sourceKey });
  const rows = await database.selectFrom("source_staging_observation").selectAll()
    .orderBy("ordinal").execute();
  expect(rows).toHaveLength(405);
  expect(rows.map((row) => row.ordinal)).toEqual(Array.from({ length: 405 }, (_, index) => index));
  expect(JSON.stringify(rows)).not.toContain("evil.example");
  expect(JSON.stringify(rows)).not.toContain("secret-value");
  expect(JSON.stringify(rows)).not.toContain("unapproved raw payload field");
  expect(JSON.stringify(rows)).not.toContain("PRIVATE_DESCRIPTION");
  expect(JSON.stringify(rows)).not.toContain("person@example.org");
  expect(JSON.stringify(rows)).not.toContain("francetravail.fr/jobs/");
  expect(rows[0]?.prepared).toMatchObject({ kind: "listing", sourceListingId: "job-0",
    contentHash: expect.any(String), safety: { status: "suppression-needed" } });
  const runRow = await database.selectFrom("ingestion_run").selectAll().executeTakeFirstOrThrow();
  expect(runRow).toMatchObject({ status: "staged", proposed_checkpoint: null, completed_at: null });
  expect(await database.selectFrom("source_sync_state").selectAll().execute()).toEqual([]);
  expect(await database.selectFrom("job_listing").selectAll().execute()).toEqual([]);
  expect(await database.selectFrom("change_log").selectAll().execute()).toEqual([]);
  await expect(run(adapter(() => stream(1)))).rejects.toThrow("Source staging run replay conflict");
  expect(await abortStagedSourceRun(database, sourceKey, result.runId)).toBe(true);
  expect(await abortStagedSourceRun(database, sourceKey, result.runId)).toBe(false);
  expect(await database.selectFrom("source_staging_observation").selectAll().execute()).toEqual([]);
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toEqual([]);
});

it("stages real attested LBA composite identity with publisher spaces and no payload or canonical writes", async () => {
  await database.updateTable("source_registry").set({ permission_status: "approved",
    permitted_domains: "labonnealternance.apprentissage.beta.gouv.fr, jobs.example.org" })
    .where("source_key", "=", "la-bonne-alternance").execute();
  const result = await stageSourceRun({ database, baseRevision: 0,
    adapter: new LbaExportAdapter(async (signal) => attestedLbaExport([lbaJobRecord()], "2026-01-02T00:00:00Z", signal),
      () => new Date("2026-01-02T12:00:00Z")),
    request: { runId: "lba-spaces", mode: "manual", checkpoint: null },
    policy: { permittedApplicationHostnames: ["jobs.example.org"], permittedOriginalHostnames: [],
      applicationUrlRules: [{ hostname: "jobs.example.org", path: /^\/apply\/[a-z0-9-]+$/ }] },
  });
  expect(result).toMatchObject({ status: "staged", observationCount: 1 });
  const rows = await database.selectFrom("source_staging_observation").selectAll().execute();
  expect(rows[0]?.prepared).toEqual({ kind: "listing", sourceListingId: '["Partner X","posted"]',
    contentHash: expect.any(String), safety: { status: "pending-active-checks" } });
  expect(JSON.stringify(rows)).not.toMatch(/private-contact|private-secret|jobs\.example|Synthetic apprentice/);
  expect(await database.selectFrom("job_listing").selectAll().execute()).toEqual([]);
  expect(await database.selectFrom("source_sync_state").selectAll().execute()).toEqual([]);
  expect(await database.selectFrom("change_log").selectAll().execute()).toEqual([]);
});

it("enforces database caps on observation count, bytes and each prepared row", async () => {
  const staged = await run(adapter(() => stream(0)));
  await expect(database.updateTable("source_staging_run").set({ observation_count: 250_001 })
    .where("run_id", "=", staged.runId).execute()).rejects.toThrow();
  await expect(database.updateTable("source_staging_run").set({ observation_bytes: 256 * 1024 * 1024 + 1 })
    .where("run_id", "=", staged.runId).execute()).rejects.toThrow();
  await expect(database.insertInto("source_staging_observation").values({
    run_id: staged.runId, ordinal: 0, prepared: JSON.stringify({ text: "x".repeat(512 * 1024) }),
  }).execute()).rejects.toThrow();
  expect(await database.selectFrom("source_staging_observation").selectAll().execute()).toEqual([]);
});

it("rolls back flushed batches on invalid manifest, adapter failure and cancellation", async () => {
  await expect(run(adapter(async function* () {
    for await (const event of stream(205)) yield event.kind === "manifest" ? manifest(204) : event;
  }))).rejects.toThrow("matching terminal manifest");
  await expect(run(adapter(async function* () {
    yield* stream(205);
    throw new Error("adapter failed after manifest");
  }), "adapter-failure")).rejects.toThrow("adapter failed after manifest");
  const abort = new AbortController();
  await expect(run(adapter(async function* () {
    for (let i = 0; i < 205; i++) yield observation(`job-${i}`);
    abort.abort();
    yield manifest(205);
  }), "cancelled", abort.signal)).rejects.toThrow("Source staging aborted");
  expect(await database.selectFrom("source_staging_run").selectAll().execute()).toEqual([]);
  expect(await database.selectFrom("source_staging_observation").selectAll().execute()).toEqual([]);
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toEqual([]);
});

it("rejects missing and conflicting Source identities before durable staging", async () => {
  await expect(run(adapter(async function* () {
    yield { kind: "observation", observation: { kind: "deleted", sourceListingId: "" } };
    yield manifest(1);
  }), "missing-id")).rejects.toThrow("Invalid source observation identity");
  await expect(run(adapter(async function* () {
    yield observation("same");
    yield { kind: "observation", observation: { kind: "deleted", sourceListingId: "same" } };
    yield manifest(2);
  }), "contradictory-id")).rejects.toThrow("Conflicting observations for one Source identity");
  await expect(run(adapter(async function* () {
    yield { kind: "observation", observation: { kind: "rejected",
      sourceListingId: "https://francetravail.fr/jobs/job-0?token=secret-value", code: "unsupported-value" } };
    yield manifest(1);
  }), "url-bearing-id")).rejects.toThrow("Unsafe source observation identity");
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toEqual([]);
});

it("enforces event caps and strict bounded manifest without persisting failed runs", async () => {
  await expect(run(adapter(async function* () {
    yield { kind: "diagnostic", diagnostic: { code: "retry", attempt: 1 } } as CollectionEvent;
    yield { kind: "manifest", manifest: { ...(manifest(0) as Extract<CollectionEvent, { kind: "manifest" }>).manifest,
      proposedCheckpoint: "https://evil.example/?token=secret" } };
  }))).rejects.toThrow("Invalid source manifest");
  await expect(run(adapter(async function* () {
    for (let i = 0; i < 1_025; i++) yield { kind: "diagnostic", diagnostic: { code: "retry", attempt: 1 } } as CollectionEvent;
  }), "many-diagnostics")).rejects.toThrow("Invalid or excessive source diagnostics");
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toEqual([]);
});


it("releases registry lock during stalled collection, then denies revoked permission", async () => {
  let resume!: () => void;
  let stalled!: () => void;
  const waiting = new Promise<void>((resolve) => { resume = resolve; });
  const reached = new Promise<void>((resolve) => { stalled = resolve; });
  const staging = run(adapter(async function* () {
    for (let i = 0; i < 205; i++) yield observation(`job-${i}`);
    stalled();
    await waiting;
    yield manifest(205);
  }), "stalled-revocation");
  try {
    await reached;
    expect(await database.selectFrom("source_staging_observation").select("ordinal").execute()).toHaveLength(200);
    await Promise.race([
      database.updateTable("source_registry").set({ permission_status: "revoked" })
        .where("source_key", "=", sourceKey).execute(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Registry update blocked by collection")), 2_000)),
    ]);
    await expect(run(adapter(() => stream(0)), "stalled-revocation")).rejects
      .toThrow("Source ingestion denied: not-approved");
  } finally {
    resume();
  }
  await expect(staging).rejects.toThrow("Source ingestion denied: not-approved");
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toEqual([]);
  expect(await database.selectFrom("source_staging_observation").selectAll().execute()).toEqual([]);
  expect(await database.selectFrom("source_sync_state").selectAll().execute()).toEqual([]);
  expect(await database.selectFrom("job_listing").selectAll().execute()).toEqual([]);
});

it("rejects concurrent replay while stalled and stale sync state before manifest write", async () => {
  let resume!: () => void;
  let stalled!: () => void;
  const waiting = new Promise<void>((resolve) => { resume = resolve; });
  const reached = new Promise<void>((resolve) => { stalled = resolve; });
  const staging = run(adapter(async function* () {
    yield observation("job-0");
    stalled();
    await waiting;
    yield manifest(1);
  }), "concurrent-replay");
  try {
    await reached;
    let calls = 0;
    await expect(run(adapter(() => { calls++; return stream(0); }), "concurrent-replay"))
      .rejects.toThrow("Source staging run replay conflict");
    expect(calls).toBe(0);
    await database.insertInto("source_sync_state").values({
      source_key: sourceKey, checkpoint: null, revision: 1,
    }).execute();
  } finally {
    resume();
  }
  await expect(staging).rejects.toThrow("Stale source checkpoint or revision");
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toEqual([]);
  expect(await database.selectFrom("source_staging_observation").selectAll().execute()).toEqual([]);
});

it("rejects secret-like checkpoints before persistence, including encoded URLs", async () => {
  for (const value of ["secret=private", "https%3A%2F%2Fevil.example%2F%3Ftoken%3Dprivate"]) {
    await expect(stageSourceRun({ database, adapter: adapter(() => stream(0)), policy,
      acceptedTermsVersion: terms, request: { runId: "invalid-checkpoint", mode: "manual", checkpoint: value },
      baseRevision: 0 })).rejects.toThrow("Invalid source staging request");
    await expect(run(adapter(async function* () {
      yield { kind: "manifest", manifest: {
        ...(manifest(0) as Extract<CollectionEvent, { kind: "manifest" }>).manifest,
        proposedCheckpoint: value,
      } };
    }), "invalid-manifest-checkpoint")).rejects.toThrow("Invalid source manifest");
  }
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toEqual([]);
});

it("rejects complete manifests containing rejected or duplicate identities", async () => {
  const complete = (count: number): CollectionEvent => ({ kind: "manifest", manifest: {
    ...(manifest(count) as Extract<CollectionEvent, { kind: "manifest" }>).manifest,
    scope: "complete", complete: true,
  } });
  await expect(run(adapter(async function* () {
    yield { kind: "observation", observation: { kind: "rejected",
      sourceListingId: "identified-rejection", code: "unsupported-value" } };
    yield complete(1);
  }), "complete-rejection")).rejects.toThrow("Invalid source manifest partitions");
  await expect(run(adapter(async function* () {
    yield observation("same");
    yield observation("same");
    yield complete(2);
  }), "complete-duplicate")).rejects.toThrow("Invalid source manifest partitions");
  await expect(run(adapter(async function* () {
    yield observation("single");
    yield { kind: "manifest", manifest: {
      ...(complete(1) as Extract<CollectionEvent, { kind: "manifest" }>).manifest,
      scope: "incremental",
    } };
  }), "incremental-complete")).rejects.toThrow("Invalid source manifest partitions");
  expect(await database.selectFrom("ingestion_run").selectAll().execute()).toEqual([]);
});
