export type MigrationDependencies = {
  // Retained for existing callers; backup safety no longer depends on table presence.
  hasDatabase?: () => Promise<boolean>;
  getPendingMigrations: () => Promise<string[]>;
  createBackup: () => Promise<string>;
  verifyBackup: (path: string) => Promise<void>;
  finalizeBackup?: (path: string) => Promise<void>;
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

  // Bootstrap is a schema change too; its empty starting state must be recoverable.
  const backup = await dependencies.createBackup();
  await dependencies.verifyBackup(backup);
  await dependencies.finalizeBackup?.(backup);
  const applied = await dependencies.applyMigrations();

  return { applied, backup };
};
