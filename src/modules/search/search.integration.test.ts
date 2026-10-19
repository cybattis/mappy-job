import { randomUUID } from "node:crypto";
import { sql, Migrator, type Kysely } from "kysely";
import {
  beforeAll,
  afterAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createDatabase, type DatabaseSchema } from "../../server/database.js";
import { AppMigrationProvider } from "../../server/migrations/provider.js";
import {
  startIsolatedPostgis,
  type IsolatedDatabase,
} from "../../test/postgis-harness.js";
import { createSearch, type SearchRequest } from "./search.js";

let isolated: IsolatedDatabase;
let db: Kysely<DatabaseSchema>;
beforeAll(async () => {
  isolated = await startIsolatedPostgis();
  db = createDatabase(isolated.connectionString, { purpose: "maintenance" });
  const provider = new AppMigrationProvider();
  const result = await new Migrator({ db, provider }).migrateToLatest();
  if (result.error) throw result.error;
}, 120_000);
afterAll(async () => {
  await db?.destroy();
  await isolated?.stop();
});
beforeEach(async () => {
  await sql`truncate job_listing,employment_opportunity,source_sync_state cascade`.execute(
    db,
  );
  await db
    .insertInto("source_registry")
    .values({
      source_key: "fixture",
      display_name: "Fixture",
      permission_status: "offline-fixture",
      terms_version: "test-v1",
      cadence: "offline",
      retention_policy: "test",
      attribution: "Authored test",
      allowed_operations: "offline",
      permitted_domains: "jobs.example.org",
    })
    .onConflict((c) => c.column("source_key").doNothing())
    .execute();
  await db
    .insertInto("source_sync_state")
    .values({
      source_key: "fixture",
      checkpoint: null,
      last_complete_at: new Date(),
      source_view_updated_at: new Date(),
    })
    .execute();
});
const search = () => createSearch(db, { includeFixture: true });
async function seed(
  input: {
    title?: string;
    description?: string;
    employer?: string;
    code?: string | null;
    contract?: string | null;
    mode?: string;
    latitude?: number | null;
    longitude?: number | null;
    precision?: string;
    published?: Date | null;
    updated?: Date;
    opportunityId?: string;
    source?: string;
  } = {},
) {
  const id = randomUUID(),
    opportunityId = input.opportunityId ?? randomUUID();
  const published =
    input.published === undefined
      ? new Date(Date.now() - 3_600_000)
      : input.published;
  const values = {
    title: input.title ?? "Développeur logiciel",
    description:
      input.description ?? "Programmation des systèmes informatiques",
    employerName: input.employer ?? "Entreprise",
    contractCode: input.contract === undefined ? "CDI" : input.contract,
    occupationCodes: input.code === null ? [] : [input.code ?? "M1805"],
  };
  if (!input.opportunityId)
    await sql`insert into employment_opportunity(id,created_at,earliest_published_at) values(${opportunityId}::uuid,now(),${published})`.execute(
      db,
    );
  await sql`insert into job_listing(id,source_key,source_listing_id,original_values,normalized_values,transformation_version,lifecycle,
    first_observed_at,last_observed_at,published_at) values(${id}::uuid,${input.source ?? "fixture"},${id},${JSON.stringify(values)}::jsonb,
    ${JSON.stringify({ workLocationMode: input.mode ?? "on-site", updatedAt: (input.updated ?? new Date()).toISOString() })}::jsonb,'prepare-v2','available',now(),now(),${published})`.execute(
    db,
  );
  await sql`insert into opportunity_membership(job_listing_id,opportunity_id,joined_at) values(${id}::uuid,${opportunityId}::uuid,now())`.execute(
    db,
  );
  await sql`insert into application_destination(job_listing_id,url,domain,check_status,last_checked_at)
      values(${id}::uuid,${`https://jobs.example.org/apply/${id}`},'jobs.example.org','valid',now())`.execute(
    db,
  );
  await sql`insert into location_claim(job_listing_id,original_evidence,latitude,longitude,precision)
      values(${id}::uuid,'{"label":"Authored place"}'::jsonb,${input.latitude === undefined ? 48.8566 : input.latitude},
        ${input.longitude === undefined ? 2.3522 : input.longitude},${input.precision ?? "point"})`.execute(
    db,
  );
  return { id, opportunityId };
}
const all = (
  response: Awaited<ReturnType<ReturnType<typeof createSearch>["search"]>>,
) => Object.values(response.sections).flatMap((section) => section.items);
describe("real read-only search projection", () => {
  it("keeps maximum-length Unicode Source identities representable with the covering index", async () => {
    const listing = await seed();
    const sourceListingId = Array.from({ length: 512 }, (_, n) => String.fromCodePoint(0x1f300 + n)).join("");
    await db.updateTable("job_listing").set({ source_listing_id: sourceListingId }).where("id", "=", listing.id).execute();
    expect(all(await search().search({ sources: ["fixture"] })).map(row => row.listingId)).toEqual([listing.id]);
  });
  it("invalidates repeated searches on mutations and wall-clock expiry without exposing mutable cached results", async () => {
    const listing = await seed();
    const service = search();
    const first = await service.search({ text: "developpeur" });
    all(first)[0].title = "Caller mutation";
    expect(all(await service.search({ text: "developpeur" }))[0].title).not.toBe("Caller mutation");
    await sql`update application_destination set last_checked_at=now()-interval '24 hours'+interval '500 milliseconds'
      where job_listing_id=${listing.id}::uuid`.execute(db);
    expect(all(await service.search({ text: "developpeur" }))).toHaveLength(1);
    await sql`select pg_sleep(0.6)`.execute(db);
    expect(all(await service.search({ text: "developpeur" }))).toHaveLength(0);
    await sql`update application_destination set last_checked_at=now() where job_listing_id=${listing.id}::uuid`.execute(db);
    expect(all(await service.search({ text: "developpeur" }))).toHaveLength(1);
    await sql`update source_registry set permission_status='revoked' where source_key='fixture'`.execute(db);
    expect(all(await service.search({ text: "developpeur" }))).toHaveLength(0);
    await sql`update source_registry set permission_status='offline-fixture' where source_key='fixture'`.execute(db);
    await sql`update job_listing set last_observed_at=now()+interval '500 milliseconds' where id=${listing.id}::uuid`.execute(db);
    expect(all(await service.search({ text: "developpeur" }))).toHaveLength(0);
    await sql`select pg_sleep(0.6)`.execute(db);
    expect(all(await service.search({ text: "developpeur" }))).toHaveLength(1);
  });
  it("keeps primary-member completeness based on Source text through private corrections, Source updates and rebuild", async () => {
    const listing = await seed({ description: "", employer: "" });
    const complete = async () => (await db.selectFrom("listing_search_projection").select("source_text_complete").where("listing_id", "=", listing.id).executeTakeFirstOrThrow()).source_text_complete;
    expect(await complete()).toBe(false);
    await db.insertInto("local_override").values({ job_listing_id: listing.id, kind: "correct",
      value: JSON.stringify({ field: "description", value: "Private description" }), reason: "Authored private value", created_at: new Date() }).execute();
    expect(await complete()).toBe(false);
    await sql`update job_listing set original_values=original_values||'{"description":"Source description","employerName":"Source employer"}'::jsonb where id=${listing.id}::uuid`.execute(db);
    expect(await complete()).toBe(true);
    await search().rebuild();
    expect(await complete()).toBe(true);
  });
  it("keeps text projections unchanged for lifecycle and observation-only writes while invalidating cursors", async () => {
    const listing = await seed();
    const before = (await sql<{ location: string }>`select ctid::text as location from listing_search_projection where listing_id=${listing.id}::uuid`.execute(db)).rows[0];
    const generation = (await db.selectFrom("search_projection_state").select("generation").executeTakeFirstOrThrow()).generation;
    await db.updateTable("job_listing").set({ lifecycle: "stale", last_observed_at: new Date() }).where("id", "=", listing.id).execute();
    const after = (await sql<{ location: string }>`select ctid::text as location from listing_search_projection where listing_id=${listing.id}::uuid`.execute(db)).rows[0];
    expect(after.location).toBe(before.location);
    expect((await db.selectFrom("search_projection_state").select("generation").executeTakeFirstOrThrow()).generation).not.toBe(generation);
    expect(all(await search().search({ text: "developpeur" }))).toHaveLength(0);
    await sql`update job_listing set lifecycle='available',original_values=jsonb_set(original_values,'{title}','"Plombier"'::jsonb) where id=${listing.id}::uuid`.execute(db);
    expect(all(await search().search({ text: "plombier" }))).toHaveLength(1);
    const refreshed = (await sql<{ location: string }>`select ctid::text as location from listing_search_projection where listing_id=${listing.id}::uuid`.execute(db)).rows[0];
    expect(refreshed.location).not.toBe(before.location);
  });
  it("normalizes French accents, punctuation, stems and meaningful-term AND without network", async () => {
    await seed({
      title: "Ingénieure, systèmes",
      description: "Développement logiciels",
      code: null,
    });
    await seed({
      title: "Ingénieur réseaux",
      description: "Autre domaine",
      code: null,
    });
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      const results = await search().search({
        text: "INGENIEUR developpements",
      });
      expect(all(results)).toHaveLength(1);
      expect(all(results)[0].title).toBe("Ingénieure, systèmes");
      expect(fetch).not.toHaveBeenCalled();
      expect(
        all(await search().search({ text: "ingenieur absent" })),
      ).toHaveLength(0);
    } finally {
      fetch.mockRestore();
    }
  });
  it("searches official ROME labels/appellations and actual ancestor edges", async () => {
    await seed({
      title: "Titre opaque",
      description: "Texte opaque",
      code: "M1805",
    });
    expect(
      all(await search().search({ text: "informatique", categories: ["M18"] })),
    ).toHaveLength(1);
    expect(
      all(await search().search({ text: "informatique", categories: ["A"] })),
    ).toHaveLength(0);
    const rows = (
      await sql<{
        parent: string;
      }>`select parent_code as parent from occupation_reference where code='M1805'`.execute(
        db,
      )
    ).rows;
    expect(rows[0].parent).toBe("M18");
    await expect(search().search({ categories: ["Z99"] })).rejects.toThrow(
      "Unknown Occupation Category",
    );
  });
  it("combines facets AND across, OR within, preserving inactive missing values", async () => {
    await seed({ contract: "CDI", mode: "hybrid" });
    await seed({ contract: "CDD", mode: "on-site" });
    await seed({
      contract: null,
      mode: "unspecified",
      code: null,
      published: null,
    });
    expect(all(await search().search({ sources: ["fixture"] }))).toHaveLength(
      3,
    );
    expect(
      all(
        await search().search({
          contracts: ["permanent", "fixed-term"],
          workLocationModes: ["hybrid"],
        }),
      ),
    ).toHaveLength(1);
    expect(
      all(
        await search().search({
          contracts: ["unspecified"],
          workLocationModes: ["unspecified"],
          categories: ["unspecified"],
        }),
      ),
    ).toHaveLength(1);
    expect(all(await search().search({ ageDays: 1 }))).toHaveLength(2);
  });
  it("rejects unconstrained searches, unsupported filters and nearest without anchor", async () => {
    await expect(search().search({})).rejects.toThrow("Search requires");
    await expect(search().search({ text: "le de et" })).rejects.toThrow(
      "Search requires",
    );
    await expect(
      search().search({ text: "emploi", sort: "nearest" }),
    ).rejects.toThrow("Nearest requires");
    await expect(
      search().search({ text: "emploi", ageDays: 2 as never }),
    ).rejects.toThrow("Invalid search request");
  });
  it("requires one member satisfy text, facet, availability and geography simultaneously", async () => {
    const first = await seed({
      title: "Plombier",
      code: null,
      contract: "CDI",
      longitude: 0,
    });
    await seed({
      opportunityId: first.opportunityId,
      title: "Électricien",
      code: null,
      contract: "CDD",
      longitude: 2.3522,
    });
    expect(
      all(
        await search().search({ text: "plombier", contracts: ["fixed-term"] }),
      ),
    ).toHaveLength(0);
    expect(
      all(
        await search().search({
          text: "plombier",
          anchor: { kind: "map", latitude: 48.8566, longitude: 2.3522 },
          radiusKm: 1,
        }),
      ),
    ).toHaveLength(0);
  });
  it("returns local, explicit remote and honestly broad sections once per group", async () => {
    const local = await seed();
    await seed({ opportunityId: local.opportunityId, mode: "fully-remote", updated: new Date(Date.now() - 3600_000) });
    await seed({
      mode: "fully-remote",
      latitude: null,
      longitude: null,
      precision: "unknown",
    });
    await seed({
      precision: "department",
      latitude: 48.8566,
      longitude: 2.3522,
    });
    const results = await search().search({
      anchor: { kind: "map", latitude: 48.8566, longitude: 2.3522 },
    });
    expect(results.sections.local.total).toBe(1);
    expect(results.sections.remote.total).toBe(1);
    expect(results.sections.broad.total).toBe(1);
    expect(results.sections.broad.items[0].location?.precision).toBe(
      "department",
    );
    expect(results.sections.broad.items[0].location?.distanceMeters).toBeNull();
    expect(all(results).map((card) => card.id)).toHaveLength(
      new Set(all(results).map((card) => card.id)).size,
    );
  });
  it("uses geodesic boundary and validates INSEE commune/postal anchor identity", async () => {
    const inside = await seed({ latitude: 0, longitude: 0 });
    const outside = await seed({ latitude: 0, longitude: 0 });
    await sql`update location_claim set longitude=ST_X(ST_Project(ST_SetSRID(ST_MakePoint(2.3522,48.8566),4326)::geography,999,0)::geometry),
      latitude=ST_Y(ST_Project(ST_SetSRID(ST_MakePoint(2.3522,48.8566),4326)::geography,999,0)::geometry) where job_listing_id=${inside.id}::uuid`.execute(
      db,
    );
    await sql`update location_claim set longitude=ST_X(ST_Project(ST_SetSRID(ST_MakePoint(2.3522,48.8566),4326)::geography,1001,0)::geometry),
      latitude=ST_Y(ST_Project(ST_SetSRID(ST_MakePoint(2.3522,48.8566),4326)::geography,1001,0)::geometry) where job_listing_id=${outside.id}::uuid`.execute(
      db,
    );
    const results = await search().search({
      anchor: { kind: "map", latitude: 48.8566, longitude: 2.3522 },
      radiusKm: 1,
    });
    expect(results.sections.local.items.map((card) => card.id)).toEqual([
      inside.opportunityId,
    ]);
    const commune = await search().search({
      anchor: { kind: "commune", communeCode: "75056", postalCode: "75001" },
    });
    expect(commune.anchor?.referenceVersion).toBeTruthy();
    await expect(
      search().search({
        anchor: { kind: "commune", communeCode: "75056", postalCode: "99999" },
      }),
    ).rejects.toThrow("Unknown commune/postal");
  });
  it("pages 50 with stable IDs and independent section cursors; mutations invalidate generation", async () => {
    const published = new Date("2026-01-01T00:00:00Z");
    for (let i = 0; i < 53; i++) await seed({ published });
    for (let i = 0; i < 3; i++) await seed({ mode: "fully-remote", published });
    const first = await search().search({ sources: ["fixture"] });
    expect(all(first)).toHaveLength(50);
    expect(first.sections.local.total).toBe(53);
    expect(first.sections.remote.items).toHaveLength(0);
    expect(first.sections.remote.nextCursor).toBeTruthy();
    const second = await search().search({
      sources: ["fixture"],
      section: "local",
      cursor: first.sections.local.nextCursor!,
    });
    expect(second.sections.local.items).toHaveLength(3);
    const ids = [
      ...first.sections.local.items,
      ...second.sections.local.items,
    ].map((card) => card.id);
    expect(ids).toEqual([...ids].sort());
    expect(new Set(ids).size).toBe(53);
    const remote = await search().search({
      sources: ["fixture"],
      section: "remote",
      cursor: first.sections.remote.nextCursor!,
    });
    expect(remote.sections.remote.items).toHaveLength(3);
    await seed();
    await expect(
      search().search({
        sources: ["fixture"],
        section: "local",
        cursor: first.sections.local.nextCursor!,
      }),
    ).rejects.toThrow("Search changed");
  }, 20_000);
  it("rebuilds deterministically; reference changes reprocess existing projection", async () => {
    await seed({ title: "Opaque", description: "Opaque", code: "M1805" });
    const before = await search().search({ text: "informatique" });
    await search().rebuild();
    const after = await search().search({ text: "informatique" });
    expect(all(after)).toEqual(all(before));
    await sql`update occupation_reference set appellations=appellations||array['Motextratest'] where code='M1805'`.execute(
      db,
    );
    expect(all(await search().search({ text: "motextratest" }))).toHaveLength(
      1,
    );
  });
  it("ranks exact phrases, heading terms and split terms with factual reasons", async () => {
    const exact = await seed({
      title: "Ingénieur logiciel",
      description: "Autre",
      code: null,
    });
    const heading = await seed({
      title: "Logiciel pour ingénieurs",
      description: "Autre",
      code: null,
    });
    const split = await seed({
      title: "Ingénieur",
      description: "Logiciel",
      code: null,
    });
    const results = await search().search({
      text: "ingenieur logiciel",
      sort: "best-match",
    });
    expect(all(results).map((card) => card.id)).toEqual([
      exact.opportunityId,
      heading.opportunityId,
      split.opportunityId,
    ]);
    expect(all(results).map((card) => card.rankingReasons[0])).toEqual([
      "Exact title or occupation phrase",
      "All terms in title or occupation",
      "All terms across searchable fields",
    ]);
  });
  it("places commune approximation after relevance and ranks remote/broad independently", async () => {
    const approximate = await seed({
      title: "Ingénieur logiciel",
      description: "Autre",
      code: null,
      precision: "commune",
    });
    const precise = await seed({
      title: "Logiciel pour ingénieurs",
      description: "Autre",
      code: null,
      precision: "point",
    });
    const remoteOld = await seed({
      title: "Ingénieur logiciel",
      code: null,
      mode: "fully-remote",
      published: new Date(Date.now() - 86400_000),
    });
    const remoteNew = await seed({
      title: "Ingénieur",
      description: "Logiciel",
      code: null,
      mode: "fully-remote",
      published: new Date(),
    });
    const results = await search().search({
      text: "ingenieur logiciel",
      anchor: { kind: "map", latitude: 48.8566, longitude: 2.3522 },
      sort: "nearest",
    });
    expect(results.sections.local.items.map((card) => card.id)).toEqual([
      approximate.opportunityId,
      precise.opportunityId,
    ]);
    expect(results.sections.local.items[0].rankingReasons).toContain(
      "Commune approximation; tie-break after distance and relevance",
    );
    expect(results.sections.remote.items.map((card) => card.id)).toEqual([
      remoteOld.opportunityId,
      remoteNew.opportunityId,
    ]);
  });
  it("uses preserved group recency and fully qualifying updated primary without field mixing", async () => {
    const old = new Date(Date.now() - 10 * 86400_000),
      updated = new Date();
    const first = await seed({
      title: "Ancien titre",
      published: old,
      updated: new Date(Date.now() - 3600_000),
    });
    const newest = await seed({
      opportunityId: first.opportunityId,
      title: "Nouveau titre",
      published: new Date(),
      updated,
    });
    await seed({
      title: "Autre groupe",
      published: new Date(Date.now() - 86400_000),
    });
    const results = await search().search({
      sources: ["fixture"],
      sort: "newest",
    });
    expect(all(results).at(-1)?.listingId).toBe(newest.id);
    expect(all(results).at(-1)?.title).toBe("Nouveau titre");
    const narrowed = await search().search({ text: "ancien titre" });
    expect(all(narrowed)[0].listingId).toBe(first.id);
  });
  it("chooses evidenced direct publisher and newest complete primary without mixing or promoting incomplete members", async () => {
    const old = new Date(Date.now() - 86400_000);
    const direct = await seed({
      source: "france-travail",
      title: "Développeur direct",
      updated: old,
    });
    await db
      .updateTable("source_registry")
      .set({
        permission_status: "approved",
        permitted_domains: "api.francetravail.io,candidat.francetravail.fr",
        allowed_operations: "authenticated API ingestion",
      })
      .where("source_key", "=", "france-travail")
      .execute();
    await db
      .insertInto("source_sync_state")
      .values({
        source_key: "france-travail",
        last_complete_at: new Date(),
        source_view_updated_at: new Date(),
        checkpoint: null,
      })
      .execute();
    await db
      .updateTable("job_listing")
      .set({
        source_listing_id: "FT123",
        upstream_publisher_name: "France Travail",
        upstream_listing_id: "FT123",
      })
      .where("id", "=", direct.id)
      .execute();
    await db
      .updateTable("application_destination")
      .set({
        url: "https://candidat.francetravail.fr/offres/recherche/detail/FT123",
        domain: "candidat.francetravail.fr",
      })
      .where("job_listing_id", "=", direct.id)
      .execute();
    const newer = await seed({
      opportunityId: direct.opportunityId,
      title: "Développeur intermédiaire",
      updated: new Date(),
    });
    expect(
      all(await search().search({ text: "developpeur" }))[0].listingId,
    ).toBe(direct.id);
    expect(
      all(await search().search({ text: "intermediaire" }))[0].listingId,
    ).toBe(newer.id);
    await db.updateTable('job_listing').set({ normalized_values: JSON.stringify({ workLocationMode: 'fully-remote', updatedAt: old.toISOString() }) })
      .where('id', '=', direct.id).execute();
    const anchor = { kind: 'map' as const, latitude: 48.8566, longitude: 2.3522 };
    const remote = await search().search({ text: 'developpeur', anchor });
    expect(remote.sections.local.total).toBe(0);
    expect(remote.sections.remote.items[0].listingId).toBe(direct.id);
    expect(all(remote)).toHaveLength(1);
    await db.updateTable('job_listing').set({ normalized_values: JSON.stringify({ workLocationMode: 'on-site', updatedAt: old.toISOString() }) })
      .where('id', '=', direct.id).execute();
    await db.updateTable('location_claim').set({ precision: 'region', latitude: null, longitude: null }).where('job_listing_id', '=', direct.id).execute();
    const broad = await search().search({ text: 'developpeur', anchor });
    expect(broad.sections.local.total).toBe(0);
    expect(broad.sections.broad.items[0].listingId).toBe(direct.id);
    expect(broad.sections.broad.items[0].location?.distanceMeters).toBeNull();
    expect(all(broad)).toHaveLength(1);
    const complete = await seed({ title: "Ingénieur complet", updated: old });
    const incomplete = await seed({
      opportunityId: complete.opportunityId,
      title: "Ingénieur partiel",
      description: "",
      updated: new Date(),
    });
    expect(all(await search().search({ text: "ingenieur" }))[0].listingId).toBe(
      complete.id,
    );
    expect(all(await search().search({ text: "partiel" }))[0].listingId).toBe(
      incomplete.id,
    );
  });
});

