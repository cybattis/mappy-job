import { Kysely, PostgresDialect, type ColumnType, type Generated } from "kysely";
import pg from "pg";

type Timestamp = ColumnType<Date, Date | string, Date | string>;
type NullableTimestamp = ColumnType<Date | null, Date | string | null, Date | string | null>;
type JsonColumn = ColumnType<unknown, string, string>;
type DefaultedJsonColumn = ColumnType<unknown, string | undefined, string>;
type NullableJsonColumn = ColumnType<unknown, string | null, string | null>;

export type DatabaseSchema = {
  destination_host_cooldown: {source_key:string;hostname:string;retry_at:NullableTimestamp;unsupported:boolean};
  geography_reference: { singleton: Generated<boolean>; version: string; manifest: JsonColumn; imported_at: Timestamp };
  geography_commune: { code: string; name: string; parent_code: string | null; department_code: string; region_code: string;
    latitude: number; longitude: number; reference_version: string; point_method: string;
    point_geography: ColumnType<string, never, never> };
  geography_postal: { commune_code: string; postal_code: string };
  geography_department: { code: string; name: string; region_code: string };
  geography_region: { code: string; name: string };
  geocoding_queue: { claim_id: string; evidence_hash: string; reference_version: string; attempts: Generated<number>;
    state: Generated<"pending" | "completed" | "failed">; next_run_at: ColumnType<Date, Date | string | undefined, Date | string>;
    last_error: Generated<string | null>; updated_at: ColumnType<Date, Date | string | undefined, Date | string> };
  geocoding_cache: { cache_key: string; reference_version: string; transformation_version: string; result: JsonColumn; processed_at: Timestamp };
  occupation_reference: { code: string; label: string; parent_code: string | null; appellations: string[]; release: string };
  occupation_ancestor: { ancestor_code: string; descendant_code: string };
  occupation_reference_manifest: { singleton: Generated<boolean>; manifest: JsonColumn };
  search_projection_state: { singleton: Generated<boolean>; version: string; generation: Generated<string> };
  listing_search_projection: { listing_id: string; title: string; occupation_text: string; heading: string;
    heading_document: ColumnType<string, never, never>; document: ColumnType<string, never, never>;
    contract_group: string; work_location_mode: string; occupation_codes: string[]; updated_at: NullableTimestamp; projection_version: string;
    source_text_complete: Generated<boolean> };
  source_operation_state: {
    source_key: string; operation_key: string; report: JsonColumn; last_error: string | null;
    next_run_at: NullableTimestamp; updated_at: Timestamp;
  };
  source_registry: {
    source_key: string;
    display_name: string;
    permission_status: string;
    terms_version: string;
    cadence: string;
    retention_policy: string;
    attribution: string;
    allowed_operations: string;
    permitted_domains: string;
  };
  source_staging_run: {
    run_id: string; source_key: string; permission_status: string;
    terms_version: string; accepted_terms_version: string;
    observation_count: number; observation_bytes: number;
  };
  source_staging_observation: {
    run_id: string; ordinal: number; prepared: JsonColumn;
  };
  source_sync_state: {
    source_key: string; checkpoint: string | null; revision: Generated<number>;
    last_complete_at: NullableTimestamp; source_view_updated_at: NullableTimestamp;
  };
  ingestion_run: {
    id: Generated<string>; source_key: string; run_key: string;
    mode: "scheduled" | "manual" | "dry-run" | "backfill";
    status: "staged" | "completed" | "incomplete" | "failed";
    base_checkpoint: string | null; proposed_checkpoint: string | null; base_revision: number;
    manifest: NullableJsonColumn; diagnostics: DefaultedJsonColumn;
    fetched_count: Generated<number>; accepted_count: Generated<number>;
    quarantined_count: Generated<number>; withdrawn_count: Generated<number>;
    started_at: Timestamp; completed_at: NullableTimestamp;
  };
  job_listing: {
    id: Generated<string>; source_key: string; source_listing_id: string;
    upstream_publisher_name: string | null; upstream_listing_id: string | null;
    deduplication_fingerprint: string | null;
    content_hash: string | null; original_values: NullableJsonColumn;
    normalized_values: NullableJsonColumn; normalization_metadata: DefaultedJsonColumn;
    transformation_version: string; lifecycle: "available" | "stale" | "withdrawn" | "suppressed";
    suppression_reason: string | null; first_observed_at: Timestamp; last_observed_at: Timestamp;
    published_at: NullableTimestamp; expires_at: NullableTimestamp;
    withdrawn_at: NullableTimestamp; purge_after: NullableTimestamp; last_run_id: string | null;
  };
  employment_opportunity: {
    id: Generated<string>; earliest_published_at: NullableTimestamp;
    suppressed: Generated<boolean>; grouping_evidence: DefaultedJsonColumn; created_at: Timestamp;
  };
  opportunity_membership: {
    job_listing_id: string; opportunity_id: string; joined_at: Timestamp;
  };
  application_destination: {
    id: Generated<string>; job_listing_id: string; url: string; domain: string;
    check_status: Generated<"pending" | "valid" | "invalid">;
    last_checked_at: NullableTimestamp; failure_count: Generated<number>; failure_code: string | null;
    last_attempted_at: Generated<Date | null>; next_check_at: Generated<Date | null>; first_failure_at: Generated<Date | null>;
    suppressed_at: Generated<Date | null>; recovery_started_at: Generated<Date | null>; recovery_successes: Generated<number>;
  };
  location_claim: {
    id: Generated<string>; job_listing_id: string; ordinal: Generated<number>; original_evidence: JsonColumn;
    latitude: number | null; longitude: number | null;
    point_geography: ColumnType<string | null, never, never>;
    precision: "point" | "address" | "street" | "locality" | "commune" |
      "postal-ambiguous" | "department" | "region" | "unknown";
    commune_code: Generated<string | null>; reference_version: Generated<string>; transformation_version: Generated<string>;
  };
  listing_observation: {
    source_key: string; run_id: string; ordinal: number; job_listing_id: string | null; source_listing_id: string | null;
    content_hash: string | null; outcome: "accepted" | "rejected" | "deleted"; reason_code: string | null;
  };
  local_override: {
    id: Generated<string>; job_listing_id: string | null; opportunity_id: string | null;
    source_key: Generated<string | null>; source_listing_id: Generated<string | null>;
    kind: "hide" | "correct" | "merge" | "keep-separate";
    value: NullableJsonColumn; reason: string; created_at: Timestamp; cleared_at: NullableTimestamp;
  };
  change_log: {
    id: Generated<string>; source_key: string | null; job_listing_id: string | null; opportunity_id: string | null;
    run_id: string | null; origin: "source" | "system_rule" | "private_owner";
    action: string; created_at: Timestamp; override_id: Generated<string | null>;
  };
};

export const createDatabase = (
  connectionString: string,
  options: { purpose?: "runtime" | "maintenance" } = {}
) => {
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 3000,
    ...(options.purpose === "maintenance" ? {} : {
      statement_timeout: 5000,
      query_timeout: 6000,
    }),
  });
  // pg evicts failed idle clients; readiness handles query failures without exposing raw client errors.
  pool.on("error", () => {});
  return new Kysely<DatabaseSchema>({ dialect: new PostgresDialect({ pool }) });
};
