import { describe, expect, it, vi } from "vitest";
import { createDatabase } from "../../server/database.js";
import { loadConfig } from "../../server/config.js";
import { deterministicSourcesFixture } from "../../test/fixtures/sources.js";
import { buildLiveReadinessDependencies } from "./create-readiness-provider.js";

describe("buildLiveReadinessDependencies", () => {
  for (const [migration, expectedVersion] of [
    ["013_search_covering_indexes", 13], ["012_search_source_text", 0], ["011_search_maintenance", 0], ["010_destination_cooldown", 0], ["009_private_corrections", 0], ["008_destination_health", 0], ["007_search_projection", 0], ["006_geography_reference", 0], ["005_source_operation_state", 0], ["004_france_travail_destinations", 0], ["003_source_staging", 0], ["002_canonical_catalog", 0], ["001_runtime_foundation", 0], ["999_unknown", 0],
  ] as const) {
    it(`recognizes only the supported schema ledger entry (${migration})`, async () => {
      const db = createDatabase("postgres://localhost/unused");
      try {
        const execute = vi.spyOn(db.getExecutor(), "executeQuery")
          .mockResolvedValueOnce({ rows: [{ extname: "postgis" }, { extname: "pg_trgm" }, { extname: "unaccent" }] })
          .mockResolvedValueOnce({ rows: [{ name: migration }] });
        const deps = buildLiveReadinessDependencies({
          db, config: loadConfig({ DATABASE_URL: "postgres://localhost/unused" }),
        });
        expect(await deps.database()).toEqual({
          extensions: ["postgis", "pg_trgm", "unaccent"], schemaVersion: expectedVersion,
        });
        expect(execute.mock.calls[1]?.[0].sql.replace(/\s+/g, " "))
          .toContain("ORDER BY timestamp DESC, name DESC LIMIT 1");
      } finally { await db.destroy(); }
    });
  }

  it("keeps schema unready when the migration ledger cannot be read", async () => {
    const db = createDatabase("postgres://localhost/unused");
    try {
      vi.spyOn(db.getExecutor(), "executeQuery")
        .mockResolvedValueOnce({ rows: [{ extname: "postgis" }] })
        .mockRejectedValueOnce(new Error("ledger unavailable password=secret"));
      const deps = buildLiveReadinessDependencies({
        db, config: loadConfig({ DATABASE_URL: "postgres://localhost/unused" }),
      });
      expect(await deps.database()).toEqual({ extensions: ["postgis"], schemaVersion: 0 });
    } finally { await db.destroy(); }
  });
  it("permits approved placeholder registry without acceptance", async () => {
    const db = createDatabase("postgres://localhost/unused");
    try {
      vi.spyOn(db.getExecutor(), "executeQuery").mockResolvedValue({ rows: deterministicSourcesFixture });
      const deps = buildLiveReadinessDependencies({
        db,
        config: {
          APP_HOST: "127.0.0.1", APP_PORT: 3080, FRANCE_TRAVAIL_SYNC_ENABLED: false, FRANCE_TRAVAIL_LINK_CHECK_CONCURRENCY: 4,
          DATABASE_URL: "postgres://localhost/unused", BACKUP_DIR: "./backups",
        },
      });
      expect(await deps.sourceRegistry()).toEqual({
        approvedSources: ["france-travail", "la-bonne-alternance"],
        permittedSources: ["france-travail", "la-bonne-alternance"],
      });
    } finally { await db.destroy(); }
  });

  it("reports only valid registry entries regardless of mismatched terms", async () => {
    const db = createDatabase("postgres://localhost/unused");
    try {
      vi.spyOn(db.getExecutor(), "executeQuery").mockResolvedValue({ rows: deterministicSourcesFixture
        .map((entry) => ({ ...entry, terms_version: "fixture-terms-v1",
          attribution: entry.source_key === "la-bonne-alternance" ? "" : entry.attribution })) });
      const deps = buildLiveReadinessDependencies({
        db,
        config: {
          APP_HOST: "127.0.0.1", APP_PORT: 3080, FRANCE_TRAVAIL_SYNC_ENABLED: false, FRANCE_TRAVAIL_LINK_CHECK_CONCURRENCY: 4,
          DATABASE_URL: "postgres://localhost/unused", BACKUP_DIR: "./backups",
          FRANCE_TRAVAIL_ACCEPTED_TERMS_VERSION: "old-version",
          LA_BONNE_ALTERNANCE_ACCEPTED_TERMS_VERSION: "fixture-terms-v1",
        },
      });
      expect(await deps.sourceRegistry()).toEqual({
        approvedSources: ["france-travail"], permittedSources: ["france-travail"],
      });
    } finally { await db.destroy(); }
  });
  it("keeps revoked registry blocked despite optional acceptance", async () => {
    const db = createDatabase("postgres://localhost/unused");
    try {
      vi.spyOn(db.getExecutor(), "executeQuery").mockResolvedValue({ rows:
        deterministicSourcesFixture.map((entry) => ({ ...entry, permission_status: "revoked" })) });
      const deps = buildLiveReadinessDependencies({ db,
        config: loadConfig({ DATABASE_URL: "postgres://localhost/unused" }),
      });
      expect(await deps.sourceRegistry()).toEqual({ approvedSources: [], permittedSources: [] });
    } finally { await db.destroy(); }
  });

  it("treats whitespace-only credentials as missing", async () => {
    const db = createDatabase("postgres://localhost/unused");
    try {
      const deps = buildLiveReadinessDependencies({
        db, config: loadConfig({ DATABASE_URL: "postgres://localhost/unused",
          FRANCE_TRAVAIL_CLIENT_ID: " ", FRANCE_TRAVAIL_CLIENT_SECRET: "\t",
          LA_BONNE_ALTERNANCE_API_KEY: "\n" }),
      });
      expect(await deps.credentials()).toEqual({
        "france-travail": "missing", "la-bonne-alternance": "missing",
      });
    } finally { await db.destroy(); }
  });

  it("inspects credentials from environment without returning secret values", async () => {
    const deps = buildLiveReadinessDependencies({
      config: {
        APP_HOST: "127.0.0.1", FRANCE_TRAVAIL_SYNC_ENABLED: false, FRANCE_TRAVAIL_LINK_CHECK_CONCURRENCY: 4,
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
        APP_HOST: "127.0.0.1", FRANCE_TRAVAIL_SYNC_ENABLED: false, FRANCE_TRAVAIL_LINK_CHECK_CONCURRENCY: 4,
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
