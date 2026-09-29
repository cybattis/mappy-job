import type { Migration, MigrationProvider } from "kysely";

import * as runtimeFoundation from "./001-runtime-foundation.js";
import * as canonicalCatalog from "./002-canonical-catalog.js";
import { currentSchemaMigration } from "./version.js";

export class AppMigrationProvider implements MigrationProvider {
  async getMigrations(): Promise<Record<string, Migration>> {
    return { "001_runtime_foundation": runtimeFoundation, [currentSchemaMigration]: canonicalCatalog };
  }
}
