import { describe, expect, it } from "vitest";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as os from "node:os";
import { sql } from "kysely";

import { startIsolatedPostgis } from "./postgis-harness.js";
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
        expect(migrationResult.applied).toContain("001_runtime_foundation");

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

          const config = {
            APP_HOST: "127.0.0.1",
            APP_PORT: 3082,
            DATABASE_URL: isolated.connectionString,
            BACKUP_DIR: tmpBackupDir,
            FRANCE_TRAVAIL_CLIENT_ID: "ft-client-id",
            FRANCE_TRAVAIL_CLIENT_SECRET: "ft-secret",
            LA_BONNE_ALTERNANCE_API_KEY: "lba-key",
          };

          const deps = buildLiveReadinessDependencies({
            config,
            db,
            verifyBackup: isolated.verifyBackup,
          });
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
