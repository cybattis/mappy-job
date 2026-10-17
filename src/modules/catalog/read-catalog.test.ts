import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql, type Kysely } from "kysely";
import { beforeAll, afterAll, beforeEach, expect, it } from "vitest";
import { createDatabase, type DatabaseSchema } from "../../server/database.js";
import { runMigrations } from "../../server/commands/migrate.js";
import { startIsolatedPostgis, type IsolatedDatabase } from "../../test/postgis-harness.js";
import { FixtureAdapter } from "../source-ingestion/fixture-adapter.js";
import { ingestFixture } from "../source-ingestion/ingest-fixture.js";
import { createCatalog } from "./read-catalog.js";

let isolated: IsolatedDatabase;
let db: Kysely<DatabaseSchema>;
let backupDir: string;
const policy = {
  permittedApplicationHostnames: ["jobs.example.org"], permittedOriginalHostnames: ["jobs.example.org"],
  applicationUrlRules: [{ hostname: "jobs.example.org", path: /^\/apply\/[a-z0-9-]+$/ }],
  originalUrlRules: [{ hostname: "jobs.example.org", path: /^\/listing\/[a-z0-9-]+$/ }],
};
const observation = (id: string) => ({ kind: "listing" as const, sourceListingId: id, values: {
  title: `Engineer ${id}`, description: "Approved description", employerName: "Employer",
  publishedAt: "2026-01-01T00:00:00Z", updatedAt: null, expiresAt: null,
  originalUrl: `https://jobs.example.org/listing/${id}`,
  applicationUrls: [`https://jobs.example.org/apply/${id}`], contractCode: "CDI",
  occupationCodes: ["M1805"], workLocationMode: "on-site" as const,
  location: { label: "Paris", communeCode: "75056", postalCode: "75001", latitude: 48.8566,
    longitude: 2.3522, precision: "commune" as const },
  upstreamPublisher: { name: "Upstream publisher", listingId: `up-${id}` },
} });

beforeAll(async () => {
  isolated = await startIsolatedPostgis();
  backupDir = await mkdtemp(join(tmpdir(), "catalog-read-"));
  await runMigrations(isolated.connectionString, backupDir, {
    create: isolated.createBackup, verify: isolated.verifyBackup,
  });
  db = createDatabase(isolated.connectionString);
}, 60_000);
afterAll(async () => {
  await db?.destroy();
  await isolated?.stop();
  if (backupDir) await rm(backupDir, { recursive: true, force: true });
});
beforeEach(async () => {
  await sql`truncate source_sync_state, ingestion_run, job_listing, employment_opportunity cascade`.execute(db);
  await db.deleteFrom("source_registry").where("source_key", "=", "fixture").execute();
  await db.updateTable("source_registry").set({ terms_version: "owner-confirmed-at-runtime",
    allowed_operations: "authenticated API ingestion, normalization, local display, application linking" })
    .where("source_key", "=", "france-travail").execute();
  await db.insertInto("source_registry").values({ source_key: "fixture", display_name: "Offline fixture",
    permission_status: "offline-fixture", terms_version: "fixture-only-v1",
    allowed_operations: "offline fixture collection", permitted_domains: "jobs.example.org",
    cadence: "explicit offline runs only", retention_policy: "fixture", attribution: "Synthetic fixture" }).execute();
});
const ingest = async () => ingestFixture({ database: db, policy, acceptedTermsVersion: "fixture-only-v1",
  request: { runId: "catalog-run", mode: "manual", checkpoint: null }, baseRevision: 0,
  adapter: new FixtureAdapter([{ previousCheckpoint: null, observations: [observation("one"), observation("two")],
    manifest: { scope: "complete", complete: true, expectedPartitions: ["fixture"],
      completedPartitions: ["fixture"], sourceUpdatedAt: null, proposedCheckpoint: "one" } }]),
});
const fixtureCatalog = () => createCatalog(db, {}, { includeFixture: true });
const trust = async (id: string) => {
  await db.updateTable("job_listing").set({ lifecycle: "available", suppression_reason: null })
    .where("source_listing_id", "=", id).execute();
  const row = await db.selectFrom("job_listing").select("id").where("source_listing_id", "=", id).executeTakeFirstOrThrow();
  await db.updateTable("application_destination").set({ check_status: "valid", last_checked_at: new Date() })
    .where("job_listing_id", "=", row.id).execute();
  return row.id;
};

