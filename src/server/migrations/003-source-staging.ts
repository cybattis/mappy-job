import { sql, type Kysely } from "kysely";

export const up = async (database: Kysely<unknown>): Promise<void> => {
  await sql`
    create table source_staging_run (
      run_id uuid primary key,
      source_key text not null,
      permission_status text not null check (length(permission_status) between 1 and 64),
      terms_version text not null check (length(terms_version) between 1 and 256),
      accepted_terms_version text not null check (length(accepted_terms_version) between 1 and 256),
      observation_count integer not null check (observation_count between 0 and 250000),
      observation_bytes bigint not null check (observation_bytes between 0 and 268435456),
      foreign key (source_key, run_id) references ingestion_run(source_key, id) on delete cascade
    );
    create table source_staging_observation (
      run_id uuid not null references source_staging_run(run_id) on delete cascade,
      ordinal integer not null check (ordinal between 0 and 249999),
      prepared jsonb not null,
      primary key (run_id, ordinal),
      constraint bounded_prepared_observation check (octet_length(prepared::text) <= 524288)
    );
    create index source_staging_run_source on source_staging_run(source_key);
  `.execute(database);
};

export const down = async (): Promise<never> => {
  throw new Error("Forward-only migrations cannot be rolled back");
};
