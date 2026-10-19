import { FixtureAdapter } from "../source-ingestion/fixture-adapter.js";
import { ingestFixture } from "../source-ingestion/ingest-fixture.js";
import { randomUUID } from "node:crypto";
import { sql, Migrator, type Kysely } from "kysely";
import { beforeAll, afterAll, beforeEach, expect, it } from "vitest";
import { createDatabase, type DatabaseSchema } from "../../server/database.js";
import { AppMigrationProvider } from "../../server/migrations/provider.js";
import {
  startIsolatedPostgis,
  type IsolatedDatabase,
} from "../../test/postgis-harness.js";
import {
  reconcileGrouping,
  reviewPossibleDuplicate,
  listPossibleDuplicates,
} from "./grouping.js";
let isolated: IsolatedDatabase, db: Kysely<DatabaseSchema>;
beforeAll(async () => {
  isolated = await startIsolatedPostgis();
  db = createDatabase(isolated.connectionString, { purpose: "maintenance" });
  const result = await new Migrator({
    db,
    provider: new AppMigrationProvider(),
  }).migrateToLatest();
  if (result.error) throw result.error;
}, 120_000);
afterAll(async () => {
  await db?.destroy();
  await isolated?.stop();
});
beforeEach(async () => {
  await sql`truncate job_listing,employment_opportunity cascade`.execute(db);
  await db
    .insertInto("source_registry")
    .values({
      source_key: "fixture",
      display_name: "Fixture",
      permission_status: "offline-fixture",
      terms_version: "test",
      cadence: "offline",
      retention_policy: "test",
      attribution: "Authored",
      allowed_operations: "offline fixture collection",
      permitted_domains: "jobs.example.org",
    })
    .onConflict((c) => c.column("source_key").doNothing())
    .execute();
});
async function seed(
  input: {
    source?: string;
    sourceId?: string;
    publisher?: string;
    upstreamId?: string;
    title?: string;
    employer?: string;
    commune?: string;
    contract?: string;
    url?: string;
    created?: Date;
    published?: Date;
  } = {},
) {
  const id = randomUUID(),
    opportunity = randomUUID(),
    original = {
      title: input.title ?? "Développeur logiciel",
      employerName: input.employer ?? "Entreprise",
      description: "Authored Source description",
      contractCode: input.contract ?? "CDI",
      occupationCodes: ["M1805"],
      location: { communeCode: input.commune ?? "75056" },
      originalUrl: input.url ?? null,
    };
  await db
    .insertInto("employment_opportunity")
    .values({
      id: opportunity,
      created_at: input.created ?? new Date(),
      earliest_published_at: input.published ?? new Date(),
    })
    .execute();
  await db
    .insertInto("job_listing")
    .values({
      id,
      source_key: input.source ?? "fixture",
      source_listing_id: input.sourceId ?? id,
      upstream_publisher_name: input.publisher ?? null,
      upstream_listing_id: input.upstreamId ?? null,
      original_values: JSON.stringify(original),
      normalized_values: JSON.stringify({ workLocationMode: "on-site" }),
      transformation_version: "prepare-v2",
      lifecycle: "available",
      suppression_reason: null,
      first_observed_at: new Date(),
      last_observed_at: new Date(),
      published_at: input.published ?? new Date(),
      expires_at: null,
      withdrawn_at: null,
      purge_after: null,
      last_run_id: null,
      content_hash: null,
      deduplication_fingerprint: null,
    })
    .execute();
  await db
    .insertInto("opportunity_membership")
    .values({
      job_listing_id: id,
      opportunity_id: opportunity,
      joined_at: new Date(),
    })
    .execute();
  return { id, opportunity, original };
}
const reconcile = () =>
  db.transaction().execute((tx) => reconcileGrouping(tx, new Date()));
const membership = async (id: string) =>
  (
    await db
      .selectFrom("opportunity_membership")
      .select("opportunity_id")
      .where("job_listing_id", "=", id)
      .executeTakeFirstOrThrow()
  ).opportunity_id;
