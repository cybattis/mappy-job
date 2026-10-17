import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { sql, Migrator } from "kysely";
import { beforeAll, afterAll, beforeEach, expect, it, vi } from "vitest";
import { createDatabase } from "../../server/database.js";
import { AppMigrationProvider } from "../../server/migrations/provider.js";
import { startIsolatedPostgis } from "../../test/postgis-harness.js";
import { createFranceTravailReplay } from "../../test/france-travail-replay.js";
import { synchronizeFranceTravail } from "../source-ingestion/synchronize-france-travail.js";
import {
  refreshListingLifecycle,
  purgeWithdrawnListings,
} from "../source-ingestion/listing-lifecycle.js";
import { createCatalog } from "../catalog/read-catalog.js";
import { createSearch } from "../search/search.js";
import { reviewPossibleDuplicate } from "../grouping/grouping.js";
import { createServer } from "../../server/http/create-server.js";
import {
  applyLocalChange,
  createLocalChanges,
  listLocalChanges,
  reverseLocalChange,
} from "./local-changes.js";
import { verifyBackupRestore } from "../../server/backup.js";
import { createFranceTravailOperations } from "../local-operations/france-travail-operations.js";
import { createSystemOperations } from "../local-operations/system-operations.js";
import { writeOperationalLog } from "../local-operations/operational-log.js";
import { yesterdayFranceTravailWindow } from "../local-operations/france-travail-day.js";
import { loadConfig } from "../../server/config.js";
import {
  withExclusiveMaintenance,
  withSourceLock,
} from "../source-ingestion/source-lock.js";
import { readdir, readFile, writeFile, stat } from "node:fs/promises";
import * as pinnedTransport from "../source-ingestion/pinned-destination-transport.js";
import { createStoredDestinationDependencies } from "../source-ingestion/destination-cooldown.js";

let isolated: Awaited<ReturnType<typeof startIsolatedPostgis>>;
let db: ReturnType<typeof createDatabase>;
let replay: ReturnType<typeof createFranceTravailReplay>;
let directory: string;
const sync = (runId: string) =>
  synchronizeFranceTravail({
    database: db,
    env: replay.env,
    fetch: replay.fetch,
    runId,
    destinationDependencies: {
      resolve: async () => ["93.184.216.34"],
      head: async () => ({ status: 200 }),
    },
  });
const rows = () =>
  db
    .selectFrom("job_listing")
    .selectAll()
    .orderBy("source_listing_id")
    .execute();
const results = async (text: string) => {
  const response = await createSearch(db).search({ text });
  return Object.values(response.sections).flatMap((section) => section.items);
};
beforeAll(async () => {
  isolated = await startIsolatedPostgis();
  db = createDatabase(isolated.connectionString);
  directory = await mkdtemp(join(tmpdir(), "local-corrections-"));
  const result = await new Migrator({
    db,
    provider: new AppMigrationProvider(),
  }).migrateToLatest();
  if (result.error) throw result.error;
}, 60_000);
afterAll(async () => {
  await db?.destroy();
  await isolated?.stop();
  if (directory) await rm(directory, { recursive: true, force: true });
});
beforeEach(async () => {
  await sql`truncate source_operation_state,source_sync_state,ingestion_run,job_listing,employment_opportunity,local_override,change_log,destination_host_cooldown cascade`.execute(
    db,
  );
  await db
    .updateTable("source_registry")
    .set({ permission_status: "approved" })
    .execute();
  replay = createFranceTravailReplay(2);
  await sync("initial");
});

it("indexes private values while retaining Source originals and reverses them after a rebuild", async () => {
  const [listing] = await rows();
  const change = await applyLocalChange(db, {
    listingId: listing.id,
    kind: "correct",
    correction: { field: "title", value: "Astrophysicien quantique" },
    reason: "My private display preference",
  });
  expect(await rows()).toContainEqual(listing);
  expect(await results("astrophysicien")).toEqual([
    expect.objectContaining({
      title: "Astrophysicien quantique",
      locallyCorrected: true,
    }),
  ]);
  const opportunity = await db
    .selectFrom("opportunity_membership")
    .select("opportunity_id")
    .where("job_listing_id", "=", listing.id)
    .executeTakeFirstOrThrow();
  const detail = await createCatalog(db).detail(opportunity.opportunity_id);
  expect(detail?.listings[0]).toMatchObject({
    title: (listing.original_values as { title: string }).title,
    sourceListingId: listing.source_listing_id,
    localCorrections: [
      expect.objectContaining({
        id: change.id,
        reason: "My private display preference",
      }),
    ],
  });
  await sql`select search_rebuild_projection()`.execute(db);
  expect(await results("astrophysicien")).toHaveLength(1);
  await reverseLocalChange(db, change.id);
  expect(await results("astrophysicien")).toEqual([]);
  expect(await rows()).toContainEqual(listing);
  const logs = await db
    .selectFrom("change_log")
    .selectAll()
    .where("origin", "=", "private_owner")
    .execute();
  expect(logs.map((row) => row.action)).toEqual([
    "listing-corrected-locally",
    "local-change-reversed",
  ]);
  expect(JSON.stringify(logs)).not.toMatch(
    /Astrophysicien|private display preference|description/,
  );
});

