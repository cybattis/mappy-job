import { sql, type Kysely } from "kysely";
import reference from "../../modules/search/rome-reference.json" with { type: "json" };

export const up = async <DB>(database: Kysely<DB>): Promise<void> => {
  await sql`
    create table occupation_reference (
      code text primary key, label text not null, parent_code text references occupation_reference(code),
      appellations text[] not null, release text not null
    );
    create table occupation_ancestor (
      ancestor_code text references occupation_reference(code) on delete cascade,
      descendant_code text references occupation_reference(code) on delete cascade,
      primary key(ancestor_code, descendant_code)
    );
    create table occupation_reference_manifest (singleton boolean primary key default true check(singleton), manifest jsonb not null);
    create table search_projection_state (
      singleton boolean primary key default true check(singleton), version text not null,
      generation bigint not null default 0 check(generation >= 0)
    );
    insert into search_projection_state(version) values ('search-v1/contract-v1');
    create function search_normalize(value text) returns text language sql stable parallel safe as $$
      select trim(regexp_replace(lower(unaccent(coalesce(value,''))), '[^[:alnum:]]+', ' ', 'g'))
    $$;
    create function search_date(value text) returns timestamptz language plpgsql stable as $$
    begin return value::timestamptz; exception when others then return null; end;
    $$;
    create table listing_search_projection (
      listing_id uuid primary key references job_listing(id) on delete cascade,
      title text not null, occupation_text text not null, heading text not null,
      heading_document tsvector not null, document tsvector not null,
      contract_group text not null, work_location_mode text not null,
      occupation_codes text[] not null, updated_at timestamptz,
      projection_version text not null
    );
    create index search_document_gin on listing_search_projection using gin(document);
    create index search_heading_gin on listing_search_projection using gin(heading_document);
    create index search_occupation_gin on listing_search_projection using gin(occupation_codes);
    create index search_facets on listing_search_projection(contract_group,work_location_mode);
    create function search_refresh_listing(target uuid) returns void language plpgsql as $$
    begin
      insert into listing_search_projection
      select j.id, search_normalize(j.original_values->>'title'), search_normalize(occupation.words),
        search_normalize(concat_ws(' ',j.original_values->>'title',occupation.words)),
        to_tsvector('french',search_normalize(concat_ws(' ',j.original_values->>'title',occupation.words))),
        to_tsvector('french',search_normalize(concat_ws(' ',j.original_values->>'title',occupation.words,
          j.original_values->>'employerName',j.original_values->>'description'))),
        case
          when upper(j.original_values->>'contractCode') in ('APP','APPR','ALT','CP') or
            exists (select 1 from jsonb_array_elements(coalesce(j.original_values #> '{details,sections}','[]'::jsonb)) section
              where section->>'key'='contract' and lower((section->'values')::text) ~ '(apprentissage|professionnalisation)') then 'apprenticeship'
          when upper(j.original_values->>'contractCode')='CDI' then 'permanent'
          when upper(j.original_values->>'contractCode') in ('CDD','SAI') then 'fixed-term'
          when upper(j.original_values->>'contractCode') in ('MIS','TTI','INT') then 'temporary'
          when upper(j.original_values->>'contractCode') in ('STG','STAGE') then 'internship'
          when upper(j.original_values->>'contractCode') in ('LIB','FRE','REP','CCE') then 'independent-other'
          else 'unspecified' end,
        case when j.normalized_values->>'workLocationMode' in ('on-site','hybrid','fully-remote')
          then j.normalized_values->>'workLocationMode' else 'unspecified' end,
        codes.values, search_date(j.normalized_values->>'updatedAt'), state.version
      from job_listing j cross join search_projection_state state
      cross join lateral (select coalesce(array_agg(code),array[]::text[]) as values
        from jsonb_array_elements_text(coalesce(j.original_values->'occupationCodes','[]'::jsonb)) code) codes
      cross join lateral (select string_agg(concat_ws(' ',r.label,array_to_string(r.appellations,' ')),' ') as words
        from occupation_reference r where r.code=any(codes.values)) occupation
      where j.id=target
      on conflict(listing_id) do update set title=excluded.title, occupation_text=excluded.occupation_text,
        heading=excluded.heading, heading_document=excluded.heading_document, document=excluded.document,
        contract_group=excluded.contract_group, work_location_mode=excluded.work_location_mode,
        occupation_codes=excluded.occupation_codes, updated_at=excluded.updated_at, projection_version=excluded.projection_version;
    end;
    $$;
    create function search_rebuild_projection() returns void language plpgsql as $$
    begin
      perform pg_advisory_xact_lock(73129,33);
      delete from occupation_ancestor;
      insert into occupation_ancestor
      with recursive ancestry(ancestor_code,descendant_code) as (
        select code,code from occupation_reference
        union select r.parent_code,a.descendant_code from ancestry a join occupation_reference r on r.code=a.ancestor_code
          where r.parent_code is not null
      ) select * from ancestry;
      update search_projection_state set generation=generation+1,
        version='search-v1/contract-v1/' || coalesce((select max(release) from occupation_reference),'none');
      delete from listing_search_projection;
      perform search_refresh_listing(id) from job_listing;
    end;
    $$;
    create function search_listing_changed() returns trigger language plpgsql as $$
    begin perform search_refresh_listing(new.id); return new; end;
    $$;
    create trigger search_listing_changed after insert or update on job_listing for each row execute function search_listing_changed();
    create function search_generation_changed() returns trigger language plpgsql as $$
    begin update search_projection_state set generation=generation+1; return null; end;
    $$;
    create function search_reference_changed() returns trigger language plpgsql as $$
    begin perform search_rebuild_projection(); return null; end;
    $$;
  `.execute(database);
  // The pinned official hierarchy supplies parent edges; no code-prefix hierarchy is inferred.
  await sql`insert into occupation_reference select * from jsonb_to_recordset(${JSON.stringify(reference.records)}::jsonb)
    as records(code text,label text,parent_code text,appellations text[],release text)`.execute(
    database,
  );
  await sql`insert into occupation_reference_manifest(manifest) values (${JSON.stringify(reference.manifest)}::jsonb)`.execute(
    database,
  );
  await sql`select search_rebuild_projection()`.execute(database);
  for (const table of [
    "job_listing",
    "employment_opportunity",
    "opportunity_membership",
    "source_registry",
    "source_sync_state",
    "application_destination",
    "location_claim",
    "local_override",
    "geography_commune",
    "geography_postal",
    "geography_reference",
  ]) {
    await sql`create trigger search_generation_changed after insert or update or delete on ${sql.table(table)}
      for each statement execute function search_generation_changed()`.execute(
      database,
    );
  }
  await sql`create trigger search_reference_changed after insert or update or delete on occupation_reference
    for each statement execute function search_reference_changed()`.execute(
    database,
  );
  await sql`create index grouping_employer_commune on job_listing
    (lower(original_values->>'employerName'),(original_values #>> '{location,communeCode}'),id)`.execute(
    database,
  );
  await sql`create index grouping_title_similarity on listing_search_projection
    using gin (title gin_trgm_ops)`.execute(database);
};
export const down = async (): Promise<never> => {
  throw new Error("Forward-only migrations cannot be rolled back");
};
