import { sql, type Kysely } from "kysely";

export async function up<T>(database: Kysely<T>): Promise<void> {
  await sql`create table source_operation_state (
    source_key text primary key references source_registry(source_key),
    operation_key text not null check (length(operation_key) between 1 and 256),
    report jsonb not null check (octet_length(report::text) <= 16384),
    last_error text check (last_error ~ '^FRANCE_TRAVAIL_[A-Z_]+$'),
    next_run_at timestamptz,
    updated_at timestamptz not null default now()
  )`.execute(database);
}
export async function down<T>(database: Kysely<T>): Promise<void> {
  await sql`drop table source_operation_state`.execute(database);
}