it("hides pending fixture destinations, then exposes only explicitly trusted current evidence", async () => {
  await ingest();
  const catalog = fixtureCatalog();
  expect((await catalog.list()).items).toEqual([]);
  const firstId = await trust("one");
  expect((await createCatalog(db).list()).items).toEqual([]);
  const cards = await catalog.list({ limit: 1 });
  expect(cards.items).toMatchObject([{ title: "Engineer one" }]);
  expect(cards.nextCursor).toBeNull();
  const detail = await catalog.detail(cards.items[0].id);
  expect(detail?.listings).toMatchObject([{ id: firstId, source: { key: "fixture", attribution: "Synthetic fixture",
    termsVersion: "fixture-only-v1", license: null },
    upstreamPublisher: { name: "Upstream publisher", listingId: "up-one" },
    lifecycle: "available", title: "Engineer one", description: "Approved description", employerName: "Employer",
    publishedAt: "2026-01-01T00:00:00.000Z", transformationVersion: "prepare-v2",
    normalized: { contractCode: "CDI", occupationCodes: ["M1805"], workLocationMode: "on-site" },
    applicationDestination: { url: "https://jobs.example.org/apply/one" },
    location: { label: "Paris", communeCode: "75056", postalCode: "75001", latitude: 48.85637977,
      longitude: 2.35248592, precision: "commune" } }]);
  const stored = await db.selectFrom("job_listing").select("last_observed_at")
    .where("id", "=", firstId).executeTakeFirstOrThrow();
  const checked = await db.selectFrom("application_destination").select("last_checked_at")
    .where("job_listing_id", "=", firstId).executeTakeFirstOrThrow();
  expect(detail?.listings[0].lastObservedAt).toBe(stored.last_observed_at.toISOString());
  expect(detail?.listings[0].destinationCheckedAt).toBe(checked.last_checked_at?.toISOString());
  expect(detail?.listings[0].originalUrl).toBe("https://jobs.example.org/listing/one");
  expect(detail?.listings[0]).not.toHaveProperty("applicationUrls");
  expect(detail?.listings[0].normalizationMetadata.originalUrl).toEqual({ version: "prepare-v2", status: "known" });
});