it("groups strong shared upstream identity across republished native Source IDs without changing Source claims", async () => {
  const a = await seed({
    publisher: "Publisher",
    upstreamId: "JOB1",
    title: "Titre original",
    created: new Date("2020-01-01"),
  });
  const b = await seed({
    publisher: "Publisher",
    upstreamId: "JOB1",
    title: "Autre titre",
    created: new Date("2021-01-01"),
  });
  const before = await db
    .selectFrom("job_listing")
    .selectAll()
    .orderBy("id")
    .execute();
  await reconcile();
  expect(await membership(a.id)).toBe(a.opportunity);
  expect(await membership(b.id)).toBe(a.opportunity);
  expect(
    await db.selectFrom("job_listing").selectAll().orderBy("id").execute(),
  ).toEqual(before);
  expect(
    await db
      .selectFrom("employment_opportunity")
      .select("id")
      .where("id", "=", b.opportunity)
      .executeTakeFirst(),
  ).toBeTruthy();
  const moves = await db
    .selectFrom("change_log")
    .selectAll()
    .where("job_listing_id", "=", b.id)
    .execute();
  expect(moves[0].action).toContain(b.opportunity);
  expect(moves[0].source_key).toBe("fixture");
});
it("uses explicit France Travail carried identity, not matching employer/title alone", async () => {
  const a = await seed({ source: "france-travail", sourceId: "FT123" });
  const b = await seed({ publisher: "France Travail", upstreamId: "FT123" });
  const c = await seed({ publisher: "France Travail", upstreamId: "FT456" });
  await reconcile();
  expect(await membership(a.id)).toBe(await membership(b.id));
  expect(await membership(c.id)).not.toBe(await membership(a.id));
});
it("preserves contract conflicts within authoritative identity and distinguishes Unicode publishers", async () => {
  const a = await seed({
    publisher: "企業甲",
    upstreamId: "ONE",
    contract: "CDI",
  });
  const b = await seed({
    publisher: "企業甲",
    upstreamId: "ONE",
    contract: "CDD",
  });
  const c = await seed({
    publisher: "企業乙",
    upstreamId: "ONE",
    contract: "CDI",
  });
  const before = await db
    .selectFrom("job_listing")
    .selectAll()
    .orderBy("id")
    .execute();
  await reconcile();
  expect(await membership(a.id)).toBe(await membership(b.id));
  expect(await membership(a.id)).not.toBe(await membership(c.id));
  expect(
    await db.selectFrom("job_listing").selectAll().orderBy("id").execute(),
  ).toEqual(before);
});
it("groups safeguarded job-specific URL plus agreement and rejects generic/apply or conflicting evidence", async () => {
  const a = await seed({ url: "https://jobs.example.org/listing/job-1" });
  const b = await seed({ url: "https://jobs.example.org/listing/job-1" });
  const c = await seed({ url: "https://jobs.example.org/apply" });
  const d = await seed({ url: "https://jobs.example.org/apply" });
  await reconcile();
  expect(await membership(a.id)).toBe(await membership(b.id));
  expect(await membership(c.id)).not.toBe(await membership(d.id));
  const e = await seed({
    url: "https://jobs.example.org/listing/conflict",
    title: "Plombier",
  });
  const f = await seed({
    url: "https://jobs.example.org/listing/conflict",
    title: "Électricien",
  });
  await reconcile();
  expect(await membership(e.id)).not.toBe(await membership(f.id));
});
it("distinct authoritative upstream IDs and conflicting contracts never auto join via URL", async () => {
  const a = await seed({
    url: "https://jobs.example.org/listing/common",
    publisher: "Company",
    upstreamId: "ONE",
  });
  const b = await seed({
    url: "https://jobs.example.org/listing/common",
    publisher: "Company",
    upstreamId: "TWO",
  });
  const c = await seed({
    url: "https://jobs.example.org/listing/contract",
    contract: "CDI",
  });
  const d = await seed({
    url: "https://jobs.example.org/listing/contract",
    contract: "CDD",
  });
  await reconcile();
  expect(await membership(a.id)).not.toBe(await membership(b.id));
  expect(await membership(c.id)).not.toBe(await membership(d.id));
});
it("requires short reason, records owner override and keeps decision through reprocessing", async () => {
  const a = await seed(),
    b = await seed();
  await expect(
    reviewPossibleDuplicate(db, {
      leftListingId: a.id,
      rightListingId: b.id,
      action: "merge",
      reason: " ",
    }),
  ).rejects.toThrow("Invalid duplicate review");
  const review = await reviewPossibleDuplicate(db, {
    leftListingId: a.id,
    rightListingId: b.id,
    action: "merge",
    reason: "Same vacancy verified by owner",
  });
  expect(review.grouping.moved).toBe(1);
  const stable = await membership(a.id);
  await reconcile();
  expect(await membership(b.id)).toBe(stable);
  const audit = await db
    .selectFrom("local_override")
    .selectAll()
    .where("kind", "=", "merge")
    .execute();
  expect(audit[0].reason).toBe("Same vacancy verified by owner");
});
it("persistent Keep separate blocks transitive shared-identity joins and splits retain anchor opportunity ID", async () => {
  const a = await seed({
      publisher: "Company",
      upstreamId: "ONE",
      created: new Date("2020-01-01"),
    }),
    b = await seed({ publisher: "Company", upstreamId: "ONE" }),
    c = await seed({ publisher: "Company", upstreamId: "ONE" });
  await reconcile();
  const anchor = await membership(a.id);
  await reviewPossibleDuplicate(db, {
    leftListingId: a.id,
    rightListingId: b.id,
    action: "keep-separate",
    reason: "Distinct openings verified",
  });
  await reconcile();
  expect(await membership(a.id)).not.toBe(await membership(b.id));
  expect(await membership(a.id)).toBe(anchor);
  const groupA = await membership(a.id),
    groupB = await membership(b.id),
    groupC = await membership(c.id);
  expect(groupC === groupA || groupC === groupB).toBe(true);
  await reconcile();
  expect(await membership(a.id)).toBe(groupA);
  expect(await membership(b.id)).toBe(groupB);
});
it("preserves historical recency, conservative suppression and opportunity hides on merge", async () => {
  const old = new Date("2020-01-01"),
    a = await seed({ published: old, created: old }),
    b = await seed({ created: new Date("2021-01-01") });
  await db
    .updateTable("employment_opportunity")
    .set({ suppressed: true })
    .where("id", "=", b.opportunity)
    .execute();
  await db
    .insertInto("local_override")
    .values({
      job_listing_id: null,
      opportunity_id: b.opportunity,
      kind: "hide",
      value: null,
      reason: "Verified owner concern",
      created_at: new Date(),
      cleared_at: null,
    })
    .execute();
  await reviewPossibleDuplicate(db, {
    leftListingId: a.id,
    rightListingId: b.id,
    action: "merge",
    reason: "Reviewed same underlying vacancy",
  });
  const group = await db
    .selectFrom("employment_opportunity")
    .selectAll()
    .where("id", "=", a.opportunity)
    .executeTakeFirstOrThrow();
  expect(group.suppressed).toBe(true);
  expect(group.earliest_published_at).toEqual(old);
  expect(
    await db
      .selectFrom("local_override")
      .select("id")
      .where("opportunity_id", "=", a.opportunity)
      .where("kind", "=", "hide")
      .execute(),
  ).toHaveLength(1);
  await db
    .updateTable("job_listing")
    .set({ published_at: new Date() })
    .where("id", "in", [a.id, b.id])
    .execute();
  await reconcile();
  expect(
    (
      await db
        .selectFrom("employment_opportunity")
        .select("earliest_published_at")
        .where("id", "=", a.opportunity)
        .executeTakeFirstOrThrow()
    ).earliest_published_at,
  ).toEqual(old);
});
it("similarity yields paginated Possible Duplicate only; review removes pair from pending queue", async () => {
  const a = await seed(),
    b = await seed(),
    c = await seed();
  await reconcile();
  expect(
    new Set([
      await membership(a.id),
      await membership(b.id),
      await membership(c.id),
    ]).size,
  ).toBe(3);
  const first = await listPossibleDuplicates(db, { limit: 1 });
  expect(first.items).toHaveLength(1);
  expect(first.nextCursor).toBeTruthy();
  const second = await listPossibleDuplicates(db, {
    limit: 1,
    cursor: first.nextCursor!,
  });
  expect(second.items).toHaveLength(1);
  expect(second.items[0]).not.toEqual(first.items[0]);
  await reviewPossibleDuplicate(db, {
    ...first.items[0],
    action: "keep-separate",
    reason: "Reviewed distinct vacancy",
  });
  expect((await listPossibleDuplicates(db)).items).toHaveLength(2);
});

