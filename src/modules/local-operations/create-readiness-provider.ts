import { sql, type Kysely } from "kysely";
import type { AppConfig } from "../../server/config.js";
import type { DatabaseSchema } from "../../server/database.js";
import { findLatestBackup } from "../../server/backup.js";
import type { ReadinessDependencies } from "./readiness.js";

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
          SELECT name FROM kysely_migration ORDER BY timestamp DESC LIMIT 1
        `.execute(db);
        const latest = migrationResult.rows[0]?.name;
        if (latest === "001_runtime_foundation") {
          schemaVersion = 1;
        }
      } catch {
        schemaVersion = 0;
      }

      return { extensions, schemaVersion };
    },

    sourceRegistry: async () => {
      const result = await db
        .selectFrom("source_registry")
        .select("source_key")
        .where("permission_status", "=", "approved")
        .execute();
      return {
        approvedSources: result.map((r) => r.source_key),
      };
    },

    credentials: async () => {
      const hasFranceTravail = Boolean(
        config.FRANCE_TRAVAIL_CLIENT_ID && config.FRANCE_TRAVAIL_CLIENT_SECRET
      );
      const hasLaBonneAlternance = Boolean(config.LA_BONNE_ALTERNANCE_API_KEY);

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