it("links La bonne alternance service terms without trusting ingested license URLs", async () => {
  await ingest();
  const listingId = await trust("one");
  const now = new Date();
  await db.updateTable("source_registry").set({ permission_status: "approved",
    allowed_operations: "jobs API ingestion, normalization, local display, application linking",
    permitted_domains: "labonnealternance.apprentissage.beta.gouv.fr, jobs.example.org" })
    .where("source_key", "=", "la-bonne-alternance").execute();
  await db.insertInto("source_sync_state").values({ source_key: "la-bonne-alternance", checkpoint: "one",
    revision: 1, last_complete_at: now, source_view_updated_at: now }).execute();
  const { id: _fixtureId, ...fixtureValues } = await db.selectFrom("job_listing").selectAll()
    .where("id", "=", listingId).executeTakeFirstOrThrow();
  const listing = await db.insertInto("job_listing").values({ ...fixtureValues, source_key: "la-bonne-alternance",
    last_run_id: null, original_values: JSON.stringify({ ...observation("one").values, licenseUrl: "https://evil.example/license" }),
    normalized_values: JSON.stringify(fixtureValues.normalized_values), normalization_metadata: JSON.stringify(fixtureValues.normalization_metadata),
  }).returning("id").executeTakeFirstOrThrow();
  const opportunity = await db.insertInto("employment_opportunity").values({ created_at: now }).returning("id").executeTakeFirstOrThrow();
  await db.insertInto("opportunity_membership").values({ job_listing_id: listing.id, opportunity_id: opportunity.id, joined_at: now }).execute();
  await db.insertInto("application_destination").values({ job_listing_id: listing.id, url: "https://jobs.example.org/apply/one",
    domain: "jobs.example.org", check_status: "valid", last_checked_at: now }).execute();
  expect((await createCatalog(db).detail(opportunity.id))?.listings[0].source.license).toEqual({
    label: "La bonne alternance CGU / Licence Ouverte 2.0", url: "https://api.apprentissage.beta.gouv.fr/fr/cgu",
  });
  for (const lastComplete of [null, new Date(Date.now() - 37 * 3600_000)]) {
    await db.updateTable("source_sync_state").set({ last_complete_at: lastComplete })
      .where("source_key", "=", "la-bonne-alternance").execute();
    expect(await createCatalog(db).detail(opportunity.id)).toBeNull();
    expect((await createCatalog(db).list()).items).toEqual([]);
  }
  await db.updateTable("source_sync_state").set({ last_complete_at: now,
    source_view_updated_at: new Date(Date.now() - 37 * 3600_000) })
    .where("source_key", "=", "la-bonne-alternance").execute();
  expect(await createCatalog(db).detail(opportunity.id)).toBeNull();
  expect((await createCatalog(db).list()).items).toEqual([]);
});
it("pages eligible opportunities and excludes expired, stale, hidden, and unchecked ones", async () => {
  await ingest();
  const catalog = fixtureCatalog();
  await trust("one");
  const second = await trust("two");
  const firstPage = await catalog.list({ limit: 1 });
  expect(firstPage.items).toHaveLength(1);
  expect(firstPage.nextCursor).not.toBeNull();
  expect((await catalog.list({ limit: 1, cursor: firstPage.nextCursor! })).items).toHaveLength(1);
  await db.updateTable("application_destination").set({ last_checked_at: new Date(Date.now() - 25 * 3600_000) })
    .where("job_listing_id", "=", second).execute();
  expect((await catalog.list()).items).toHaveLength(1);
  await db.updateTable("application_destination").set({ last_checked_at: new Date() }).where("job_listing_id", "=", second).execute();
  await db.updateTable("job_listing").set({ expires_at: new Date(Date.now() - 1000) }).where("id", "=", second).execute();
  expect((await catalog.list()).items).toHaveLength(1);
  await db.updateTable("job_listing").set({ expires_at: null, last_observed_at: new Date(Date.now() - 25 * 3600_000) })
    .where("id", "=", second).execute();
  expect((await catalog.list()).items).toHaveLength(1);
  await db.updateTable("job_listing").set({ last_observed_at: new Date() }).where("id", "=", second).execute();
  await db.insertInto("local_override").values({ job_listing_id: second, opportunity_id: null, kind: "hide",
    reason: "private owner", value: null, created_at: new Date(), cleared_at: null }).execute();
  expect((await catalog.list()).items).toHaveLength(1);
  const hiddenOpportunity = await db.selectFrom("opportunity_membership").select("opportunity_id")
    .where("job_listing_id", "=", second).executeTakeFirstOrThrow();
  expect(await catalog.detail(hiddenOpportunity.opportunity_id)).toBeNull();
  expect(await catalog.detail("not-a-uuid")).toBeNull();
  await expect(catalog.list({ limit: 51 })).rejects.toThrow("Invalid catalog pagination");
});

it("hides catalog immediately when permission is revoked or complete sync becomes stale", async () => {
  await ingest();
  const listingId = await trust("one");
  const catalog = fixtureCatalog();
  const opportunity = await db.selectFrom("opportunity_membership").select("opportunity_id")
    .where("job_listing_id", "=", listingId).executeTakeFirstOrThrow();
  expect(await catalog.detail(opportunity.opportunity_id)).not.toBeNull();
  await db.updateTable("source_registry").set({ permission_status: "revoked" })
    .where("source_key", "=", "fixture").execute();
  expect(await catalog.detail(opportunity.opportunity_id)).toBeNull();
  expect((await catalog.list()).items).toEqual([]);
  await db.updateTable("source_registry").set({ permission_status: "offline-fixture" })
    .where("source_key", "=", "fixture").execute();
  await db.updateTable("source_sync_state").set({ last_complete_at: new Date(Date.now() - 25 * 3600_000) })
    .where("source_key", "=", "fixture").execute();
  expect(await catalog.detail(opportunity.opportunity_id)).toBeNull();
  expect((await catalog.list()).items).toEqual([]);
});

