import { sql, type Insertable } from "kysely";
import { expect } from "vitest";
import type { createDatabase, DatabaseSchema } from "../server/database.js";

export const assertCanonicalCatalog = async (db: ReturnType<typeof createDatabase>): Promise<string> => {
  const tables = (await db.introspection.getTables()).map((table) => table.name);
  for (const name of ["source_sync_state", "ingestion_run", "job_listing", "employment_opportunity",
    "opportunity_membership", "application_destination", "location_claim", "listing_observation",
    "local_override", "change_log"]) expect(tables).toContain(name);

  const time = "2026-01-01T00:00:00Z";
  const run = await db.insertInto("ingestion_run").values({
    source_key: "france-travail", run_key: "schema-fixture", mode: "manual", status: "completed",
    base_checkpoint: null, proposed_checkpoint: "fixture-checkpoint", base_revision: 0,
    manifest: null, started_at: time, completed_at: time,
  }).returning("id").executeTakeFirstOrThrow();
  const values: Insertable<DatabaseSchema["job_listing"]> = {
    source_key: "france-travail", source_listing_id: "fixture-listing",
    upstream_publisher_name: "Fixture publisher", upstream_listing_id: "upstream-1",
    deduplication_fingerprint: "a".repeat(64), content_hash: "b".repeat(64),
    original_values: JSON.stringify({ title: "Fixture title", description: "Fixture body" }),
    normalized_values: "{}", transformation_version: "fixture-v1", lifecycle: "suppressed",
    suppression_reason: "destination-unchecked", first_observed_at: time, last_observed_at: time,
    published_at: null, expires_at: null, withdrawn_at: null, purge_after: null, last_run_id: run.id,
  };
  const listing = await db.insertInto("job_listing").values(values).returning("id").executeTakeFirstOrThrow();
  await expect(db.insertInto("job_listing").values({ ...values, source_key: "la-bonne-alternance" }).execute())
    .rejects.toMatchObject({ code: "23503" });
  await expect(db.insertInto("job_listing").values(values).execute()).rejects.toMatchObject({ code: "23505" });
  await expect(db.insertInto("listing_observation").values({
    source_key: "la-bonne-alternance", run_id: run.id, ordinal: 0, job_listing_id: listing.id,
    source_listing_id: "fixture-listing", content_hash: null, outcome: "accepted", reason_code: null,
  }).execute()).rejects.toMatchObject({ code: "23503" });
  await expect(db.insertInto("change_log").values({
    source_key: null, job_listing_id: listing.id, opportunity_id: null, run_id: run.id,
    origin: "source", action: "listing-created", created_at: time,
  }).execute()).rejects.toMatchObject({ code: "23514" });

  const destination = await db.insertInto("application_destination").values({
    job_listing_id: listing.id, url: "https://fixture.example/apply/1", domain: "fixture.example",
    last_checked_at: null, failure_code: null,
  }).returning("check_status").executeTakeFirstOrThrow();
  expect(destination.check_status).toBe("pending");
  await expect(db.insertInto("application_destination").values({
    job_listing_id: listing.id, url: "http://fixture.example/apply/1", domain: "fixture.example",
    last_checked_at: null, failure_code: null,
  }).execute()).rejects.toMatchObject({ code: "23514" });

  const claim: Insertable<DatabaseSchema["location_claim"]> = {
    job_listing_id: listing.id, original_evidence: JSON.stringify({ label: "Paris fixture" }),
    latitude: 48.8566, longitude: 2.3522, precision: "commune",
  };
  const location = await db.insertInto("location_claim").values(claim).returning("id").executeTakeFirstOrThrow();
  const geometry = await sql<{ latitude: number; longitude: number; srid: number }>`
    select ST_Y(point_geography::geometry) as latitude, ST_X(point_geography::geometry) as longitude,
      ST_SRID(point_geography::geometry) as srid from location_claim where id = ${location.id}
  `.execute(db);
  expect(geometry.rows[0]?.latitude).toBeCloseTo(48.8566);
  expect(geometry.rows[0]?.longitude).toBeCloseTo(2.3522);
  expect(geometry.rows[0]?.srid).toBe(4326);
  for (const invalid of [{ latitude: null, longitude: 2 }, { latitude: 91, longitude: 2 },
    { latitude: 1, longitude: 181 }, { latitude: NaN, longitude: 2 }]) {
    await expect(db.insertInto("location_claim").values({ ...claim, ordinal: 1, ...invalid }).execute())
      .rejects.toThrow();
  }
  await expect(sql`insert into location_claim (job_listing_id, original_evidence, precision, point_geography)
    values (${listing.id}, '{}'::jsonb, 'unknown', ST_SetSRID(ST_MakePoint(2, 48), 4326)::geography)`
    .execute(db)).rejects.toThrow();

  const opportunity = await db.insertInto("employment_opportunity").values({
    earliest_published_at: null, created_at: time,
  }).returning("id").executeTakeFirstOrThrow();
  await db.insertInto("opportunity_membership").values({
    job_listing_id: listing.id, opportunity_id: opportunity.id, joined_at: time,
  }).execute();
  await expect(db.insertInto("opportunity_membership").values({
    job_listing_id: listing.id, opportunity_id: opportunity.id, joined_at: time,
  }).execute()).rejects.toMatchObject({ code: "23505" });
  const override: Insertable<DatabaseSchema["local_override"]> = {
    job_listing_id: listing.id, opportunity_id: null, kind: "hide", value: null,
    reason: "Fixture restore decision", created_at: time, cleared_at: null,
  };
  await expect(db.insertInto("local_override").values({ ...override, opportunity_id: opportunity.id }).execute())
    .rejects.toMatchObject({ code: "23514" });
  await expect(db.insertInto("local_override").values({ ...override, job_listing_id: null }).execute())
    .rejects.toMatchObject({ code: "23514" });
  await db.insertInto("local_override").values(override).execute();

  await db.insertInto("source_sync_state").values({
    source_key: "france-travail", checkpoint: null, last_complete_at: null, source_view_updated_at: null,
  }).execute();
  await expect(db.transaction().execute(async (transaction) => {
    await transaction.updateTable("job_listing").set({ original_values: '{"title":"should roll back"}' })
      .where("id", "=", listing.id).execute();
    await transaction.updateTable("source_sync_state").set({ checkpoint: "should-roll-back", revision: 1 })
      .where("source_key", "=", "france-travail").execute();
    throw new Error("Injected transaction failure");
  })).rejects.toThrow("Injected transaction failure");
  expect((await db.selectFrom("job_listing").select("original_values").where("id", "=", listing.id)
    .executeTakeFirstOrThrow()).original_values).toEqual({ title: "Fixture title", description: "Fixture body" });
  expect((await db.selectFrom("source_sync_state").select(["checkpoint", "revision"])
    .where("source_key", "=", "france-travail").executeTakeFirstOrThrow()))
    .toEqual({ checkpoint: null, revision: 0 });

  const withdrawnAt = "2026-01-02T00:00:00Z";
  const purgeAfter = "2026-04-02T00:00:00Z";
  await expect(db.updateTable("job_listing").set({ lifecycle: "withdrawn",
    withdrawn_at: withdrawnAt, purge_after: purgeAfter }).where("id", "=", listing.id).execute())
    .rejects.toMatchObject({ code: "23514" });
  // These SQL checks cover storage constraints, not the still-unimplemented ingestion module.
  await db.transaction().execute(async (transaction) => {
    await transaction.deleteFrom("application_destination").where("job_listing_id", "=", listing.id).execute();
    await transaction.deleteFrom("location_claim").where("job_listing_id", "=", listing.id).execute();
    await transaction.updateTable("job_listing").set({
      lifecycle: "withdrawn", withdrawn_at: withdrawnAt, purge_after: purgeAfter,
      content_hash: null, original_values: null, normalized_values: null, normalization_metadata: "{}",
    }).where("id", "=", listing.id).execute();
  });
  const tombstone = await db.selectFrom("job_listing").select([
    "original_values", "normalization_metadata", "upstream_publisher_name", "deduplication_fingerprint",
  ]).where("id", "=", listing.id).executeTakeFirstOrThrow();
  expect(tombstone).toEqual({ original_values: null, normalization_metadata: {},
    upstream_publisher_name: "Fixture publisher", deduplication_fingerprint: "a".repeat(64) });
  return listing.id;
};