it("hides only one grouped listing and Source sync preserves private choices", async () => {
  const [left, right] = await rows();
  await reviewPossibleDuplicate(db, {
    leftListingId: left.id,
    rightListingId: right.id,
    action: "merge",
    reason: "Owner compared both listings",
  });
  const change = await applyLocalChange(db, {
    listingId: left.id,
    kind: "hide",
    reason: "Not interested in this Source listing",
  });
  await applyLocalChange(db, {
    listingId: right.id,
    kind: "correct",
    correction: { field: "employerName", value: "Private employer label" },
    reason: "Private display",
  });
  replay.records[0].intitule = "Updated Source title";
  await sync("source-update");
  expect(await createCatalog(db).applicationDestination(left.id)).toBeNull();
  expect(
    await createCatalog(db).applicationDestination(right.id),
  ).not.toBeNull();
  expect(
    (await listLocalChanges(db)).items.filter((row) => row.clearedAt === null),
  ).toHaveLength(2);
  expect(await results("Private employer label")).toEqual([
    expect.objectContaining({
      listingId: right.id,
      memberCount: 2,
      qualifyingMemberCount: 1,
    }),
  ]);
  await reverseLocalChange(db, change.id);
  expect(
    await createCatalog(db).applicationDestination(left.id),
  ).not.toBeNull();
});

it("reattaches owner hides, corrections and duplicate decisions by Source identity after a tombstone is purged", async () => {
  const [left, right] = await rows();
  await reviewPossibleDuplicate(db, {
    leftListingId: left.id,
    rightListingId: right.id,
    action: "merge",
    reason: "Same opening",
  });
  const hide = await applyLocalChange(db, {
    listingId: left.id,
    kind: "hide",
    reason: "Keep this listing hidden",
  });
  const correction = await applyLocalChange(db, {
    listingId: right.id,
    kind: "correct",
    correction: { field: "title", value: "Astrophysicien" },
    reason: "Private title",
  });
  const now = new Date();
  await db
    .updateTable("job_listing")
    .set({ expires_at: new Date(now.getTime() - 1) })
    .execute();
  await refreshListingLifecycle(db, "france-travail", now);
  expect(await results("astrophysicien")).toEqual([]);
  expect(
    await db.selectFrom("listing_search_projection").selectAll().execute(),
  ).toEqual([]);
  expect(
    await purgeWithdrawnListings(db, new Date(now.getTime() + 90 * 86_400_000)),
  ).toBe(2);
  expect((await listLocalChanges(db)).items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: hide.id, listingId: null }),
      expect.objectContaining({ id: correction.id, listingId: null }),
    ]),
  );
  await sync("reappearance");
  const [newLeft, newRight] = await rows();
  expect(newLeft.id).not.toBe(left.id);
  expect(newRight.id).not.toBe(right.id);
  expect(await createCatalog(db).applicationDestination(newLeft.id)).toBeNull();
  expect(await results("astrophysicien")).toEqual([
    expect.objectContaining({
      listingId: newRight.id,
      memberCount: 2,
      qualifyingMemberCount: 1,
    }),
  ]);
  await reverseLocalChange(db, hide.id);
  expect(
    await createCatalog(db).applicationDestination(newLeft.id),
  ).not.toBeNull();
});

