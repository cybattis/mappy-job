import { Kysely, PostgresDialect, type Insertable, type Selectable, type Updateable } from "kysely";
import pg from "pg";
import { expect, expectTypeOf, it, vi } from "vitest";
import { createDatabase, type DatabaseSchema } from "../database.js";
import { up, down } from "./002-canonical-catalog.js";
import { up as stagingUp } from "./003-source-staging.js";
import { up as searchCoveringIndexesUp } from "./013-search-covering-indexes.js";
import { AppMigrationProvider } from "./provider.js";
import { currentSchemaMigration, currentSchemaVersion } from "./version.js";

it("registers ordered migrations with bounded search maintenance as current supported schema", async () => {
  const migrations = await new AppMigrationProvider().getMigrations();
  expect(Object.keys(migrations)).toEqual(["001_runtime_foundation", "002_canonical_catalog", "003_source_staging", "004_france_travail_destinations", "005_source_operation_state", "006_geography_reference", "007_search_projection", "008_destination_health", "009_private_corrections", "010_destination_cooldown", "011_search_maintenance", "012_search_source_text", "013_search_covering_indexes"]);
  expect(migrations["002_canonical_catalog"]?.up).toBe(up);
  expect(migrations[currentSchemaMigration]?.up).toBe(searchCoveringIndexesUp);
  expect(currentSchemaVersion).toBe(13);
  await expect(down()).rejects.toThrow("Forward-only migrations cannot be rolled back");
});

it("emits canonical DDL with Source-scoped identity, minimized rows and spatial constraints", async () => {
  const db = new Kysely<unknown>({ dialect: new PostgresDialect({
    pool: new pg.Pool({ connectionString: "postgres://localhost/unused" }),
  }) });
  try {
    const execute = vi.spyOn(db.getExecutor(), "executeQuery").mockResolvedValue({ rows: [] });
    await up(db);
    expect(execute).toHaveBeenCalledOnce();
    const compiled = execute.mock.calls[0]?.[0];
    if (!compiled) throw new Error("Expected compiled migration");
    expect(compiled.parameters).toEqual([]);
    const ddl = compiled.sql.replace(/\s+/g, " ");
    for (const table of ["source_sync_state", "ingestion_run", "job_listing", "employment_opportunity",
      "opportunity_membership", "application_destination", "location_claim", "listing_observation",
      "local_override", "change_log"]) {
      expect(ddl).toContain(`create table ${table} (`);
    }
    expect(ddl).toContain("unique (source_key, source_listing_id)");
    expect(ddl).toContain("unique (source_key, run_key)");
    expect(ddl).toContain("foreign key (source_key, last_run_id) references ingestion_run(source_key, id)");
    expect(ddl).toContain("foreign key (source_key, run_id) references ingestion_run(source_key, id)");
    expect(ddl).toContain("foreign key (source_key, job_listing_id) references job_listing(source_key, id)");
    expect(ddl).toContain("on delete set null (last_run_id)");
    expect(ddl).toContain("on delete set null (job_listing_id)");
    expect(ddl).toContain("job_listing_id uuid primary key references job_listing(id)");
    expect(ddl).toContain("original_values is null and normalized_values is null");
    expect(ddl).toContain("content_hash is null");
    expect(ddl).toContain("normalization_metadata = '{}'::jsonb");
    expect(ddl).toContain("upstream_publisher_name text");
    expect(ddl).toContain("deduplication_fingerprint text");
    expect(ddl).toContain("check_status text not null default 'pending'");
    expect(ddl).toContain("check ((latitude is null) = (longitude is null))");
    expect(ddl).toContain("ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography");
    expect(ddl).toContain("using gist(point_geography)");
    expect(ddl).toContain("(job_listing_id is not null) <> (opportunity_id is not null)");
    expect(ddl).toContain("(run_id is null and job_listing_id is null) or source_key is not null");
  } finally { await db.destroy(); }
});

it("emits bounded staging tables with cascade cleanup and source-bound run identity", async () => {
  const db = createDatabase("postgres://localhost/unused");
  try {
    const execute = vi.spyOn(db.getExecutor(), "executeQuery").mockResolvedValue({ rows: [] });
    await stagingUp(db as unknown as Kysely<unknown>);
    const compiled = execute.mock.calls[0]?.[0];
    if (!compiled) throw new Error("Expected compiled staging migration");
    const ddl = compiled.sql.replace(/\s+/g, " ");
    expect(ddl).toContain("create table source_staging_run (");
    expect(ddl).toContain("foreign key (source_key, run_id) references ingestion_run(source_key, id) on delete cascade");
    expect(ddl).toContain("create table source_staging_observation (");
    expect(ddl).toContain("octet_length(prepared::text) <= 524288");
    expect(ddl).toContain("observation_count between 0 and 250000");
    expect(ddl).toContain("observation_bytes between 0 and 268435456");
    expect(ddl).not.toContain("raw_payload");
  } finally { await db.destroy(); }
});

it("types defaulted JSON as optional encoded inserts, encoded updates and unknown selected data", () => {
  expectTypeOf<Insertable<DatabaseSchema["ingestion_run"]>["diagnostics"]>().toEqualTypeOf<string | undefined>();
  expectTypeOf<Updateable<DatabaseSchema["ingestion_run"]>["diagnostics"]>().toEqualTypeOf<string | undefined>();
  expectTypeOf<Selectable<DatabaseSchema["ingestion_run"]>["diagnostics"]>().toEqualTypeOf<unknown>();
  expectTypeOf<Insertable<DatabaseSchema["job_listing"]>["normalization_metadata"]>().toEqualTypeOf<string | undefined>();
  expectTypeOf<Insertable<DatabaseSchema["employment_opportunity"]>["grouping_evidence"]>().toEqualTypeOf<string | undefined>();
});

it("compiles ingestion inserts without defaulted JSON and typed JSON updates", async () => {
  const db = createDatabase("postgres://localhost/unused");
  try {
    const insert = db.insertInto("ingestion_run").values({
      source_key: "france-travail", run_key: "fixture-run", mode: "manual", status: "staged",
      base_checkpoint: null, proposed_checkpoint: null, base_revision: 0, manifest: null,
      started_at: "2026-01-01T00:00:00Z", completed_at: null,
    }).compile();
    expect(insert.sql).toContain('insert into "ingestion_run"');
    expect(insert.sql).not.toContain('"diagnostics"');
    expect(db.updateTable("ingestion_run").set({ diagnostics: "[]" }).compile().parameters).toEqual(["[]"]);
    expect(db.updateTable("job_listing").set({ normalization_metadata: "{}" }).compile().parameters).toEqual(["{}"]);
    expect(db.updateTable("employment_opportunity").set({ grouping_evidence: "[]" }).compile().parameters).toEqual(["[]"]);
  } finally { await db.destroy(); }
});
