import { describe, expect, it } from "vitest";
import { buildLiveReadinessDependencies } from "./create-readiness-provider.js";

describe("buildLiveReadinessDependencies", () => {
  it("inspects credentials from environment without returning secret values", async () => {
    const deps = buildLiveReadinessDependencies({
      config: {
        APP_HOST: "127.0.0.1",
        APP_PORT: 3080,
        DATABASE_URL: "postgres://localhost/test",
        BACKUP_DIR: "./backups",
        FRANCE_TRAVAIL_CLIENT_ID: "ft-id",
        FRANCE_TRAVAIL_CLIENT_SECRET: "secret-super-sensitive",
        LA_BONNE_ALTERNANCE_API_KEY: "lba-key-sensitive",
      },
      db: {} as any,
    });

    const creds = await deps.credentials();
    expect(creds).toEqual({
      "france-travail": "configured",
      "la-bonne-alternance": "configured",
    });
    expect(JSON.stringify(creds)).not.toContain("secret-super-sensitive");
    expect(JSON.stringify(creds)).not.toContain("lba-key-sensitive");
  });

  it("marks missing credentials when environment variables are unset", async () => {
    const deps = buildLiveReadinessDependencies({
      config: {
        APP_HOST: "127.0.0.1",
        APP_PORT: 3080,
        DATABASE_URL: "postgres://localhost/test",
        BACKUP_DIR: "./backups",
      },
      db: {} as any,
    });

    const creds = await deps.credentials();
    expect(creds).toEqual({
      "france-travail": "missing",
      "la-bonne-alternance": "missing",
    });
  });
});