it("retains opportunity-wide hides through purge and reverses their linked regrouping copies without rehiding", async () => {
  const [left, right] = await rows();
  await reviewPossibleDuplicate(db, {
    leftListingId: left.id,
    rightListingId: right.id,
    action: "merge",
    reason: "Same opening",
  });
  const group = await db
    .selectFrom("opportunity_membership")
    .select("opportunity_id")
    .where("job_listing_id", "=", left.id)
    .executeTakeFirstOrThrow();
  await db
    .insertInto("local_override")
    .values({
      job_listing_id: null,
      opportunity_id: group.opportunity_id,
      kind: "hide",
      value: null,
      reason: "Hide the whole opening",
      created_at: new Date(),
      cleared_at: null,
    })
    .execute();
  const now = new Date();
  await db
    .updateTable("job_listing")
    .set({ expires_at: new Date(now.getTime() - 1) })
    .execute();
  await refreshListingLifecycle(db, "france-travail", now);
  await purgeWithdrawnListings(db, new Date(now.getTime() + 90 * 86_400_000));
  await sync("opportunity-reappearance");
  const [current] = await rows();
  expect(await createCatalog(db).applicationDestination(current.id)).toBeNull();
  const currentGroup = await db
    .selectFrom("opportunity_membership")
    .select("opportunity_id")
    .where("job_listing_id", "=", current.id)
    .executeTakeFirstOrThrow();
  const copy = await db
    .selectFrom("local_override")
    .select("id")
    .where("opportunity_id", "=", currentGroup.opportunity_id)
    .where("kind", "=", "hide")
    .where("cleared_at", "is", null)
    .executeTakeFirstOrThrow();
  await reverseLocalChange(db, copy.id);
  expect(
    (await listLocalChanges(db)).items.filter(
      (row) => row.kind === "hide" && row.clearedAt === null,
    ),
  ).toEqual([]);
  await sync("after-opportunity-reversal");
  expect(
    await createCatalog(db).applicationDestination(current.id),
  ).not.toBeNull();
});

it("validates owner HTTP mutations, origin, reversible scope and both click guards", async () => {
  const [listing] = await rows();
  const app = await createServer(
    { allowedOrigins: ["http://127.0.0.1:3081"] },
    async () => ({
      overall: "ready",
      checkedAt: new Date().toISOString(),
      checks: [],
    }),
    createCatalog(db),
    undefined,
    undefined,
    undefined,
    createLocalChanges(db),
  );
  const headers = {
    host: "127.0.0.1:3081",
    origin: "http://127.0.0.1:3081",
    "content-type": "application/json",
  };
  const payload = {
    listingId: listing.id,
    kind: "correct",
    correction: { field: "title", value: "Private title" },
    reason: "access_token=secret Private reason",
  };
  try {
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/local-changes",
          headers: { ...headers, origin: "https://hostile.example" },
          payload,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/local-changes",
          headers,
          payload: {
            ...payload,
            correction: {
              field: "applicationUrls",
              value: "https://hostile.example",
            },
          },
        })
      ).statusCode,
    ).toBe(400);
    const saved = await app.inject({
      method: "POST",
      url: "/api/local-changes",
      headers,
      payload,
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.body).not.toContain("=secret");
    expect(
      (
        await app.inject({
          url: `/api/listings/${listing.id}/original`,
          headers,
        })
      ).statusCode,
    ).toBe(303);
    await applyLocalChange(db, {
      listingId: listing.id,
      kind: "hide",
      reason: "Private hide",
    });
    for (const action of ["original", "apply"])
      expect(
        (
          await app.inject({
            url: `/api/listings/${listing.id}/${action}`,
            headers,
          })
        ).statusCode,
      ).toBe(404);
    const reversed = await app.inject({
      method: "POST",
      url: `/api/local-changes/${saved.json().id}/reverse`,
      headers,
      payload: {},
    });
    expect(reversed.statusCode).toBe(200);
  } finally {
    await app.close();
  }
});