it("does not call two missing commune values a shared stated commune", async () => {
  await seed({ commune: "" }); await seed({ commune: "" });
  await reconcile();
  expect((await listPossibleDuplicates(db)).items).toHaveLength(0);
  await seed({ employer: "Known place", commune: "75056" });
  await seed({ employer: "Known place", commune: "75056" });
  await reconcile();
  expect((await listPossibleDuplicates(db)).items).toHaveLength(1);
});

it("keeps reviewed separation and Source facts through actual canonical sync and reappearance", async () => {
  const policy = {
    permittedApplicationHostnames: ["jobs.example.org"],
    permittedOriginalHostnames: ["jobs.example.org"],
    applicationUrlRules: [
      { hostname: "jobs.example.org", path: /^\/apply\/[a-z]+$/ },
    ],
    originalUrlRules: [
      { hostname: "jobs.example.org", path: /^\/listing\/[a-z]+$/ },
    ],
  };
  const observation = (id: string, title: string) => ({
    kind: "listing" as const,
    sourceListingId: id,
    values: {
      title,
      description: `Source text ${id}`,
      employerName: "Company",
      publishedAt: "2020-01-01T00:00:00Z",
      updatedAt: new Date().toISOString(),
      expiresAt: null,
      originalUrl: `https://jobs.example.org/listing/${id}`,
      applicationUrls: [`https://jobs.example.org/apply/${id}`],
      contractCode: "CDI",
      occupationCodes: ["M1805"],
      workLocationMode: "on-site" as const,
      location: {
        label: "Paris",
        communeCode: "75056",
        postalCode: "75001",
        latitude: null,
        longitude: null,
        precision: "commune" as const,
      },
      upstreamPublisher: { name: "Company", listingId: "SHARED" },
    },
  });
  const ingest = async (
    run: string,
    previous: string | null,
    observations: ReturnType<typeof observation>[],
    revision: number,
  ) => {
    return ingestFixture({
      database: db,
      policy,
      acceptedTermsVersion: "test",
      baseRevision: revision,
      request: { runId: run, mode: "manual", checkpoint: previous },
      adapter: new FixtureAdapter([
        {
          previousCheckpoint: previous,
          observations,
          manifest: {
            scope: "complete",
            complete: true,
            expectedPartitions: ["fixture"],
            completedPartitions: ["fixture"],
            sourceUpdatedAt: null,
            proposedCheckpoint: run,
          },
        },
      ]),
    });
  };
  await ingest(
    "first",
    null,
    [
      observation("left", "Left original"),
      observation("right", "Right original"),
    ],
    0,
  );
  const rows = await db
    .selectFrom("job_listing")
    .select(["id", "source_listing_id"])
    .orderBy("source_listing_id")
    .execute();
  const left = rows[0].id,
    right = rows[1].id;
  await reviewPossibleDuplicate(db, {
    leftListingId: left,
    rightListingId: right,
    action: "keep-separate",
    reason: "Different openings confirmed",
  });
  const leftGroup = await membership(left),
    rightGroup = await membership(right);
  const revision = (
    await db
      .selectFrom("source_sync_state")
      .select("revision")
      .where("source_key", "=", "fixture")
      .executeTakeFirstOrThrow()
  ).revision;
  await ingest(
    "second",
    "first",
    [observation("left", "Left updated")],
    revision,
  );
  const nextRevision = (
    await db
      .selectFrom("source_sync_state")
      .select("revision")
      .where("source_key", "=", "fixture")
      .executeTakeFirstOrThrow()
  ).revision;
  await ingest(
    "third",
    "second",
    [
      observation("left", "Left updated"),
      observation("right", "Right reappeared"),
    ],
    nextRevision,
  );
  expect(await membership(left)).toBe(leftGroup);
  expect(await membership(right)).toBe(rightGroup);
  expect(leftGroup).not.toBe(rightGroup);
  const originals = await db
    .selectFrom("job_listing")
    .select(["source_listing_id", "original_values"])
    .orderBy("source_listing_id")
    .execute();
  expect(originals).toMatchObject([
    {
      source_listing_id: "left",
      original_values: {
        title: "Left updated",
        description: "Source text left",
      },
    },
    {
      source_listing_id: "right",
      original_values: {
        title: "Right reappeared",
        description: "Source text right",
      },
    },
  ]);
});

