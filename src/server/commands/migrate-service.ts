export type MigrationDependencies = {
  hasDatabase: () => Promise<boolean>;
  getPendingMigrations: () => Promise<string[]>;
  createBackup: () => Promise<string>;
  verifyBackup: (path: string) => Promise<void>;
  applyMigrations: () => Promise<string[]>;
};

export type MigrationResult = {
  applied: string[];
  backup: string | null;
};

export const migrateDatabase = async (dependencies: MigrationDependencies): Promise<MigrationResult> => {
  const pending = await dependencies.getPendingMigrations();
  if (pending.length === 0) {
    return { applied: [], backup: null };
  }

  const existingData = await dependencies.hasDatabase();
  let backup: string | null = null;

  if (existingData) {
    backup = await dependencies.createBackup();
    await dependencies.verifyBackup(backup);
  }

  const applied = await dependencies.applyMigrations();

  if (!existingData) {
    backup = await dependencies.createBackup();
    await dependencies.verifyBackup(backup);
  }

  return { applied, backup };
};