it.each([null, new Date(Date.now() - 48 * 3600_000)])(
  "searches and maps checked partial France Travail observations while retaining exact eligibility totals (%s)", async (lastComplete) => {
    await db.updateTable("source_registry").set({ permission_status: "approved",
      permitted_domains: "api.francetravail.io,candidat.francetravail.fr", allowed_operations: "authenticated API ingestion" })
      .where("source_key", "=", "france-travail").execute();
    await db.insertInto("source_sync_state").values({ source_key: "france-travail", checkpoint: null,
      last_complete_at: lastComplete, source_view_updated_at: null }).execute();
    const direct = await seed({ source: "france-travail" });
    await db.updateTable("job_listing").set({ source_listing_id: "PartialSearch01" }).where("id", "=", direct.id).execute();
    await db.updateTable("application_destination").set({
      url: "https://candidat.francetravail.fr/offres/recherche/detail/PartialSearch01", domain: "candidat.francetravail.fr",
    }).where("job_listing_id", "=", direct.id).execute();
    const request: SearchRequest = { sources: ["france-travail"], anchor: { kind: "map" as const, latitude: 48.8566, longitude: 2.3522 }, radiusKm: 1 as const };
    const read = () => createSearch(db).search(request);
    const visible = async () => {
      const response = await read();
      expect(response.sections.local.total).toBe(1);
      expect(all(response).map((item) => item.id)).toEqual([direct.opportunityId]);
      expect(response.sections.local.items[0].location).toMatchObject({ latitude: 48.8566, longitude: 2.3522, precision: "point" });
      expect(response.sections.remote.total + response.sections.broad.total).toBe(0);
    };
    const hidden = async () => {
      const response = await read();
      expect(all(response)).toEqual([]);
      expect(response.sections.local.total + response.sections.remote.total + response.sections.broad.total).toBe(0);
    };
    await visible();
    for (const timestamp of [new Date(Date.now() - 25 * 3600_000), new Date(Date.now() + 3600_000)]) {
      await db.updateTable("job_listing").set({ last_observed_at: timestamp }).where("id", "=", direct.id).execute();
      await hidden();
    }
    await db.updateTable("job_listing").set({ last_observed_at: new Date() }).where("id", "=", direct.id).execute();
    for (const timestamp of [new Date(Date.now() - 25 * 3600_000), new Date(Date.now() + 3600_000)]) {
      await db.updateTable("application_destination").set({ last_checked_at: timestamp }).where("job_listing_id", "=", direct.id).execute();
      await hidden();
    }
    await db.updateTable("application_destination").set({ last_checked_at: new Date(), check_status: "pending" }).where("job_listing_id", "=", direct.id).execute();
    await hidden();
    await db.updateTable("application_destination").set({ check_status: "valid" }).where("job_listing_id", "=", direct.id).execute();
    await db.updateTable("job_listing").set({ suppression_reason: "owner" }).where("id", "=", direct.id).execute();
    await hidden();
    await db.updateTable("job_listing").set({ suppression_reason: null }).where("id", "=", direct.id).execute();
    await visible();
    await db.updateTable("source_registry").set({ permission_status: "revoked" }).where("source_key", "=", "france-travail").execute();
    await hidden();
    const state = await db.selectFrom("source_sync_state").selectAll().where("source_key", "=", "france-travail").executeTakeFirstOrThrow();
    expect(state.last_complete_at).toEqual(lastComplete);
    expect(state.checkpoint).toBeNull();
    expect(state.source_view_updated_at).toBeNull();
  },
);
