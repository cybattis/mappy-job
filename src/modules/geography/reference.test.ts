import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { sql } from "kysely";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readPinnedGeographyReference } from "./reference.js";
import {
  resolveLocationEvidence,
  writeResolvedLocationClaim,
} from "./resolve-location.js";
import { drainGeocodingQueue, geocodingStatus } from "./geocode.js";
import { rebuildGeography } from "../../server/commands/rebuild-geography.js";
import { createDatabase } from "../../server/database.js";
import { runMigrations } from "../../server/commands/migrate.js";
import {
  startIsolatedPostgis,
  type IsolatedDatabase,
} from "../../test/postgis-harness.js";

let isolated: IsolatedDatabase;
let database: ReturnType<typeof createDatabase>;
let backupDir: string;
beforeAll(async () => {
  isolated = await startIsolatedPostgis();
  backupDir = await mkdtemp(join(tmpdir(), "geography-reference-"));
  await runMigrations(isolated.connectionString, backupDir, {
    create: isolated.createBackup,
    verify: isolated.verifyBackup,
  });
  database = createDatabase(isolated.connectionString);
}, 60_000);
afterAll(async () => {
  await database?.destroy();
  await isolated?.stop();
  if (backupDir) await rm(backupDir, { recursive: true, force: true });
});

it("validates the complete pinned bundle, identity strings and overseas coverage", async () => {
  const { payload, manifest } = await readPinnedGeographyReference();
  expect(payload.communes).toHaveLength(34920);
  expect(payload.postalPairs).toHaveLength(35359);
  expect(payload.communes.find((row) => row.code === "01001")?.code).toBe(
    "01001",
  );
  expect(manifest.overseas).toEqual({
    "971": 32,
    "972": 34,
    "973": 22,
    "974": 24,
    "976": 17,
  });
  expect(
    payload.communes.filter(
      (row) => row.pointMethod === "ign-polygon-point-on-surface",
    ),
  ).toHaveLength(6);
});
it("loads official references with longitude first and preserves postal ambiguity", async () => {
  const { rows } = await sql<{
    code: string;
    latitude: number;
    longitude: number;
    x: number;
    y: number;
  }>`
    select code,latitude,longitude,ST_X(point_geography::geometry) x,ST_Y(point_geography::geometry) y
    from geography_commune where code in ('97411','97611','97302','97209','97105')`.execute(
    database,
  );
  expect(rows).toHaveLength(5);
  for (const row of rows) {
    expect(row.x).toBe(row.longitude);
    expect(row.y).toBe(row.latitude);
  }
  expect(rows.find((row) => row.code === "97411")).toMatchObject({
    latitude: expect.any(Number),
    longitude: expect.any(Number),
  });
  expect(rows.find((row) => row.code === "97411")!.latitude).toBeLessThan(0);
  expect(rows.find((row) => row.code === "97411")!.longitude).toBeGreaterThan(
    50,
  );
  const ambiguous = await sql<{
    count: string;
  }>`select count(*) count from geography_postal where postal_code='01500'`.execute(
    database,
  );
  expect(Number(ambiguous.rows[0].count)).toBeGreaterThan(1);
  const count = await sql<{
    count: string;
  }>`select count(*) count from geography_commune`.execute(database);
  expect(Number(count.rows[0].count)).toBe(34920);
});

it("resolves commune evidence to official approximate points without changing Source evidence", async () => {
  const evidence = {
    label: "Saint-Denis",
    communeCode: "97411",
    postalCode: "97400",
    latitude: null,
    longitude: null,
    precision: "commune" as const,
  };
  const original = structuredClone(evidence);
  const resolved = await resolveLocationEvidence(database, evidence);
  expect(resolved).toMatchObject({
    communeCode: "97411",
    precision: "commune",
    transformationVersion: "geography-v1",
    needsGeocoding: false,
  });
  expect(resolved.latitude).toBeLessThan(0);
  expect(resolved.longitude).toBeGreaterThan(50);
  expect(evidence).toEqual(original);
  const paris = await resolveLocationEvidence(database, {
    ...evidence,
    communeCode: "75056",
    postalCode: "75001",
  });
  expect(paris).toMatchObject({ communeCode: "75056", precision: "commune" });
});

it("keeps ambiguous postal evidence broad but preserves an explicit Source workplace point", async () => {
  const evidence = {
    label: "01500",
    communeCode: null,
    postalCode: "01500",
    latitude: null,
    longitude: null,
    precision: "postal-ambiguous" as const,
  };
  expect(await resolveLocationEvidence(database, evidence)).toMatchObject({
    communeCode: null,
    precision: "postal-ambiguous",
    latitude: null,
    longitude: null,
  });
  expect(
    await resolveLocationEvidence(database, {
      ...evidence,
      latitude: 45.96,
      longitude: 5.36,
      precision: "point",
    }),
  ).toMatchObject({ precision: "point", latitude: 45.96, longitude: 5.36 });
});