it("retains hashed URL-only proof, stable opportunity and Source facts through withdrawal and conflicting reappearance", async () => {
  await db
    .deleteFrom("source_sync_state")
    .where("source_key", "=", "fixture")
    .execute();
  const policy = {
    permittedApplicationHostnames: ["jobs.example.org"],
    permittedOriginalHostnames: ["jobs.example.org"],
    applicationUrlRules: [
      { hostname: "jobs.example.org", path: /^\/apply\/[a-z]+$/ },
    ],
    originalUrlRules: [
      { hostname: "jobs.example.org", path: /^\/listing\/[a-z]+$/ },
    ],
  };
  const observation = (id: string, title: string) => ({
    kind: "listing" as const,
    sourceListingId: id,
    values: {
      title,
      description: `Source text ${id}`,
      employerName: "Company",
      publishedAt: "2020-01-01T00:00:00Z",
      updatedAt: new Date().toISOString(),
      expiresAt: null,
      originalUrl: "https://jobs.example.org/listing/shared",
      applicationUrls: [`https://jobs.example.org/apply/${id}`],
      contractCode: "CDI",
      occupationCodes: ["M1805"],
      workLocationMode: "on-site" as const,
      location: {
        label: "Paris",
        communeCode: "75056",
        postalCode: "75001",
        latitude: null,
        longitude: null,
        precision: "commune" as const,
      },
      upstreamPublisher: null,
    },
  });
  const ingest = async (
    run: string,
    previous: string | null,
    observations: ReturnType<typeof observation>[],
    revision: number,
  ) => {
    return ingestFixture({
      database: db,
      policy,
      acceptedTermsVersion: "test",
      baseRevision: revision,
      request: { runId: run, mode: "manual", checkpoint: previous },
      adapter: new FixtureAdapter([
        {
          previousCheckpoint: previous,
          observations,
          manifest: {
            scope: "complete",
            complete: true,
            expectedPartitions: ["fixture"],
            completedPartitions: ["fixture"],
            sourceUpdatedAt: null,
            proposedCheckpoint: run,
          },
        },
      ]),
    });
  };
  await ingest(
    "url-first",
    null,
    [
      observation("left", "Shared original"),
      observation("right", "Shared original"),
    ],
    0,
  );
  const rows = await db
    .selectFrom("job_listing")
    .select(["id", "source_listing_id"])
    .orderBy("source_listing_id")
    .execute();
  const left = rows[0].id,
    right = rows[1].id;
  const leftGroup = await membership(left),
    rightGroup = await membership(right);
  expect(leftGroup).toBe(rightGroup);
  const evidence = async () =>
    (
      await db
        .selectFrom("employment_opportunity")
        .select("grouping_evidence")
        .where("id", "=", leftGroup)
        .executeTakeFirstOrThrow()
    ).grouping_evidence;
  const before = JSON.stringify(await evidence());
  expect(before).toContain("approved-job-url-and-hashed-agreement");
  expect(before).toContain("agreementHash");
  expect(before).not.toContain("Shared original");
  expect(before).not.toContain("Source text");
  expect(before).not.toContain("Company");
  const anchor = ((await evidence()) as { anchorListingId: string })
    .anchorListingId;
  const survivor = anchor === left ? right : left;
  const survivorSourceId = anchor === left ? "right" : "left";
  const anchorSourceId = anchor === left ? "left" : "right";
  const revision = (
    await db
      .selectFrom("source_sync_state")
      .select("revision")
      .where("source_key", "=", "fixture")
      .executeTakeFirstOrThrow()
  ).revision;
  await ingest(
    "url-second",
    "url-first",
    [observation(survivorSourceId, "Shared original")],
    revision,
  );
  expect(await membership(survivor)).toBe(leftGroup);
  const tombstone = await db
    .selectFrom("job_listing")
    .select(["original_values", "lifecycle"])
    .where("id", "=", anchor)
    .executeTakeFirstOrThrow();
  expect(tombstone).toMatchObject({
    original_values: null,
    lifecycle: "withdrawn",
  });
  expect(JSON.stringify(await evidence())).toBe(before);
  const nextRevision = (
    await db
      .selectFrom("source_sync_state")
      .select("revision")
      .where("source_key", "=", "fixture")
      .executeTakeFirstOrThrow()
  ).revision;
  await ingest(
    "url-third",
    "url-second",
    [
      observation(survivorSourceId, "Shared original"),
      observation(anchorSourceId, "Shared original"),
    ],
    nextRevision,
  );
  expect(await membership(anchor)).toBe(leftGroup);
  expect(await membership(survivor)).toBe(leftGroup);
  const reappearedRevision = (
    await db
      .selectFrom("source_sync_state")
      .select("revision")
      .where("source_key", "=", "fixture")
      .executeTakeFirstOrThrow()
  ).revision;
  await ingest(
    "url-fourth",
    "url-third",
    [
      observation(survivorSourceId, "Shared original"),
      observation(anchorSourceId, "Conflicting reappearance"),
    ],
    reappearedRevision,
  );
  expect(await membership(anchor)).toBe(leftGroup);
  expect(await membership(survivor)).not.toBe(await membership(anchor));
  const current = await db
    .selectFrom("job_listing")
    .select("original_values")
    .where("id", "=", anchor)
    .executeTakeFirstOrThrow();
  expect(current.original_values).toMatchObject({
    title: "Conflicting reappearance",
    description: `Source text ${anchorSourceId}`,
  });
});

