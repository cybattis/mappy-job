import { sql, type Kysely } from "kysely";

export const up = async (database: Kysely<unknown>): Promise<void> => {
  await sql`create extension if not exists postgis`.execute(database);
  await sql`create extension if not exists pg_trgm`.execute(database);
  await sql`create extension if not exists unaccent`.execute(database);

  await database.schema
    .createTable("source_registry")
    .ifNotExists()
    .addColumn("source_key", "text", (column) => column.primaryKey())
    .addColumn("display_name", "text", (column) => column.notNull())
    .addColumn("permission_status", "text", (column) => column.notNull())
    .addColumn("terms_version", "text", (column) => column.notNull())
    .addColumn("cadence", "text", (column) => column.notNull())
    .addColumn("retention_policy", "text", (column) => column.notNull())
    .addColumn("attribution", "text", (column) => column.notNull())
    .addColumn("allowed_operations", "text", (column) => column.notNull())
    .addColumn("permitted_domains", "text", (column) => column.notNull())
    .execute();

  await sql`
    insert into source_registry (
      source_key, display_name, permission_status, terms_version, cadence,
      retention_policy, attribution, allowed_operations, permitted_domains
    ) values
      (
        'france-travail', 'France Travail', 'approved', 'owner-confirmed-at-runtime',
        'incremental and complete every 24 hours', 'approved fields only; raw payload transient',
        'France Travail name, logo, update date, and license link',
        'authenticated API ingestion, normalization, local display, application linking',
        'api.francetravail.io, francetravail.fr'
      ),
      (
        'la-bonne-alternance', 'La bonne alternance', 'approved', 'owner-confirmed-at-runtime',
        'daily after 03:00 export rebuild', 'approved fields only; raw payload transient',
        'La bonne alternance name, logo, update date, and license link',
        'jobs API ingestion, normalization, local non-commercial display, application linking',
        'labonnealternance.apprentissage.beta.gouv.fr'
      )
    on conflict (source_key) do update set
      display_name = excluded.display_name,
      permission_status = excluded.permission_status,
      terms_version = excluded.terms_version,
      cadence = excluded.cadence,
      retention_policy = excluded.retention_policy,
      attribution = excluded.attribution,
      allowed_operations = excluded.allowed_operations,
      permitted_domains = excluded.permitted_domains
  `.execute(database);
};

export const down = async (): Promise<never> => {
  throw new Error("Forward-only migrations cannot be rolled back");
};
