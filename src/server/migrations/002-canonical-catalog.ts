import { sql, type Kysely } from "kysely";

export const up = async (database: Kysely<unknown>): Promise<void> => {
  await sql`
    create table source_sync_state (
      source_key text primary key references source_registry(source_key),
      checkpoint text,
      revision integer not null default 0 check (revision >= 0),
      last_complete_at timestamptz,
      source_view_updated_at timestamptz
    );
    create table ingestion_run (
      id uuid primary key default gen_random_uuid(),
      source_key text not null references source_registry(source_key),
      run_key text not null check (length(run_key) between 1 and 256),
      mode text not null check (mode in ('scheduled', 'manual', 'dry-run', 'backfill')),
      status text not null check (status in ('staged', 'completed', 'incomplete', 'failed')),
      base_checkpoint text,
      proposed_checkpoint text,
      base_revision integer not null check (base_revision >= 0),
      manifest jsonb,
      diagnostics jsonb not null default '[]'::jsonb,
      fetched_count integer not null default 0 check (fetched_count >= 0),
      accepted_count integer not null default 0 check (accepted_count >= 0),
      quarantined_count integer not null default 0 check (quarantined_count >= 0),
      withdrawn_count integer not null default 0 check (withdrawn_count >= 0),
      started_at timestamptz not null,
      completed_at timestamptz,
      unique (source_key, run_key),
      unique (source_key, id)
    );
    create table job_listing (
      id uuid primary key default gen_random_uuid(),
      source_key text not null references source_registry(source_key),
      source_listing_id text not null check (length(source_listing_id) between 1 and 512),
      upstream_publisher_name text,
      upstream_listing_id text,
      deduplication_fingerprint text check (deduplication_fingerprint ~ '^[0-9a-f]{64}$'),
      content_hash text,
      original_values jsonb,
      normalized_values jsonb,
      normalization_metadata jsonb not null default '{}'::jsonb,
      transformation_version text not null,
      lifecycle text not null default 'suppressed'
        check (lifecycle in ('available', 'stale', 'withdrawn', 'suppressed')),
      suppression_reason text,
      first_observed_at timestamptz not null,
      last_observed_at timestamptz not null,
      published_at timestamptz,
      expires_at timestamptz,
      withdrawn_at timestamptz,
      purge_after timestamptz,
      last_run_id uuid,
      unique (source_key, source_listing_id),
      unique (source_key, id),
      foreign key (source_key, last_run_id) references ingestion_run(source_key, id)
        on delete set null (last_run_id),
      constraint withdrawn_listing_minimized check (
        lifecycle <> 'withdrawn' or (
          content_hash is null and original_values is null and normalized_values is null
          and normalization_metadata = '{}'::jsonb
          and withdrawn_at is not null and purge_after is not null
          and purge_after >= withdrawn_at
        )
      )
    );
    create table employment_opportunity (
      id uuid primary key default gen_random_uuid(),
      earliest_published_at timestamptz,
      suppressed boolean not null default false,
      grouping_evidence jsonb not null default '[]'::jsonb,
      created_at timestamptz not null
    );
    create table opportunity_membership (
      job_listing_id uuid primary key references job_listing(id) on delete cascade,
      opportunity_id uuid not null references employment_opportunity(id) on delete cascade,
      joined_at timestamptz not null
    );
    create table application_destination (
      id uuid primary key default gen_random_uuid(),
      job_listing_id uuid not null references job_listing(id) on delete cascade,
      url text not null check (url ~ '^https://'),
      domain text not null,
      check_status text not null default 'pending'
        check (check_status in ('pending', 'valid', 'invalid')),
      last_checked_at timestamptz,
      failure_count integer not null default 0 check (failure_count >= 0),
      failure_code text,
      unique (job_listing_id, url)
    );
    create table location_claim (
      id uuid primary key default gen_random_uuid(),
      job_listing_id uuid not null references job_listing(id) on delete cascade,
      ordinal integer not null default 0 check (ordinal >= 0),
      original_evidence jsonb not null,
      latitude double precision check (latitude between -90 and 90),
      longitude double precision check (longitude between -180 and 180),
      precision text not null check (precision in (
        'point', 'address', 'street', 'locality', 'commune',
        'postal-ambiguous', 'department', 'region', 'unknown'
      )),
      point_geography geography(Point, 4326) generated always as (
        case when latitude is not null then
          ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography
        else null end
      ) stored,
      unique (job_listing_id, ordinal),
      constraint coordinate_pair check ((latitude is null) = (longitude is null))
    );
    create table listing_observation (
      source_key text not null references source_registry(source_key),
      run_id uuid not null,
      ordinal integer not null check (ordinal >= 0),
      job_listing_id uuid,
      source_listing_id text,
      content_hash text,
      outcome text not null check (outcome in ('accepted', 'rejected', 'deleted')),
      reason_code text,
      primary key (run_id, ordinal),
      foreign key (source_key, run_id) references ingestion_run(source_key, id) on delete cascade,
      foreign key (source_key, job_listing_id) references job_listing(source_key, id)
        on delete set null (job_listing_id)
    );
    create table local_override (
      id uuid primary key default gen_random_uuid(),
      job_listing_id uuid references job_listing(id) on delete cascade,
      opportunity_id uuid references employment_opportunity(id) on delete cascade,
      kind text not null check (kind in ('hide', 'correct', 'merge', 'keep-separate')),
      value jsonb,
      reason text not null check (length(trim(reason)) between 1 and 500),
      created_at timestamptz not null,
      cleared_at timestamptz,
      constraint override_target check (
        (job_listing_id is not null) <> (opportunity_id is not null)
      )
    );
    create table change_log (
      id uuid primary key default gen_random_uuid(),
      source_key text references source_registry(source_key),
      job_listing_id uuid,
      opportunity_id uuid references employment_opportunity(id) on delete set null,
      run_id uuid,
      origin text not null check (origin in ('source', 'system_rule', 'private_owner')),
      action text not null,
      created_at timestamptz not null,
      constraint change_source_required check (
        (run_id is null and job_listing_id is null) or source_key is not null
      ),
      foreign key (source_key, run_id) references ingestion_run(source_key, id)
        on delete set null (run_id),
      foreign key (source_key, job_listing_id) references job_listing(source_key, id)
        on delete set null (job_listing_id)
    );
    create index listing_source_lifecycle on job_listing(source_key, lifecycle);
    create index run_source_started on ingestion_run(source_key, started_at desc);
    create index membership_opportunity on opportunity_membership(opportunity_id);
    create index destination_listing on application_destination(job_listing_id);
    create index location_listing on location_claim(job_listing_id);
    create index location_geography on location_claim using gist(point_geography);
    create index change_listing_time on change_log(job_listing_id, created_at desc);
  `.execute(database);
};

export const down = async (): Promise<never> => {
  throw new Error("Forward-only migrations cannot be rolled back");
};
