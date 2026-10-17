import { sql, type Kysely } from "kysely";

// Private owner values stay in their own layer; Source facts and identity do not change.
export async function up<T>(database: Kysely<T>): Promise<void> {
  await sql`
    alter table local_override add column source_key text references source_registry(source_key), add column source_listing_id text;
    update local_override o set source_key=j.source_key, source_listing_id=j.source_listing_id
      from job_listing j where j.id=o.job_listing_id;
    alter table local_override drop constraint override_target,
      drop constraint local_override_job_listing_id_fkey,
      add constraint local_override_job_listing_id_fkey foreign key(job_listing_id) references job_listing(id) on delete set null,
      add constraint override_source_identity check ((source_key is null) = (source_listing_id is null)),
      add constraint override_target check (
        (job_listing_id is not null and opportunity_id is null) or
        (job_listing_id is null and opportunity_id is not null) or
        (job_listing_id is null and opportunity_id is null and source_key is not null));
    alter table change_log add column override_id uuid references local_override(id) on delete set null;
    create index local_active_listing_override on local_override(job_listing_id,kind,created_at,id) where cleared_at is null;
    create index local_orphan_identity on local_override(source_key,source_listing_id) where job_listing_id is null;
    create function local_override_identity() returns trigger language plpgsql as $$
    declare identities jsonb;
    begin
      if new.job_listing_id is not null then
        select source_key,source_listing_id into new.source_key,new.source_listing_id from job_listing where id=new.job_listing_id;
      end if;
      if new.kind in ('merge','keep-separate') and jsonb_typeof(new.value->'listingIds')='array' then
        select jsonb_agg(jsonb_build_object('sourceKey',j.source_key,'sourceListingId',j.source_listing_id) order by ids.ordinality)
          into identities from jsonb_array_elements_text(new.value->'listingIds') with ordinality ids(id,ordinality)
          join job_listing j on j.id::text=ids.id;
        if jsonb_array_length(identities)=2 then new.value=jsonb_set(new.value,'{sourceIdentities}',identities); end if;
      end if;
      if new.kind='hide' and new.opportunity_id is not null then
        if coalesce(new.value->>'rootOverrideId','') !~ '^[0-9a-f-]{36}$' then
          new.value=jsonb_set(coalesce(new.value,'{}'::jsonb),'{rootOverrideId}',to_jsonb(new.id::text));
        end if;
        select jsonb_agg(distinct identity) into identities from (
          select jsonb_build_object('sourceKey',j.source_key,'sourceListingId',j.source_listing_id) as identity
            from job_listing j join opportunity_membership m on m.job_listing_id=j.id where m.opportunity_id=new.opportunity_id
          union select value from jsonb_array_elements(case when jsonb_typeof(new.value->'sourceIdentities')='array'
            then new.value->'sourceIdentities' else '[]'::jsonb end)
        ) retained;
        if identities is not null then new.value=jsonb_set(coalesce(new.value,'{}'::jsonb),'{sourceIdentities}',identities); end if;
      end if;
      return new;
    end; $$;
    create trigger local_override_identity before insert or update on local_override for each row execute function local_override_identity();
    update local_override set value=value where kind in ('merge','keep-separate');
    update local_override set value=value where kind='hide' and opportunity_id is not null;
    create function refresh_owner_pair_identities() returns void language sql as $$
      with current_pairs as (
        select o.id,to_jsonb(array_agg(j.id::text order by j.id)) as ids
        from local_override o cross join lateral jsonb_array_elements(
          case when jsonb_typeof(o.value->'sourceIdentities')='array' then o.value->'sourceIdentities' else '[]'::jsonb end) identity
        join job_listing j on j.source_key=identity->>'sourceKey' and j.source_listing_id=identity->>'sourceListingId'
        where o.kind in ('merge','keep-separate') and o.cleared_at is null
        group by o.id having count(*)=2 and count(distinct j.id)=2
      ) update local_override o set value=jsonb_set(o.value,'{listingIds}',p.ids) from current_pairs p
        where o.id=p.id and o.value->'listingIds' is distinct from p.ids
    $$;
    create function catalog_local_values(target uuid) returns jsonb language sql stable as $$
      select coalesce(jsonb_object_agg(value->>'field',value->'value' order by created_at,id),'{}'::jsonb)
      from local_override where job_listing_id=target and kind='correct' and cleared_at is null and created_at<=now()
        and value->>'field' in ('title','employerName','description')
        and (jsonb_typeof(value->'value')='string' or
          (value->>'field'<>'title' and jsonb_typeof(value->'value')='null'))
        and (value->>'field'<>'title' or length(trim(value->>'value')) between 1 and 512)
        and length(coalesce(value->>'value','')) <= case when value->>'field'='description' then 32768 else 512 end
    $$;
    create or replace function search_refresh_listing(target uuid) returns void language plpgsql as $$
    begin
      delete from listing_search_projection where listing_id=target and not exists
        (select 1 from job_listing where id=target and original_values is not null);
      insert into listing_search_projection
      select j.id, search_normalize(facts.values->>'title'), search_normalize(occupation.words),
        search_normalize(concat_ws(' ',facts.values->>'title',occupation.words)),
        to_tsvector('french',search_normalize(concat_ws(' ',facts.values->>'title',occupation.words))),
        to_tsvector('french',search_normalize(concat_ws(' ',facts.values->>'title',occupation.words,
          facts.values->>'employerName',facts.values->>'description'))),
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
      cross join lateral (select j.original_values || catalog_local_values(j.id) as values offset 0) facts
      cross join lateral (select coalesce(array_agg(code),array[]::text[]) as values
        from jsonb_array_elements_text(coalesce(j.original_values->'occupationCodes','[]'::jsonb)) code) codes
      cross join lateral (select string_agg(concat_ws(' ',r.label,array_to_string(r.appellations,' ')),' ') as words
        from occupation_reference r where r.code=any(codes.values)) occupation
      where j.id=target and j.original_values is not null
      on conflict(listing_id) do update set title=excluded.title, occupation_text=excluded.occupation_text,
        heading=excluded.heading, heading_document=excluded.heading_document, document=excluded.document,
        contract_group=excluded.contract_group, work_location_mode=excluded.work_location_mode,
        occupation_codes=excluded.occupation_codes, updated_at=excluded.updated_at, projection_version=excluded.projection_version;
    end;
    $$;
    create or replace function search_rebuild_projection() returns void language plpgsql as $$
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
        version='search-v2/contract-v1/local-v1/' || coalesce((select max(release) from occupation_reference),'none');
      delete from listing_search_projection;
      perform search_refresh_listing(id) from job_listing;
    end;
    $$;
    create function local_override_projection_changed() returns trigger language plpgsql as $$
    begin
      if TG_OP<>'INSERT' and old.job_listing_id is not null then perform search_refresh_listing(old.job_listing_id); end if;
      if TG_OP<>'DELETE' and new.job_listing_id is not null then perform search_refresh_listing(new.job_listing_id); end if;
      return null;
    end; $$;
    create trigger local_override_projection_changed after insert or update or delete on local_override
      for each row execute function local_override_projection_changed();
    select search_rebuild_projection();
  `.execute(database);
}
export async function down(): Promise<void> {
  throw new Error("Forward-only migrations cannot be rolled back");
}
