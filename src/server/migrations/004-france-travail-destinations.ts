import { sql, type Kysely } from "kysely";

// Expand the original maintained France Travail policy for its documented application gateway.
// Preserve owner-customized domains and approval status, including paused/revoked Sources.
export async function up<T>(database: Kysely<T>): Promise<void> {
  await sql`update source_registry
    set permitted_domains = 'api.francetravail.io, francetravail.fr, candidat.francetravail.fr'
    where source_key = 'france-travail'
      and permitted_domains = 'api.francetravail.io, francetravail.fr'`.execute(database);
}

export async function down<T>(database: Kysely<T>): Promise<void> {
  await sql`update source_registry
    set permitted_domains = 'api.francetravail.io, francetravail.fr'
    where source_key = 'france-travail'
      and permitted_domains = 'api.francetravail.io, francetravail.fr, candidat.francetravail.fr'`.execute(database);
}
