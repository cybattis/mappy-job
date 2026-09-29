import { sql, type Kysely } from "kysely";
import type { AppConfig } from "../../server/config.js";
import type { DatabaseSchema } from "../../server/database.js";
import { findLatestBackup } from "../../server/backup.js";
import { currentSchemaMigration, currentSchemaVersion } from "../../server/migrations/version.js";
import type { ReadinessDependencies } from "./readiness.js";
import { evaluateSourcePermission, isValidSourceRegistryEntry } from "../source-ingestion/permission.js";

export interface LiveReadinessOptions {
  config: AppConfig;
  db: Kysely<DatabaseSchema>;
  verifyBackup?: (filePath: string) => Promise<void>;
}

export const buildLiveReadinessDependencies = (
  options: LiveReadinessOptions
): ReadinessDependencies => {
  const { config, db, verifyBackup } = options;

  return {
    database: async () => {
      const extResult = await sql<{ extname: string }>`
        SELECT extname FROM pg_extension
      `.execute(db);
      const extensions = extResult.rows.map((r) => r.extname);

      let schemaVersion = 0;
      try {
        const migrationResult = await sql<{ name: string }>`
          SELECT name FROM kysely_migration ORDER BY timestamp DESC, name DESC LIMIT 1
        `.execute(db);
        const latest = migrationResult.rows[0]?.name;
        if (latest === currentSchemaMigration) {
          schemaVersion = currentSchemaVersion;
        }
      } catch {
        schemaVersion = 0;
      }

      return { extensions, schemaVersion };
    },

    sourceRegistry: async () => {
      const result = await db.selectFrom("source_registry").selectAll().execute();
      const acceptedVersions: Record<string, string | undefined> = {
        "france-travail": config.FRANCE_TRAVAIL_ACCEPTED_TERMS_VERSION,
        "la-bonne-alternance": config.LA_BONNE_ALTERNANCE_ACCEPTED_TERMS_VERSION,
      };
      return {
        approvedSources: result.filter((entry) =>
          isValidSourceRegistryEntry(entry) && entry.permission_status === "approved")
          .map((entry) => entry.source_key),
        permittedSources: result.filter((entry) =>
          evaluateSourcePermission(entry, acceptedVersions[entry.source_key]) === "permitted")
          .map((entry) => entry.source_key),
      };
    },

    credentials: async () => {
      const hasFranceTravail = Boolean(
        config.FRANCE_TRAVAIL_CLIENT_ID?.trim() && config.FRANCE_TRAVAIL_CLIENT_SECRET?.trim()
      );
      const hasLaBonneAlternance = Boolean(config.LA_BONNE_ALTERNANCE_API_KEY?.trim());

      return {
        "france-travail": hasFranceTravail ? "configured" : "missing",
        "la-bonne-alternance": hasLaBonneAlternance ? "configured" : "missing",
      };
    },

    backup: async () => {
      return findLatestBackup({ backupDir: config.BACKUP_DIR, verifyBackup });
    },

    now: () => new Date(),
  };
};
