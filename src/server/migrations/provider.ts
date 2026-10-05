import type { Migration, MigrationProvider } from "kysely";

import * as runtimeFoundation from "./001-runtime-foundation.js";
import * as canonicalCatalog from "./002-canonical-catalog.js";
import * as sourceStaging from "./003-source-staging.js";
import * as franceTravailDestinations from "./004-france-travail-destinations.js";
export class AppMigrationProvider implements MigrationProvider {
  async getMigrations(): Promise<Record<string, Migration>> {
    return { "001_runtime_foundation": runtimeFoundation, "002_canonical_catalog": canonicalCatalog,
      "003_source_staging": sourceStaging, "004_france_travail_destinations": franceTravailDestinations };
  }
}
