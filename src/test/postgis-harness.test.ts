import { describe, expect, it } from "vitest";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as os from "node:os";
import { sql } from "kysely";

import { startIsolatedPostgis } from "./postgis-harness.js";
import { assertCanonicalCatalog } from "./canonical-catalog-assertions.js";
import { deterministicSourcesFixture } from "./fixtures/sources.js";
import { createDatabase } from "../server/database.js";
import { runMigrations } from "../server/commands/migrate.js";
import { buildLiveReadinessDependencies } from "../modules/local-operations/create-readiness-provider.js";
import { checkReadiness } from "../modules/local-operations/readiness.js";
import { createServer } from "../server/http/create-server.js";

describe("PostGIS Integration Test Harness", () => {
  it(
    "starts isolated PostGIS, applies migrations, verifies fixtures, and serves readiness",
    { timeout: 60000 },
    async () => {
      const isolated = await startIsolatedPostgis();
      const tmpBackupDir = await fs.mkdtemp(path.join(os.tmpdir(), "postgis-test-backup-"));

      try {
        const migrationResult = await runMigrations(isolated.connectionString, tmpBackupDir, {
          create: isolated.createBackup,
          verify: isolated.verifyBackup,
        });
        expect(migrationResult.applied).toEqual(["001_runtime_foundation", "002_canonical_catalog"]);

        const db = createDatabase(isolated.connectionString);
        try {
          const extResult = await sql<{ extname: string }>`
            SELECT extname FROM pg_extension WHERE extname IN ('postgis', 'pg_trgm', 'unaccent')
          `.execute(db);
          const extensions = extResult.rows.map((r) => r.extname);
          expect(extensions).toContain("postgis");
          expect(extensions).toContain("pg_trgm");
          expect(extensions).toContain("unaccent");

          const sources = await db.selectFrom("source_registry").selectAll().execute();
          expect(sources.length).toBe(2);
          for (const expected of deterministicSourcesFixture) {
            const found = sources.find((s) => s.source_key === expected.source_key);
            expect(found).toBeDefined();
            expect(found?.display_name).toBe(expected.display_name);
            expect(found?.permission_status).toBe(expected.permission_status);
          }

          const listingId = await assertCanonicalCatalog(db);
          await sql`update kysely_migration set timestamp = '2026-01-01T00:00:00.000Z'`.execute(db);
          const repeated = await runMigrations(isolated.connectionString, tmpBackupDir, {
            create: isolated.createBackup, verify: isolated.verifyBackup,
          });
          expect(repeated).toEqual({ applied: [], backup: null });

          const archive = await isolated.createBackup(isolated.connectionString, tmpBackupDir);
          await isolated.verifyBackup(archive);
          const restored = createDatabase(await isolated.restoreBackup(archive));
          try {
            expect((await restored.selectFrom("job_listing").select(["id", "lifecycle", "original_values"])
              .where("id", "=", listingId).executeTakeFirstOrThrow()))
              .toEqual({ id: listingId, lifecycle: "withdrawn", original_values: null });
            expect((await restored.selectFrom("local_override").select("reason")
              .where("job_listing_id", "=", listingId).executeTakeFirstOrThrow()).reason)
              .toBe("Fixture restore decision");
            expect((await restored.selectFrom("source_sync_state").select(["checkpoint", "revision"])
              .where("source_key", "=", "france-travail").executeTakeFirstOrThrow()))
              .toEqual({ checkpoint: null, revision: 0 });
          } finally { await restored.destroy(); }
          await isolated.restart();
          expect((await db.selectFrom("job_listing").select("id").where("id", "=", listingId)
            .executeTakeFirstOrThrow()).id).toBe(listingId);

          const config = {
            APP_HOST: "127.0.0.1",
            APP_PORT: 3082,
            DATABASE_URL: isolated.connectionString,
            BACKUP_DIR: tmpBackupDir,
            FRANCE_TRAVAIL_CLIENT_ID: "ft-client-id",
            FRANCE_TRAVAIL_CLIENT_SECRET: "ft-secret",
            LA_BONNE_ALTERNANCE_API_KEY: "lba-key",
            FRANCE_TRAVAIL_ACCEPTED_TERMS_VERSION: "fixture-terms-v1",
            LA_BONNE_ALTERNANCE_ACCEPTED_TERMS_VERSION: "fixture-terms-v1",
          };

          const deps = buildLiveReadinessDependencies({
            config,
            db,
            verifyBackup: isolated.verifyBackup,
          });
          const blockedReadiness = await checkReadiness(deps);
          expect(blockedReadiness.overall).toBe("degraded");
          expect(blockedReadiness.checks.find((check) => check.name === "source-permissions")?.status)
            .toBe("degraded");
          // Test-only reviewed version; seeded placeholder must never authorize ingestion.
          await db.updateTable("source_registry").set({ terms_version: "fixture-terms-v1" }).execute();
          const readinessResult = await checkReadiness(deps);
          expect(readinessResult.overall).toBe("ready");
          expect(readinessResult.checks.every((c) => c.status === "ready")).toBe(true);

          const app = await createServer(
            { allowedOrigins: ["http://127.0.0.1:3082"] },
            () => checkReadiness(deps)
          );

          const response = await app.inject({
            method: "GET",
            url: "/api/readiness",
            headers: { host: "127.0.0.1:3082" },
          });

          expect(response.statusCode).toBe(200);
          expect(response.json().overall).toBe("ready");
          await app.close();
        } finally {
          await db.destroy();
        }
      } finally {
        await isolated.stop();
        await fs.rm(tmpBackupDir, { recursive: true, force: true });
      }
    }
  );
});
