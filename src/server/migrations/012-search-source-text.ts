import { sql, type Kysely } from "kysely";

// Primary-member ranking needs only these two Source-presence facts, not the
// description itself. Keep the derived cache in the existing text projection.
export async function up<T>(database: Kysely<T>): Promise<void> {
  await sql`
    alter table listing_search_projection add column source_text_complete boolean not null default false;
    update listing_search_projection p set source_text_complete=
      nullif(btrim(j.original_values->>'description'),'') is not null
      and nullif(btrim(j.original_values->>'employerName'),'') is not null
      from job_listing j where j.id=p.listing_id;
    create function search_source_text_complete() returns trigger language plpgsql as $$
    begin
      new.source_text_complete=coalesce((select
        nullif(btrim(original_values->>'description'),'') is not null
        and nullif(btrim(original_values->>'employerName'),'') is not null
        from job_listing where id=new.listing_id),false);
      return new;
    end; $$;
    create trigger search_source_text_complete before insert or update on listing_search_projection
      for each row execute function search_source_text_complete();
  `.execute(database);
}

export async function down(): Promise<never> {
  throw new Error("Forward-only migrations cannot be rolled back");
}
