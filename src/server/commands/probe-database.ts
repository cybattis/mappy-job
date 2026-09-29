import pg from "pg";

export const probeDatabase = async (databaseUrl: string): Promise<boolean> => {
  const client = new pg.Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 1000,
    statement_timeout: 1000,
    query_timeout: 1000,
  });
  try {
    await client.connect();
    await client.query("select 1");
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => undefined);
  }
};

if (process.argv[1]?.endsWith("probe-database.ts") || process.argv[1]?.endsWith("probe-database.js")) {
  // Credentials stay in the environment, never process arguments or diagnostics.
  probeDatabase(process.env.DATABASE_URL ?? "")
    .then((ready) => process.exit(ready ? 0 : 1))
    .catch(() => process.exit(1));
}
