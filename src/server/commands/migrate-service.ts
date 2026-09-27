export type MigrationDependencies = {
  hasDatabase: () => Promise<boolean>;
  createBackup: () => Promise<string>;
  verifyBackup: (path: string) => Promise<void>;
  applyMigrations: () => Promise<string[]>;
};

export type MigrationResult = {
  applied: string[];
  backup: string | null;
};

export const migrateDatabase = async (dependencies: MigrationDependencies): Promise<MigrationResult> => {
  let backup: string | null = null;

  if (await dependencies.hasDatabase()) {
    backup = await dependencies.createBackup();
    await dependencies.verifyBackup(backup);
  }

  const applied = await dependencies.applyMigrations();
  return { applied, backup };
};
