export type ReadinessCheck = {
  name: string;
  status: "ready" | "degraded";
  message: string;
};

export type Readiness = {
  overall: "ready" | "degraded";
  checkedAt: string;
  checks: ReadinessCheck[];
};

const requiredExtensions = ["postgis", "pg_trgm", "unaccent"] as const;
const requiredSources = ["france-travail", "la-bonne-alternance"] as const;
const expectedSchemaVersion = 1;

export type ReadinessDependencies = {
  database: () => Promise<{ extensions: string[]; schemaVersion: number }>;
  sourceRegistry: () => Promise<{ approvedSources: string[] }>;
  credentials: () => Promise<Record<(typeof requiredSources)[number], "configured" | "missing">>;
  backup: () => Promise<{ state: "verified"; createdAt: string } | { state: "missing" | "invalid" }>;
  now: () => Date;
};

const ready = (name: string, message: string): ReadinessCheck => ({ name, status: "ready", message });
const degraded = (name: string, message: string): ReadinessCheck => ({ name, status: "degraded", message });

const sourceName = (source: (typeof requiredSources)[number]): string =>
  source === "france-travail" ? "France Travail" : "La bonne alternance";

export const checkReadiness = async (dependencies: ReadinessDependencies): Promise<Readiness> => {
  let database: Awaited<ReturnType<ReadinessDependencies["database"]>> | undefined;
  try {
    database = await dependencies.database();
  } catch {
    database = undefined;
  }

  const databaseCheck = database
    ? requiredExtensions.every((extension) => database.extensions.includes(extension))
      ? ready("database", "PostgreSQL and required extensions available")
      : degraded("database", "Required database extensions missing")
    : degraded("database", "Database unavailable");

  const schemaCheck = database?.schemaVersion === expectedSchemaVersion
    ? ready("schema", `Schema version ${expectedSchemaVersion}`)
    : degraded("schema", `Expected schema version ${expectedSchemaVersion}`);

  let sourceRegistryCheck: ReadinessCheck;
  try {
    const registry = await dependencies.sourceRegistry();
    const missing = requiredSources.filter((source) => !registry.approvedSources.includes(source));
    sourceRegistryCheck = missing.length === 0
      ? ready("source-registry", "Approved Sources configured")
      : degraded("source-registry", `Missing approved Sources: ${missing.map(sourceName).join(", ")}`);
  } catch {
    sourceRegistryCheck = degraded("source-registry", "Source Registry unavailable");
  }

  let credentialsCheck: ReadinessCheck;
  try {
    const credentials = await dependencies.credentials();
    const missing = requiredSources.filter((source) => credentials[source] !== "configured");
    credentialsCheck = missing.length === 0
      ? ready("credentials", "Source credentials configured")
      : degraded("credentials", `Missing credentials: ${missing.map(sourceName).join(", ")}`);
  } catch {
    credentialsCheck = degraded("credentials", "Credential configuration unavailable");
  }

  let backupCheck: ReadinessCheck;
  try {
    const backup = await dependencies.backup();
    backupCheck = backup.state === "verified"
      ? ready("backup", `Verified backup from ${backup.createdAt}`)
      : degraded("backup", backup.state === "missing" ? "No verified backup found" : "Latest backup is invalid");
  } catch {
    backupCheck = degraded("backup", "Backup state unavailable");
  }

  const checks = [databaseCheck, schemaCheck, sourceRegistryCheck, credentialsCheck, backupCheck];
  return {
    overall: checks.every((check) => check.status === "ready") ? "ready" : "degraded",
    checkedAt: dependencies.now().toISOString(),
    checks,
  };
};