it("displays placeholder terms without acceptance but blocks invalid or revoked registry", async () => {
  const now = new Date();
  await db.updateTable("source_registry").set({ permission_status: "approved", terms_version: "owner-confirmed-at-runtime" })
    .where("source_key", "=", "france-travail").execute();
  await db.insertInto("source_sync_state").values({ source_key: "france-travail", checkpoint: "one",
    revision: 1, last_complete_at: now, source_view_updated_at: now }).execute();
  const listing = await db.insertInto("job_listing").values({
    source_key: "france-travail", source_listing_id: "Test01", transformation_version: "test",
    lifecycle: "available", suppression_reason: null, first_observed_at: now, last_observed_at: now,
    original_values: JSON.stringify({ title: "Offline contract test", employerName: "Test employer" }),
  }).returning("id").executeTakeFirstOrThrow();
  const opportunity = await db.insertInto("employment_opportunity").values({ created_at: now })
    .returning("id").executeTakeFirstOrThrow();
  await db.insertInto("opportunity_membership").values({ job_listing_id: listing.id,
    opportunity_id: opportunity.id, joined_at: now }).execute();
  await db.insertInto("application_destination").values({ job_listing_id: listing.id,
    url: "https://candidat.francetravail.fr/offres/recherche/detail/Test01", domain: "candidat.francetravail.fr",
    check_status: "valid", last_checked_at: now }).execute();
  expect((await createCatalog(db).detail(opportunity.id))?.listings[0].source.termsVersion)
    .toBe("owner-confirmed-at-runtime");
  expect((await createCatalog(db).detail(opportunity.id))?.listings[0].source.license).toEqual({
    label: "France Travail listing-database license",
    url: "https://francetravail.io/api-peio/v2/pages/page?slug=produits-partages/documentation/conditions-dutilisation-api/licence-offres-emploi",
  });
  expect((await createCatalog(db).list()).items).toHaveLength(1);
  expect(await createCatalog(db, { "france-travail": "ft-test-v2" }).detail(opportunity.id)).not.toBeNull();
  const accepted = createCatalog(db, { "france-travail": "ft-test-v1" });
  expect((await accepted.detail(opportunity.id))?.listings[0].source.key).toBe("france-travail");
  await db.updateTable("source_registry").set({ permitted_domains: "api.francetravail.io, francetravail.fr" })
    .where("source_key", "=", "france-travail").execute();
  expect(await accepted.detail(opportunity.id)).toBeNull();
  expect((await accepted.list()).items).toEqual([]);
  await db.updateTable("source_registry").set({ permitted_domains: "api.francetravail.io, francetravail.fr, candidat.francetravail.fr" })
    .where("source_key", "=", "france-travail").execute();
  expect((await accepted.detail(opportunity.id))?.listings[0].source.key).toBe("france-travail");
  await db.updateTable("source_registry").set({ permission_status: "revoked" })
    .where("source_key", "=", "france-travail").execute();
  expect(await accepted.detail(opportunity.id)).toBeNull();
  expect((await accepted.list()).items).toEqual([]);
  await db.updateTable("source_registry").set({ permission_status: "approved", allowed_operations: "removed" })
    .where("source_key", "=", "france-travail").execute();
  expect(await accepted.detail(opportunity.id)).toBeNull();
  expect((await accepted.list()).items).toEqual([]);
});

it("checks past 32 unsafe destinations before selecting a safe one", async () => {
  await ingest();
  const listingId = await trust("one");
  const checkedAt = new Date();
  for (let index = 1; index <= 33; index++) {
    await db.insertInto("application_destination").values({
      id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
      job_listing_id: listingId,
      url: `https://jobs.example.org/apply/unsafe-${index}?token=private`,
      domain: "jobs.example.org", check_status: "valid", last_checked_at: checkedAt,
      failure_code: null,
    }).execute();
  }
  const opportunity = await db.selectFrom("opportunity_membership").select("opportunity_id")
    .where("job_listing_id", "=", listingId).executeTakeFirstOrThrow();
  expect((await fixtureCatalog().detail(opportunity.opportunity_id))?.listings[0]
    .applicationDestination.url).toBe("https://jobs.example.org/apply/one");
});