it("queues only explicit address evidence and refuses to promote broad Source coordinates", async () => {
  const broad = {
    label: "Île-de-France",
    communeCode: null,
    postalCode: null,
    latitude: 48.85,
    longitude: 2.35,
    precision: "region" as const,
  };
  expect(await resolveLocationEvidence(database, broad)).toMatchObject({
    precision: "region",
    latitude: null,
    longitude: null,
    needsGeocoding: false,
  });
  expect(
    await resolveLocationEvidence(database, {
      ...broad,
      label: "10 rue de Rivoli",
      communeCode: "75056",
      postalCode: "75001",
      latitude: null,
      longitude: null,
      precision: "address",
    }),
  ).toMatchObject({
    precision: "unknown",
    latitude: null,
    longitude: null,
    needsGeocoding: true,
  });
});

const addressEvidence = {
  label: "SOURCE_ADDRESS_SENTINEL",
  communeCode: "75056",
  postalCode: "75001",
  latitude: null,
  longitude: null,
  precision: "address" as const,
};
async function queueAddress(id: string, clear = true) {
  if (clear)
    await sql`truncate job_listing,geocoding_cache cascade`.execute(database);
  await database
    .updateTable("source_registry")
    .set({ permission_status: "approved" })
    .where("source_key", "=", "france-travail")
    .execute();
  const listing = (
    await sql<{
      id: string;
    }>`insert into job_listing(source_key,source_listing_id,transformation_version,lifecycle,
    suppression_reason,first_observed_at,last_observed_at)
    values('france-travail',${id},'prepare-v2','suppressed','destination-unchecked',now(),now()) returning id`.execute(
      database,
    )
  ).rows[0].id;
  return writeResolvedLocationClaim(database, listing, addressEvidence);
}
const geocoderResponse = () =>
  Response.json({
    features: [
      {
        geometry: { type: "Point", coordinates: [2.35, 48.86] },
        properties: {
          citycode: "75056",
          postcode: "75001",
          type: "housenumber",
          score: 0.9,
          id: "75056_test",
        },
      },
    ],
  });

it("geocodes a queued claim, preserves Source evidence and caches only validated results", async () => {
  const claimId = await queueAddress("address-one");
  const fetcher = vi.fn(async () => geocoderResponse());
  const sleep = vi.fn(async () => {});
  expect(
    await drainGeocodingQueue(database, { fetch: fetcher, sleep }),
  ).toEqual({ processed: 1, failed: 0, deferred: 0 });
  const claim = await database
    .selectFrom("location_claim")
    .selectAll()
    .where("id", "=", claimId)
    .executeTakeFirstOrThrow();
  expect(claim).toMatchObject({
    original_evidence: addressEvidence,
    precision: "address",
    latitude: 48.86,
    longitude: 2.35,
    transformation_version: "ign-address-geography-v1",
  });
  const cache = await database
    .selectFrom("geocoding_cache")
    .selectAll()
    .execute();
  expect(cache).toHaveLength(1);
  expect(JSON.stringify(cache)).not.toContain("SOURCE_ADDRESS_SENTINEL");
  await queueAddress("address-two", false);
  await drainGeocodingQueue(database, { fetch: fetcher, sleep });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(sleep).toHaveBeenCalledWith(1000);
});

it("defers temporary failures with bounded attempts and exposes fixed diagnostics", async () => {
  await queueAddress("address-retry");
  const now = new Date();
  const fetcher = vi.fn(
    async () =>
      new Response("PRIVATE_PROVIDER_BODY", {
        status: 429,
        headers: { "retry-after": "2" },
      }),
  );
  expect(
    await drainGeocodingQueue(database, {
      fetch: fetcher,
      sleep: async () => {},
      now: () => now,
    }),
  ).toEqual({ processed: 0, failed: 0, deferred: 1 });
  const queue = await database
    .selectFrom("geocoding_queue")
    .selectAll()
    .executeTakeFirstOrThrow();
  expect(queue.attempts).toBe(1);
  expect(queue.next_run_at.getTime()).toBeGreaterThanOrEqual(
    now.getTime() + 2000,
  );
  expect(JSON.stringify(queue)).not.toMatch(
    /PRIVATE_PROVIDER_BODY|SOURCE_ADDRESS_SENTINEL/,
  );
  const exhausted = new Date(now.getTime() + 100_000);
  await database
    .updateTable("geocoding_queue")
    .set({ attempts: 3, next_run_at: now })
    .execute();
  expect(
    await drainGeocodingQueue(database, {
      fetch: fetcher,
      sleep: async () => {},
      now: () => exhausted,
    }),
  ).toEqual({ processed: 0, failed: 1, deferred: 0 });
  expect(await geocodingStatus(database)).toEqual({
    pending: 0,
    failed: 1,
    lastError: "GEOCODER_TEMPORARY_HTTP",
  });
});

