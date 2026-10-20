import { sql, Migrator, type Kysely } from "kysely";
import { loadConfig } from "../config.js";
import { createDatabase } from "../database.js";
import { AppMigrationProvider } from "../migrations/provider.js";
import { createPgDumpBackup, pruneBackups, verifyPgRestore } from "../backup.js";
import { migrateDatabase } from "./migrate-service.js";

export const checkDatabaseHasTables = async <T>(db: Kysely<T>): Promise<boolean> => {
  const result = await sql<{ count: string }>`
    SELECT count(*)::text as count
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_type = 'BASE TABLE'
      AND table_name NOT IN ('kysely_migration', 'kysely_migration_lock')
  `.execute(db);

  const count = Number(result.rows[0]?.count ?? "0");
  return count > 0;
};

export type MigrationBackupOperations = {
  create: (databaseUrl: string, backupDir: string) => Promise<string>;
  verify: (filePath: string) => Promise<void>;
};

const defaultBackupOperations: MigrationBackupOperations = {
  create: createPgDumpBackup,
  verify: verifyPgRestore,
};

export const runMigrations = async (
  databaseUrl?: string,
  backupDir?: string,
  backupOperations: MigrationBackupOperations = defaultBackupOperations
) => {
  const config = databaseUrl
    ? { DATABASE_URL: databaseUrl, BACKUP_DIR: backupDir ?? "./backups" }
    : loadConfig();
  const dbUrl = databaseUrl ?? config.DATABASE_URL;
  const resolvedBackupDir = backupDir ?? config.BACKUP_DIR;

  const db = createDatabase(dbUrl, { purpose: "maintenance" });

  try {
    return await db.connection().execute(async (connection) => {
      // Hold one session lock across the dump and migrations, before Kysely takes its own lock.
      await sql`select pg_advisory_lock(1835102320, 23)`.execute(connection);
      try {
        return await migrateDatabase({
          hasDatabase: () => checkDatabaseHasTables(connection),
          getPendingMigrations: async () => {
            const migrator = new Migrator({
              db: connection as unknown as Kysely<unknown>,
              provider: new AppMigrationProvider(),
            });
            const migrations = await migrator.getMigrations();
            return migrations
              .filter((migration) => !migration.executedAt)
              .map((migration) => migration.name);
          },
          createBackup: () => backupOperations.create(dbUrl, resolvedBackupDir),
          verifyBackup: (filePath) => backupOperations.verify(filePath),
          finalizeBackup: async (filePath) => {
            await pruneBackups(resolvedBackupDir, 7, filePath);
          },
          applyMigrations: async () => {
            const migrator = new Migrator({
              db: connection as unknown as Kysely<unknown>,
              provider: new AppMigrationProvider(),
            });
            const { error, results } = await migrator.migrateToLatest();
            if (error) {
              throw error;
            }
            return results?.map((r) => r.migrationName) ?? [];
          },
        });
      } finally {
        await sql`select pg_advisory_unlock(1835102320, 23)`.execute(connection);
      }
    });
  } finally {
    await db.destroy();
  }
};

if (process.argv[1]?.endsWith("migrate.ts") || process.argv[1]?.endsWith("migrate.js")) {
  runMigrations()
    .then((result) => {
      console.log(`Migrations complete. Applied: ${result.applied.join(", ") || "none"}`);
      if (result.backup) {
        console.log(`Backup verified: ${result.backup}`);
      }
      process.exit(0);
    })
    .catch((error) => {
      console.error("Migration failed:", error);
      process.exit(1);
    });
}