it("retains the opportunity after proven anchor retention deletion and lets Keep separate dominate historical proof", async () => {
  const a = await seed({
    url: "https://jobs.example.org/listing/retained",
    created: new Date("2020-01-01"),
  });
  const b = await seed({ url: "https://jobs.example.org/listing/retained" });
  await reconcile();
  await db
    .updateTable("job_listing")
    .set({
      original_values: null,
      normalized_values: null,
      content_hash: null,
      normalization_metadata: "{}",
      lifecycle: "withdrawn",
      withdrawn_at: new Date(),
      purge_after: new Date(Date.now() + 1000),
    })
    .where("id", "=", a.id)
    .execute();
  await reconcile();
  expect(await membership(b.id)).toBe(a.opportunity);
  await reviewPossibleDuplicate(db, {
    leftListingId: a.id,
    rightListingId: b.id,
    action: "keep-separate",
    reason: "Distinct vacancies verified",
  });
  expect(await membership(a.id)).not.toBe(await membership(b.id));
  const survivorGroup = await membership(b.id);
  await db.deleteFrom("job_listing").where("id", "=", a.id).execute();
  await reconcile();
  expect(await membership(b.id)).toBe(survivorGroup);
});

it("preserves a URL group's opportunity ID when its withdrawn anchor is deleted", async () => {
  const a = await seed({
    url: "https://jobs.example.org/listing/deleted",
    created: new Date("2020-01-01"),
  });
  const b = await seed({ url: "https://jobs.example.org/listing/deleted" });
  await reconcile();
  await db
    .updateTable("job_listing")
    .set({
      original_values: null,
      normalized_values: null,
      content_hash: null,
      normalization_metadata: "{}",
      lifecycle: "withdrawn",
      withdrawn_at: new Date(),
      purge_after: new Date(Date.now() + 1000),
    })
    .where("id", "=", a.id)
    .execute();
  await reconcile();
  await db.deleteFrom("job_listing").where("id", "=", a.id).execute();
  await reconcile();
  expect(await membership(b.id)).toBe(a.opportunity);
});

