import { sql, type Kysely } from "kysely";

// Expand existing destination evidence without removing or changing Source facts.
export async function up<T>(database: Kysely<T>): Promise<void> {
  await sql`alter table application_destination
    add column last_attempted_at timestamptz,
    add column next_check_at timestamptz,
    add column first_failure_at timestamptz,
    add column suppressed_at timestamptz,
    add column recovery_started_at timestamptz,
    add column recovery_successes integer not null default 0 check (recovery_successes between 0 and 2);
    update application_destination set last_attempted_at = last_checked_at,
      next_check_at = coalesce(last_checked_at + interval '24 hours', now()),
      first_failure_at = case when check_status = 'invalid' or failure_code is not null then coalesce(last_checked_at, now()) end,
      suppressed_at = case when check_status = 'invalid' then coalesce(last_checked_at, now()) end;
    create index listing_tombstone_purge on job_listing(purge_after) where withdrawn_at is not null;
    create index destination_due_check on application_destination(next_check_at nulls first, id);`.execute(database);
}
export async function down(): Promise<void> {
  throw new Error("Forward-only migrations cannot be rolled back");
}
