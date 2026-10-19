import type { Migration, MigrationProvider } from "kysely";

import * as runtimeFoundation from "./001-runtime-foundation.js";
import * as canonicalCatalog from "./002-canonical-catalog.js";
import * as sourceStaging from "./003-source-staging.js";
import * as franceTravailDestinations from "./004-france-travail-destinations.js";
import * as sourceOperationState from "./005-source-operation-state.js";
import * as geographyReference from "./006-geography-reference.js";
import * as searchProjection from "./007-search-projection.js";
import * as destinationHealth from "./008-destination-health.js";
import * as privateCorrections from "./009-private-corrections.js";
import * as destinationCooldown from "./010-destination-cooldown.js";
import * as searchMaintenance from "./011-search-maintenance.js";
import * as searchSourceText from "./012-search-source-text.js";
import * as searchCoveringIndexes from "./013-search-covering-indexes.js";
export class AppMigrationProvider implements MigrationProvider {
  async getMigrations(): Promise<Record<string, Migration>> {
    return { "001_runtime_foundation": runtimeFoundation, "002_canonical_catalog": canonicalCatalog,
      "003_source_staging": sourceStaging, "004_france_travail_destinations": franceTravailDestinations,
      "005_source_operation_state": sourceOperationState,
      "006_geography_reference": geographyReference, "007_search_projection": searchProjection, "008_destination_health": destinationHealth, "009_private_corrections": privateCorrections, "010_destination_cooldown": destinationCooldown,
      "011_search_maintenance": searchMaintenance, "012_search_source_text": searchSourceText,
      "013_search_covering_indexes": searchCoveringIndexes };
  }
}