it("keeps the original opportunity for a live member after a three-member URL star anchor is purged", async () => {
  const seeded = await Promise.all(
    Array.from({ length: 3 }, () =>
      seed({ url: "https://jobs.example.org/listing/three" }),
    ),
  );
  const [a, b, c] = seeded.sort((left, right) =>
    left.id.localeCompare(right.id),
  );
  await db
    .updateTable("employment_opportunity")
    .set({ created_at: new Date("2020-01-01") })
    .where("id", "=", a.opportunity)
    .execute();
  await reconcile();
  expect(await membership(c.id)).toBe(a.opportunity);
  await db
    .updateTable("job_listing")
    .set({
      original_values: null,
      normalized_values: null,
      content_hash: null,
      normalization_metadata: "{}",
      lifecycle: "withdrawn",
      withdrawn_at: new Date(),
      purge_after: new Date(Date.now() + 1000),
    })
    .where("id", "in", [a.id, b.id])
    .execute();
  await reconcile();
  await db.deleteFrom("job_listing").where("id", "=", a.id).execute();
  await reconcile();
  expect(await membership(c.id)).toBe(a.opportunity);
  expect(await membership(b.id)).toBe(a.opportunity);
  const live = await db
    .selectFrom("job_listing")
    .select(["lifecycle", "original_values"])
    .where("id", "=", c.id)
    .executeTakeFirstOrThrow();
  expect(live.lifecycle).toBe("available");
  expect(live.original_values).toMatchObject({
    title: "Développeur logiciel",
    description: "Authored Source description",
  });
  const proof = await db
    .selectFrom("employment_opportunity")
    .select("grouping_evidence")
    .where("id", "=", a.opportunity)
    .executeTakeFirstOrThrow();
  expect(JSON.stringify(proof)).toContain("agreementHash");
  expect(JSON.stringify(proof)).not.toContain("Développeur");
  await reviewPossibleDuplicate(db, {
    leftListingId: b.id,
    rightListingId: c.id,
    action: "keep-separate",
    reason: "Distinct openings verified",
  });
  expect(await membership(b.id)).not.toBe(await membership(c.id));
  await reconcile();
  expect(await membership(b.id)).not.toBe(await membership(c.id));
});
