import { sql, type Kysely } from "kysely";

// Observation/lifecycle clocks do not change searchable Source or owner values.
// Statement-level generation triggers still invalidate cursors for those changes.
export async function up<T>(database: Kysely<T>): Promise<void> {
  await sql`create or replace function search_listing_changed() returns trigger language plpgsql as $$
    begin
      if TG_OP='INSERT' or new.original_values is distinct from old.original_values
        or new.normalized_values is distinct from old.normalized_values then
        perform search_refresh_listing(new.id);
      end if;
      return new;
    end; $$`.execute(database);
}

export async function down(): Promise<never> {
  throw new Error("Forward-only migrations cannot be rolled back");
}