it("restores a real archive with private changes to a disposable database and leaves the application database intact", async () => {
  const [listing] = await rows();
  const change = await applyLocalChange(db, {
    listingId: listing.id,
    kind: "hide",
    reason: "Private backup test",
  });
  const archive = await isolated.createBackup(
    isolated.connectionString,
    directory,
  );
  const execute = promisify(execFile);
  const proof = await verifyBackupRestore(
    isolated.connectionString,
    archive,
    async (file, url) => {
      const containerPath = "/tmp/owner-recovery-proof.dump";
      await execute("docker", [
        "cp",
        file,
        `${isolated.containerId}:${containerPath}`,
      ]);
      try {
        await execute("docker", [
          "exec",
          isolated.containerId,
          "pg_restore",
          "--exit-on-error",
          "--single-transaction",
          "--no-owner",
          "--no-acl",
          "-U",
          "test_user",
          "-d",
          new URL(url).pathname.slice(1),
          containerPath,
        ]);
        const restored = createDatabase(url);
        try {
          expect((await listLocalChanges(restored)).items).toContainEqual(
            expect.objectContaining({
              id: change.id,
              reason: "Private backup test",
            }),
          );
          expect(
            await createCatalog(restored).applicationDestination(listing.id),
          ).toBeNull();
          expect(
            await restored.selectFrom("job_listing").selectAll().execute(),
          ).toHaveLength(2);
        } finally {
          await restored.destroy();
        }
      } finally {
        await execute("docker", [
          "exec",
          isolated.containerId,
          "rm",
          "-f",
          containerPath,
        ]);
      }
    },
  );
  expect(proof).toMatchObject({
    version: 1,
    tables: expect.any(Number),
    sha256: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  expect((await listLocalChanges(db)).items).toContainEqual(
    expect.objectContaining({ id: change.id }),
  );
  await expect(
    verifyBackupRestore(isolated.connectionString, archive, async () => {
      throw new Error("password=never expose this");
    }),
  ).rejects.toThrow(/^Disposable backup restore failed$/);
  expect(
    (
      await sql`select datname from pg_database where datname like 'mappy_verify_%'`.execute(
        db,
      )
    ).rows,
  ).toEqual([]);
});

it("runs owner dry-run, normalization, search rebuild, pause and resume through the real HTTP boundaries", async () => {
  replay.records.forEach((record, index) => {
    record.dateCreation = new Date(
      Date.parse(yesterdayFranceTravailWindow(new Date()).from) +
        3_600_000 +
        index * 1000,
    ).toISOString();
  });
  const sourceOperations = createFranceTravailOperations({
    database: db,
    env: replay.env,
    fetch: replay.fetch,
    destinationDependencies: {
      resolve: async () => ["93.184.216.34"],
      head: async () => ({ status: 200 }),
    },
  });
  const config = loadConfig({
    ...replay.env,
    DATABASE_URL: isolated.connectionString,
    BACKUP_DIR: directory,
    FRANCE_TRAVAIL_SYNC_ENABLED: "false",
  });
  const system = createSystemOperations({
    database: db,
    config,
    sourceOperations,
  });
  const app = await createServer(
    { allowedOrigins: ["http://127.0.0.1:3081"] },
    async () => ({
      overall: "ready",
      checkedAt: new Date().toISOString(),
      checks: [],
    }),
    createCatalog(db),
    undefined,
    sourceOperations,
    undefined,
    createLocalChanges(db),
    system,
  );
  const headers = {
    host: "127.0.0.1:3081",
    origin: "http://127.0.0.1:3081",
    "content-type": "application/json",
  };
  const action = (value: unknown) =>
    app.inject({
      method: "POST",
      url: "/api/system/actions",
      headers,
      payload: JSON.stringify(value),
    });
  const snapshot = async () => ({
    jobs: await rows(),
    runs: await db.selectFrom("ingestion_run").selectAll().execute(),
    state: await db.selectFrom("source_sync_state").selectAll().execute(),
    destinations: await db
      .selectFrom("application_destination")
      .selectAll()
      .execute(),
  });
  try {
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/system/actions",
          headers: { ...headers, origin: "https://hostile.example" },
          payload: { action: "rebuild-search" },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await action({
          action: "restore-backup",
          backup: "../../foreign.dump",
          confirmation: "yes",
        })
      ).statusCode,
    ).toBe(400);
    const before = await snapshot();
    const dry = await action({
      action: "dry-run",
      sourceKey: "france-travail",
    });
    expect(dry.statusCode).toBe(200);
    expect(dry.json()).toMatchObject({
      status: "dry-run",
      counts: { fetched: 2, accepted: 2 },
    });
    expect(await snapshot()).toEqual(before);
    const [listing] = await rows();
    await applyLocalChange(db, {
      listingId: listing.id,
      kind: "correct",
      correction: { field: "title", value: "Astrophysicien" },
      reason: "Preserve across reprocessing",
    });
    await sql`delete from listing_search_projection`.execute(db);
    expect(await results("astrophysicien")).toEqual([]);
    expect((await action({ action: "rebuild-search" })).statusCode).toBe(200);
    expect(await results("astrophysicien")).toHaveLength(1);
    expect(
      (
        await action({
          action: "reprocess-normalization",
          sourceKey: "france-travail",
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await rows()).map((row) => ({
        original: row.original_values,
        observed: row.last_observed_at,
        hash: row.content_hash,
      })),
    ).toEqual(
      before.jobs.map((row) => ({
        original: row.original_values,
        observed: row.last_observed_at,
        hash: row.content_hash,
      })),
    );
    expect(await results("astrophysicien")).toHaveLength(1);
    expect(
      (await action({ action: "pause-source", sourceKey: "france-travail" }))
        .statusCode,
    ).toBe(200);
    expect(
      await createCatalog(db).applicationDestination(listing.id),
    ).toBeNull();
    const calls = replay.calls.length;
    expect(
      (await action({ action: "dry-run", sourceKey: "france-travail" }))
        .statusCode,
    ).toBe(400);
    expect(replay.calls).toHaveLength(calls);
    expect(
      (await action({ action: "resume-source", sourceKey: "france-travail" }))
        .statusCode,
    ).toBe(200);
    expect(
      await createCatalog(db).applicationDestination(listing.id),
    ).not.toBeNull();
    expect(
      (await action({ action: "run-now", sourceKey: "la-bonne-alternance" }))
        .statusCode,
    ).toBe(400);
    const status = await app.inject({ url: "/api/system", headers });
    expect(status.statusCode).toBe(200);
    expect(status.json().sources).toHaveLength(2);
    expect(status.json().disk.warningThresholdBytes).toBe(10_000_000_000);
    expect(status.body).not.toMatch(
      /replay-secret|replay-client|replay-token|postgres:\/\//,
    );
  } finally {
    await app.close();
    await sourceOperations.stop();
    await system.close();
  }
});

it("excludes Source and private writes during database replacement while independent Source work remains independent", async () => {
  await withExclusiveMaintenance(db, async () => {
    await expect(
      withSourceLock(db, "france-travail", async () => undefined),
    ).rejects.toThrow("Source busy");
    const [listing] = await rows();
    await expect(
      applyLocalChange(db, {
        listingId: listing.id,
        kind: "hide",
        reason: "Concurrent choice",
      }),
    ).rejects.toThrow("Source busy");
  });
  await withSourceLock(db, "france-travail", async () => {
    await expect(
      withExclusiveMaintenance(db, async () => undefined),
    ).rejects.toThrow("Source busy");
    await expect(
      withSourceLock(db, "la-bonne-alternance", async () => "independent"),
    ).resolves.toBe("independent");
  });
});

it("keeps closed operational logs within fourteen days and two MiB without accepting owner text or error payloads", async () => {
  const logs = join(directory, "logs-proof");
  const now = new Date("2026-10-17T12:00:00Z");
  await writeOperationalLog(
    db,
    logs,
    { event: "app-started" },
    new Date("2026-10-01T12:00:00Z"),
  );
  await writeFile(
    join(logs, "operations-2026-10-16.jsonl"),
    "x".repeat(2 * 1024 * 1024),
  );
  await writeOperationalLog(
    db,
    logs,
    {
      event: "action-completed",
      source: "france-travail",
      action: "rebuild-search",
    },
    now,
  );
  expect(await readdir(logs)).toEqual(["operations-2026-10-17.jsonl"]);
  const value = JSON.parse(
    (await readFile(join(logs, "operations-2026-10-17.jsonl"), "utf8")).trim(),
  );
  expect(value).toEqual({
    at: now.toISOString(),
    event: "action-completed",
    source: "france-travail",
    action: "rebuild-search",
  });
  expect(
    (await stat(join(logs, "operations-2026-10-17.jsonl"))).size,
  ).toBeLessThan(2 * 1024 * 1024);
  await expect(
    writeOperationalLog(
      db,
      logs,
      { event: "action-failed", message: "access_token=secret" } as never,
      now,
    ),
  ).rejects.toThrow();
});

it("honors stored destination-host retry hints across runs and never truncates unsupported hints", async () => {
  let notify: NonNullable<
    Parameters<typeof pinnedTransport.createPinnedDestinationDependencies>[0]
  >["onCooldown"];
  let limited = true;
  const head = vi.fn(async () => {
    if (limited) {
      limited = false;
      await notify?.("candidat.francetravail.fr", 3600);
      return { status: 429 };
    }
    return { status: 200 };
  });
  const factory = vi
    .spyOn(pinnedTransport, "createPinnedDestinationDependencies")
    .mockImplementation((options) => {
      notify = options?.onCooldown;
      return {
        resolve: async () => ["93.184.216.34"],
        head,
        close: () => undefined,
      };
    });
  const target = {
    url: new URL(
      "https://candidat.francetravail.fr/offres/recherche/detail/J00000",
    ),
    hostname: "candidat.francetravail.fr",
    address: "93.184.216.34",
    redirect: "manual" as const,
  };
  try {
    const first = createStoredDestinationDependencies(db, "france-travail");
    expect(await first.head(target)).toEqual({ status: 429 });
    expect(await first.head(target)).toEqual({ status: 429 });
    first.close();
    const restarted = createStoredDestinationDependencies(db, "france-travail");
    expect(await restarted.head(target)).toEqual({ status: 429 });
    expect(head).toHaveBeenCalledTimes(1);
    restarted.close();
    const other = createStoredDestinationDependencies(
      db,
      "la-bonne-alternance",
    );
    expect(await other.head(target)).toEqual({ status: 200 });
    other.close();
    await db
      .updateTable("destination_host_cooldown")
      .set({ retry_at: new Date(Date.now() - 1) })
      .execute();
    const expired = createStoredDestinationDependencies(db, "france-travail");
    expect(await expired.head(target)).toEqual({ status: 200 });
    await notify?.(target.hostname, Infinity);
    expired.close();
    const unsupported = createStoredDestinationDependencies(
      db,
      "france-travail",
    );
    expect(await unsupported.head(target)).toEqual({ status: 429 });
    unsupported.close();
    expect(
      await db
        .selectFrom("destination_host_cooldown")
        .select(["unsupported", "retry_at"])
        .where("source_key", "=", "france-travail")
        .executeTakeFirstOrThrow(),
    ).toMatchObject({ unsupported: true });
    expect(head).toHaveBeenCalledTimes(3);
  } finally {
    factory.mockRestore();
  }
});

it("recovers a failed normalization batch without losing Source facts or private choices",{timeout:30_000},async()=>{
  replay=createFranceTravailReplay(501);await sync("normalization-batches");
  const ordered=await db.selectFrom("job_listing").selectAll().orderBy("id").execute();
  await applyLocalChange(db,{listingId:ordered[0].id,kind:"correct",correction:{field:"title",value:"Astrophysicien frontière"},reason:"Keep the private choice across maintenance"});
  await db.updateTable("job_listing").set({transformation_version:"legacy-test",normalization_metadata:"{}",normalized_values:"{}"}).execute();
  const facts=async()=>(await rows()).map(row=>({id:row.id,original:row.original_values,observed:row.last_observed_at,hash:row.content_hash}));
  const before=await facts();
  const sourceOperations=createFranceTravailOperations({database:db,env:{}});
  const system=createSystemOperations({database:db,sourceOperations,config:loadConfig({DATABASE_URL:isolated.connectionString,BACKUP_DIR:directory,FRANCE_TRAVAIL_SYNC_ENABLED:"false"})});
  await sql`create function owner_normalization_failure() returns trigger language plpgsql as $$ begin
    if new.id=${sql.lit(ordered[500].id)}::uuid then raise exception 'Authored normalization interruption'; end if; return new; end $$`.execute(db);
  await sql`create trigger owner_normalization_failure before update of normalized_values on job_listing for each row execute function owner_normalization_failure()`.execute(db);
  try{
    await expect(system.action({action:"reprocess-normalization",sourceKey:"france-travail"})).rejects.toThrow("Local maintenance unavailable");
    const changed=await db.selectFrom("job_listing").select(({fn})=>fn.countAll<string>().as("count")).where("transformation_version","=","prepare-v2").executeTakeFirstOrThrow();
    expect(Number(changed.count)).toBe(500);expect(await facts()).toEqual(before);
    await sql`drop trigger owner_normalization_failure on job_listing`.execute(db);await sql`drop function owner_normalization_failure()`.execute(db);
    expect(await system.action({action:"reprocess-normalization",sourceKey:"france-travail"})).toEqual({updated:501});
    expect(await facts()).toEqual(before);expect(await results("astrophysicien")).toHaveLength(1);
  }finally{
    await sql`drop trigger if exists owner_normalization_failure on job_listing`.execute(db);await sql`drop function if exists owner_normalization_failure()`.execute(db);
    await sourceOperations.stop();await system.close();
  }
});
