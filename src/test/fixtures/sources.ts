export interface SourceRegistryFixture {
  source_key: string;
  display_name: string;
  permission_status: "approved" | "paused" | "revoked";
  terms_version: string;
  cadence: string;
  retention_policy: string;
  attribution: string;
  allowed_operations: string;
  permitted_domains: string;
}

export const deterministicSourcesFixture: SourceRegistryFixture[] = [
  {
    source_key: "france-travail",
    display_name: "France Travail",
    permission_status: "approved",
    terms_version: "owner-confirmed-at-runtime",
    cadence: "incremental and complete every 24 hours",
    retention_policy: "approved fields only; raw payload transient",
    attribution: "France Travail name, logo, update date, and license link",
    allowed_operations: "authenticated API ingestion, normalization, local display, application linking",
    permitted_domains: "api.francetravail.io, francetravail.fr",
  },
  {
    source_key: "la-bonne-alternance",
    display_name: "La bonne alternance",
    permission_status: "approved",
    terms_version: "owner-confirmed-at-runtime",
    cadence: "daily after 03:00 export rebuild",
    retention_policy: "approved fields only; raw payload transient",
    attribution: "La bonne alternance name, logo, update date, and license link",
    allowed_operations: "jobs API ingestion, normalization, local non-commercial display, application linking",
    permitted_domains: "labonnealternance.apprentissage.beta.gouv.fr",
  },
];
