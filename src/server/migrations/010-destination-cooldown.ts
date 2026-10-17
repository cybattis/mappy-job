import { sql, type Kysely } from "kysely";

export async function up<T>(database: Kysely<T>) {
  await sql`create table destination_host_cooldown (
    source_key text not null references source_registry(source_key),
    hostname text not null check(length(hostname) between 3 and 253 and hostname ~ '^[a-z0-9.-]+$'),
    retry_at timestamptz,
    unsupported boolean not null default false,
    primary key(source_key,hostname),
    check(retry_at is not null or unsupported)
  )`.execute(database);
}
export async function down() {
  throw new Error("Forward-only migrations cannot be rolled back");
}