it("scans past an unsafe candidate before returning the next verified card", async () => {
  await ingest();
  const unsafe = await trust("one");
  const safe = await trust("two");
  const first = "00000000-0000-4000-8000-000000000001";
  const second = "00000000-0000-4000-8000-000000000002";
  for (const id of [first, second]) await db.insertInto("employment_opportunity").values({ id,
    created_at: new Date() }).execute();
  await db.updateTable("opportunity_membership").set({ opportunity_id: first })
    .where("job_listing_id", "=", unsafe).execute();
  await db.updateTable("opportunity_membership").set({ opportunity_id: second })
    .where("job_listing_id", "=", safe).execute();
  await db.updateTable("application_destination").set({ url: "https://jobs.example.org/apply/one?secret=hidden" })
    .where("job_listing_id", "=", unsafe).execute();
  const result = await fixtureCatalog().list({ limit: 1 });
  expect(result.items).toMatchObject([{ id: second, title: "Engineer two" }]);
  expect(result.nextCursor).toBeNull();
});

it("does not expose unsafe destination URLs even if a row claims a valid check", async () => {
  await ingest();
  const listingId = await trust("one");
  const opportunity = await db.selectFrom("opportunity_membership").select("opportunity_id")
    .where("job_listing_id", "=", listingId).executeTakeFirstOrThrow();
  await db.updateTable("application_destination")
    .set({ url: "https://jobs.example.org/apply/one?token=secret", check_status: "valid" })
    .where("job_listing_id", "=", listingId).execute();
  expect(await fixtureCatalog().detail(opportunity.opportunity_id)).toBeNull();
  await db.updateTable("application_destination").set({ url: "https://evil.example/apply/one" })
    .where("job_listing_id", "=", listingId).execute();
  expect(await fixtureCatalog().detail(opportunity.opportunity_id)).toBeNull();
});

it("returns only closed curated details and approved detail disclosures", async () => {
  await ingest();
  const id = await trust("one");
  const details = { territory: "france", territoryEvidence: "commune",
    sections: [{ key: "salary", values: ["Original salary"] }], omitted: ["contacts"] };
  await db.updateTable("job_listing").set({
    original_values: JSON.stringify({ ...observation("one").values, details }),
    normalized_values: JSON.stringify({ updatedAt: "2026-01-03T00:00:00.000Z" }),
    normalization_metadata: JSON.stringify({ "details.salary": { version: "prepare-v2", status: "redacted", transformation: "contact redaction", secret: "hidden" },
      "details.unapproved": { status: "known" }, details: { raw: "secret" } }),
  }).where("id", "=", id).execute();
  const catalog = fixtureCatalog();
  const opportunityId = (await catalog.list()).items[0].id;
  const listing = (await catalog.detail(opportunityId))!.listings[0];
  expect(listing.details).toEqual(details);
  expect(listing.updatedAt).toBe("2026-01-03T00:00:00.000Z");
  expect(listing.normalizationMetadata).toEqual({ "details.salary": {
    version: "prepare-v2", status: "redacted", transformation: "contact redaction",
  } });
  await db.updateTable("job_listing").set({ original_values: JSON.stringify({ ...observation("one").values,
    details: { ...details, rawProviderContacts: "secret" } }) }).where("id", "=", id).execute();
  expect((await catalog.detail(opportunityId))!.listings[0].details).toBeNull();
});

