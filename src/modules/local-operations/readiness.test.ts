import { describe, expect, it } from "vitest";

import { checkReadiness, type ReadinessDependencies } from "./readiness.js";

const healthyDependencies = (): ReadinessDependencies => ({
  database: async () => ({ extensions: ["postgis", "pg_trgm", "unaccent"], schemaVersion: 1 }),
  sourceRegistry: async () => ({ approvedSources: ["france-travail", "la-bonne-alternance"] }),
  credentials: async () => ({
    "france-travail": "configured",
    "la-bonne-alternance": "configured",
  }),
  backup: async () => ({ state: "verified", createdAt: "2026-01-01T00:00:00.000Z" }),
  now: () => new Date("2026-01-01T01:00:00.000Z"),
});

describe("startup readiness", () => {
  it("reports ready when production prerequisites pass", async () => {
    const result = await checkReadiness(healthyDependencies());

    expect(result.overall).toBe("ready");
    expect(result.checks.map(({ name, status }) => ({ name, status }))).toEqual([
      { name: "database", status: "ready" },
      { name: "schema", status: "ready" },
      { name: "source-registry", status: "ready" },
      { name: "credentials", status: "ready" },
      { name: "backup", status: "ready" },
    ]);
  });

  it("reports degraded checks without exposing credential values", async () => {
    const dependencies = healthyDependencies();
    dependencies.credentials = async () => ({
      "france-travail": "missing",
      "la-bonne-alternance": "configured",
    });
    dependencies.backup = async () => ({ state: "missing" });

    const result = await checkReadiness(dependencies);

    expect(result.overall).toBe("degraded");
    expect(result.checks).toContainEqual({
      name: "credentials",
      status: "degraded",
      message: "Missing credentials: France Travail",
    });
    expect(result.checks).toContainEqual({
      name: "backup",
      status: "degraded",
      message: "No verified backup found",
    });
    expect(JSON.stringify(result)).not.toContain("client-secret");
  });

  it("reports database failure while completing independent checks", async () => {
    const dependencies = healthyDependencies();
    dependencies.database = async () => {
      throw new Error("password=client-secret connection refused");
    };

    const result = await checkReadiness(dependencies);

    expect(result.overall).toBe("degraded");
    expect(result.checks[0]).toEqual({
      name: "database",
      status: "degraded",
      message: "Database unavailable",
    });
    expect(JSON.stringify(result)).not.toContain("client-secret");
    expect(result.checks).toHaveLength(5);
  });
});
