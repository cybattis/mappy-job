import { sql, Migrator, type Kysely } from "kysely";
import { loadConfig } from "../config.js";
import { createDatabase } from "../database.js";
import { AppMigrationProvider } from "../migrations/provider.js";
import { createPgDumpBackup, verifyPgRestore } from "../backup.js";
import { migrateDatabase } from "./migrate-service.js";

export const checkDatabaseHasTables = async <T>(db: Kysely<T>): Promise<boolean> => {
  const result = await sql<{ count: string }>`
    SELECT count(*)::text as count
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
  `.execute(db);

  const count = Number(result.rows[0]?.count ?? "0");
  return count > 0;
};

export const runMigrations = async (
  databaseUrl?: string,
  backupDir?: string
) => {
  const config = loadConfig();
  const dbUrl = databaseUrl ?? config.DATABASE_URL;
  const bDir = backupDir ?? config.BACKUP_DIR;

  const db = createDatabase(dbUrl);

  try {
    const result = await migrateDatabase({
      hasDatabase: () => checkDatabaseHasTables(db),
      createBackup: () => createPgDumpBackup(dbUrl, bDir),
      verifyBackup: (filePath) => verifyPgRestore(filePath),
      applyMigrations: async () => {
        const migrator = new Migrator({
          db: db as unknown as Kysely<unknown>,
          provider: new AppMigrationProvider(),
        });
        const { error, results } = await migrator.migrateToLatest();
        if (error) {
          throw error;
        }
        return results?.map((r) => r.migrationName) ?? [];
      },
    });

    return result;
  } finally {
    await db.destroy();
  }
};

if (process.argv[1]?.endsWith("migrate.ts") || process.argv[1]?.endsWith("migrate.js")) {
  runMigrations()
    .then((result) => {
      console.log(`Migrations complete. Applied: ${result.applied.join(", ") || "none"}`);
      if (result.backup) {
        console.log(`Pre-migration backup verified: ${result.backup}`);
      }
      process.exit(0);
    })
    .catch((error) => {
      console.error("Migration failed:", error);
      process.exit(1);
    });
}