it.each([null, new Date(Date.now() - 48 * 3600_000)])(
  "reads current checked France Travail observations without a current complete reconciliation (%s)", async (lastComplete) => {
    await ingest();
    const id = await trust("one");
    const fixture = await db.selectFrom("job_listing").selectAll().where("id", "=", id).executeTakeFirstOrThrow();
    const { id: _id, ...values } = fixture;
    await db.insertInto("source_sync_state").values({ source_key: "france-travail", last_complete_at: lastComplete,
      checkpoint: null, revision: 1, source_view_updated_at: null }).execute();
    const listing = await db.insertInto("job_listing").values({ ...values, source_key: "france-travail",
      source_listing_id: "Partial01", last_run_id: null, original_values: JSON.stringify(fixture.original_values),
      normalized_values: JSON.stringify(fixture.normalized_values), normalization_metadata: JSON.stringify(fixture.normalization_metadata),
    }).returning("id").executeTakeFirstOrThrow();
    const opportunity = await db.insertInto("employment_opportunity").values({ created_at: new Date() }).returning("id").executeTakeFirstOrThrow();
    await db.insertInto("opportunity_membership").values({ job_listing_id: listing.id, opportunity_id: opportunity.id, joined_at: new Date() }).execute();
    await db.insertInto("application_destination").values({ job_listing_id: listing.id,
      url: "https://candidat.francetravail.fr/offres/recherche/detail/Partial01", domain: "candidat.francetravail.fr",
      check_status: "valid", last_checked_at: new Date() }).execute();
    const catalog = createCatalog(db);
    const visible = async () => {
      expect((await catalog.list()).items.map((item) => item.id)).toEqual([opportunity.id]);
      expect((await catalog.detail(opportunity.id))?.listings.map((item) => item.id)).toEqual([listing.id]);
    };
    const hidden = async () => {
      expect((await catalog.list()).items).toEqual([]);
      expect(await catalog.detail(opportunity.id)).toBeNull();
    };
    await visible();
    await db.transaction().execute(async (transaction) => {
      await sql`update job_listing set last_observed_at = now() - interval '24 hours' where id = ${listing.id}::uuid`.execute(transaction);
      const atBoundary = createCatalog(transaction);
      expect((await atBoundary.list()).items).toEqual([]);
      expect(await atBoundary.detail(opportunity.id)).toBeNull();
    });
    for (const timestamp of [new Date(Date.now() - 25 * 3600_000), new Date(Date.now() + 3600_000)]) {
      await db.updateTable("job_listing").set({ last_observed_at: timestamp }).where("id", "=", listing.id).execute();
      await hidden();
    }
    await db.updateTable("job_listing").set({ last_observed_at: new Date() }).where("id", "=", listing.id).execute();
    for (const timestamp of [new Date(Date.now() - 25 * 3600_000), new Date(Date.now() + 3600_000)]) {
      await db.updateTable("application_destination").set({ last_checked_at: timestamp }).where("job_listing_id", "=", listing.id).execute();
      await hidden();
    }
    await db.updateTable("application_destination").set({ last_checked_at: new Date(), check_status: "pending" }).where("job_listing_id", "=", listing.id).execute();
    await hidden();
    await db.updateTable("application_destination").set({ check_status: "valid" }).where("job_listing_id", "=", listing.id).execute();
    await db.updateTable("job_listing").set({ suppression_reason: "owner" }).where("id", "=", listing.id).execute();
    await hidden();
    await db.updateTable("job_listing").set({ suppression_reason: null, expires_at: new Date(Date.now() - 1000) }).where("id", "=", listing.id).execute();
    await hidden();
    await db.updateTable("job_listing").set({ expires_at: null }).where("id", "=", listing.id).execute();
    await visible();
    await db.updateTable("source_registry").set({ permission_status: "revoked" }).where("source_key", "=", "france-travail").execute();
    await hidden();
    await db.updateTable("source_registry").set({ permission_status: "approved" }).where("source_key", "=", "france-travail").execute();
    await db.insertInto("local_override").values({ job_listing_id: listing.id, opportunity_id: null,
      kind: "hide", reason: "Owner hide", value: null, created_at: new Date(), cleared_at: null }).execute();
    await hidden();
    const state = await db.selectFrom("source_sync_state").selectAll().where("source_key", "=", "france-travail").executeTakeFirstOrThrow();
    expect(state.last_complete_at).toEqual(lastComplete);
    expect(state.checkpoint).toBeNull();
    expect(state.source_view_updated_at).toBeNull();
  },
);