it("rejects conflicting geocoder evidence and stale queue completions", async () => {
  const claimId = await queueAddress("address-conflict");
  const conflict = vi.fn(async () =>
    Response.json({
      features: [
        {
          geometry: { type: "Point", coordinates: [2.35, 48.86] },
          properties: {
            citycode: "97411",
            postcode: "97400",
            type: "housenumber",
            score: 0.99,
          },
        },
      ],
    }),
  );
  expect(
    (
      await drainGeocodingQueue(database, {
        fetch: conflict,
        sleep: async () => {},
      })
    ).failed,
  ).toBe(1);
  expect(
    await database
      .selectFrom("location_claim")
      .select(["latitude", "longitude"])
      .where("id", "=", claimId)
      .executeTakeFirstOrThrow(),
  ).toEqual({ latitude: null, longitude: null });
  await queueAddress("address-stale");
  await database
    .updateTable("geocoding_queue")
    .set({ evidence_hash: "obsolete" })
    .execute();
  const fetcher = vi.fn(async () => geocoderResponse());
  expect(
    (
      await drainGeocodingQueue(database, {
        fetch: fetcher,
        sleep: async () => {},
      })
    ).failed,
  ).toBe(1);
  expect(fetcher).not.toHaveBeenCalled();
});

it("rebuilds claims atomically without changing Source facts or synchronization evidence", async () => {
  const claimId = await queueAddress("rebuild-facts");
  await database
    .updateTable("job_listing")
    .set({
      original_values: JSON.stringify({
        title: "Source title",
        location: addressEvidence,
      }),
      content_hash: "source-content-hash",
      normalization_metadata: JSON.stringify({
        title: { version: "prepare-v2", status: "known" },
      }),
    })
    .execute();
  await database
    .insertInto("source_sync_state")
    .values({
      source_key: "france-travail",
      checkpoint: "2026-10-05T00:00:00Z",
      revision: 7,
      last_complete_at: new Date(),
      source_view_updated_at: new Date(),
    })
    .onConflict((oc) => oc.column("source_key").doNothing())
    .execute();
  const before = {
    listings: await database.selectFrom("job_listing").selectAll().execute(),
    state: await database.selectFrom("source_sync_state").selectAll().execute(),
  };
  await database
    .updateTable("location_claim")
    .set({ latitude: 0, longitude: 0, transformation_version: "obsolete" })
    .where("id", "=", claimId)
    .execute();
  expect((await rebuildGeography(database)).claims).toBe(1);
  expect(
    await database.selectFrom("job_listing").selectAll().execute(),
  ).toEqual(before.listings);
  expect(
    await database.selectFrom("source_sync_state").selectAll().execute(),
  ).toEqual(before.state);
  expect(
    await database
      .selectFrom("location_claim")
      .select([
        "latitude",
        "longitude",
        "original_evidence",
        "transformation_version",
      ])
      .where("id", "=", claimId)
      .executeTakeFirstOrThrow(),
  ).toEqual({
    latitude: null,
    longitude: null,
    original_evidence: addressEvidence,
    transformation_version: "geography-v1",
  });
  expect(
    await database
      .selectFrom("geocoding_queue")
      .select(["state", "attempts"])
      .where("claim_id", "=", claimId)
      .executeTakeFirstOrThrow(),
  ).toEqual({ state: "pending", attempts: 0 });
});

it("uses geodesic geography across the antimeridian for every supported radius", async () => {
  const distance = (
    await sql<{ meters: number }>`select ST_Distance(
    ST_SetSRID(ST_MakePoint(179.99,0),4326)::geography,ST_SetSRID(ST_MakePoint(-179.99,0),4326)::geography) meters`.execute(
      database,
    )
  ).rows[0].meters;
  expect(distance).toBeGreaterThan(2200);
  expect(distance).toBeLessThan(2250);
  for (const radius of [1, 2, 5, 10, 25, 50, 100]) {
    const match = (
      await sql<{ hit: boolean }>`select ST_DWithin(
      ST_SetSRID(ST_MakePoint(179.99,0),4326)::geography,ST_SetSRID(ST_MakePoint(-179.99,0),4326)::geography,${radius * 1000}) hit`.execute(
        database,
      )
    ).rows[0].hit;
    expect(match).toBe(radius >= 5);
  }
});
