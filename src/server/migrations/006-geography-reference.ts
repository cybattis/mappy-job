import { sql, type Kysely } from "kysely";
import {
  readPinnedGeographyReference,
  importGeographyReference,
} from "../../modules/geography/reference.js";

export async function up<DB>(database: Kysely<DB>): Promise<void> {
  await sql`
    create table geography_reference (
      singleton boolean primary key default true check (singleton),
      version text not null, manifest jsonb not null, imported_at timestamptz not null
    );
    create table geography_commune (
      code text primary key, name text not null, parent_code text,
      department_code text not null, region_code text not null,
      latitude double precision not null check (latitude between -90 and 90),
      longitude double precision not null check (longitude between -180 and 180),
      reference_version text not null, point_method text not null,
      point_geography geography(Point,4326) generated always as (
        ST_SetSRID(ST_MakePoint(longitude,latitude),4326)::geography) stored
    );
    create table geography_postal (
      commune_code text not null references geography_commune(code) on delete cascade,
      postal_code text not null check (postal_code ~ '^[0-9]{5}$'),
      primary key (commune_code,postal_code)
    );
    create index geography_postal_lookup on geography_postal(postal_code);
    create table geography_department (code text primary key, name text not null, region_code text not null);
    create table geography_region (code text primary key, name text not null);
    alter table location_claim
      add column commune_code text,
      add column reference_version text not null default 'source-only',
      add column transformation_version text not null default 'source-v1';
    create table geocoding_queue (
      claim_id uuid primary key references location_claim(id) on delete cascade,
      evidence_hash text not null, reference_version text not null,
      attempts integer not null default 0 check (attempts between 0 and 4),
      state text not null default 'pending' check (state in ('pending','completed','failed')),
      next_run_at timestamptz not null default now(), last_error text,
      updated_at timestamptz not null default now()
    );
    create index geocoding_due on geocoding_queue(next_run_at) where state = 'pending';
    create table geocoding_cache (
      cache_key text primary key, reference_version text not null,
      transformation_version text not null, result jsonb not null,
      processed_at timestamptz not null
    );
  `.execute(database);
  await importGeographyReference(
    database,
    await readPinnedGeographyReference(),
  );
}

export async function down(): Promise<never> {
  throw new Error(
    "Restore a verified backup to roll back geography references",
  );
}
