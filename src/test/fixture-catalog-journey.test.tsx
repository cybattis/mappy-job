// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "kysely";
import { expect, it, vi } from "vitest";
import { CatalogPanel } from "../client/CatalogPanel.js";
import { createCatalog } from "../modules/catalog/read-catalog.js";
import { FixtureAdapter, type FixtureBatch } from "../modules/source-ingestion/fixture-adapter.js";
import { ingestFixture } from "../modules/source-ingestion/ingest-fixture.js";
import { checkDestination } from "../modules/source-ingestion/check-destination.js";
import { createDatabase } from "../server/database.js";
import { createServer } from "../server/http/create-server.js";
import { runMigrations } from "../server/commands/migrate.js";
import { startIsolatedPostgis } from "./postgis-harness.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("walks synthetic Source ingestion, checked catalog, provenance, replay and atomic failure through real HTTP", { timeout: 60_000 }, async () => {
  const isolated = await startIsolatedPostgis();
  const directory = await mkdtemp(join(tmpdir(), "fixture-catalog-journey-"));
  const db = createDatabase(isolated.connectionString);
  const catalog = createCatalog(db, {}, { includeFixture: true });
  const app = await createServer({ allowedOrigins: [] }, async () => ({ overall: "ready", checkedAt: new Date().toISOString(), checks: [] }), catalog);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const nativeFetch = globalThis.fetch;
  const policy = {
    permittedApplicationHostnames: ["jobs.example.org"], permittedOriginalHostnames: ["jobs.example.org"],
    applicationUrlRules: [{ hostname: "jobs.example.org", path: /^\/apply\/[a-z0-9-]+$/ }],
    originalUrlRules: [{ hostname: "jobs.example.org", path: /^\/listing\/[a-z0-9-]+$/ }],
  };
  const batch: FixtureBatch = { previousCheckpoint: null, observations: [{ kind: "listing", sourceListingId: "journey-one", values: {
    title: "Synthetic journey engineer", description: "Authored synthetic description", employerName: "Synthetic employer",
    publishedAt: "2026-01-01T12:00:00Z", updatedAt: null, expiresAt: null,
    originalUrl: "https://jobs.example.org/listing/journey-one", applicationUrls: ["https://jobs.example.org/apply/journey-one"],
    contractCode: "CDI", occupationCodes: ["M1805"], workLocationMode: "on-site",
    location: { label: "Paris", communeCode: "75056", postalCode: "75001", latitude: 48.8566, longitude: 2.3522, precision: "commune" },
    upstreamPublisher: { name: "Synthetic publisher", listingId: "publisher-one" },
  } }], manifest: { scope: "complete", complete: true, expectedPartitions: ["fixture"], completedPartitions: ["fixture"],
    sourceUpdatedAt: null, proposedCheckpoint: "journey-v1" } };
  const ingest = (selected: FixtureBatch, runId: string, baseRevision: number) => ingestFixture({ database: db,
    adapter: new FixtureAdapter([selected]), policy, baseRevision,
    request: { runId, mode: "manual", checkpoint: selected.previousCheckpoint } });
  const snapshot = async () => ({
    listings: await db.selectFrom("job_listing").selectAll().orderBy("id").execute(),
    runs: await db.selectFrom("ingestion_run").selectAll().orderBy("id").execute(),
    opportunities: await db.selectFrom("employment_opportunity").selectAll().orderBy("id").execute(),
    memberships: await db.selectFrom("opportunity_membership").selectAll().orderBy("job_listing_id").execute(),
    destinations: await db.selectFrom("application_destination").selectAll().orderBy("id").execute(),
    locations: await db.selectFrom("location_claim").selectAll().orderBy("id").execute(),
    history: await db.selectFrom("change_log").selectAll().orderBy("id").execute(),
    state: await db.selectFrom("source_sync_state").selectAll().orderBy("source_key").execute(),
  });
  try {
    await runMigrations(isolated.connectionString, directory, { create: isolated.createBackup, verify: isolated.verifyBackup });
    await db.insertInto("source_registry").values({ source_key: "fixture", display_name: "Offline synthetic Source",
      permission_status: "offline-fixture", terms_version: "fixture-only-v1", allowed_operations: "offline fixture collection",
      permitted_domains: "jobs.example.org", cadence: "explicit offline runs only", retention_policy: "synthetic fields only",
      attribution: "Authored synthetic fixture" }).execute();
    expect((await ingest(batch, "journey-first", 0)).checkpoint).toBe("journey-v1");
    expect((await catalog.list()).items).toEqual([]);

    // Test-only network simulation. No DNS or upstream HTTP occurs, and no owner database is touched.
    const destination = await db.selectFrom("application_destination").selectAll().executeTakeFirstOrThrow();
    const checked = await checkDestination(destination.url, policy.applicationUrlRules[0], {
      resolve: async (hostname) => { expect(hostname).toBe("jobs.example.org"); return ["93.184.216.34"]; },
      head: async (request) => { expect(request.url.href).toBe(destination.url); expect(request.redirect).toBe("manual");
        expect(request.address).toBe("93.184.216.34"); return { status: 200 }; },
    });
    expect(checked).toEqual({ status: "valid", code: "ok" });
    if (checked.status !== "valid") throw new Error("Expected valid simulated destination");
    const checkStatus = checked.status;
    await db.transaction().execute(async (tx) => {
      await tx.updateTable("application_destination").set({ check_status: checkStatus, last_checked_at: new Date() })
        .where("id", "=", destination.id).execute();
      await tx.updateTable("job_listing").set({ lifecycle: "available", suppression_reason: null })
        .where("id", "=", destination.job_listing_id).execute();
    });
    expect((await createCatalog(db).list()).items).toEqual([]);
    const address = await app.listen({ host: "127.0.0.1", port: 0 });
    vi.stubGlobal("fetch", (input: string | URL | Request, options?: RequestInit) => nativeFetch(new URL(String(input), address), options));
    await act(async () => root.render(<CatalogPanel />));
    const wait = async (assertion: () => void) => vi.waitFor(async () => {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); }); assertion();
    }, { timeout: 5_000 });
    await wait(() => expect(container.querySelector(".job-list button")?.textContent).toContain("Synthetic journey engineer"));
    await act(async () => container.querySelector<HTMLButtonElement>(".job-list button")!.click());
    await wait(() => expect(container.querySelector("article")?.textContent).toContain("publisher-one"));
    const detail = container.querySelector("article")!;
    for (const value of ["Authored synthetic description", "Synthetic employer", "available", "Synthetic publisher", "commune",
      "prepare-v2", "CDI", "M1805", "75056", "75001", "Authored synthetic fixture", "fixture-only-v1", "Synthetic fixture; no upstream license", "Simulated destination check"]) {
      expect(detail.textContent).toContain(value);
    }
    expect(detail.querySelectorAll("time")).toHaveLength(3);
    expect(detail.querySelector<HTMLAnchorElement>(".catalog-apply")?.href).toBe(destination.url);
    expect(detail.querySelector(".catalog-apply")?.textContent).toContain("Open synthetic fixture destination");
    const beforeReplay = await snapshot();
    expect((await ingest(batch, "journey-first", 0)).replayed).toBe(true);
    expect(await snapshot()).toEqual(beforeReplay);

    await sql`create function fail_fixture_history() returns trigger language plpgsql as $$
      begin raise exception 'intentional fixture transaction failure'; end $$;
      create trigger fail_fixture_history before insert on change_log for each row execute function fail_fixture_history();`.execute(db);
    const changed = structuredClone(batch);
    changed.previousCheckpoint = "journey-v1";
    changed.manifest.proposedCheckpoint = "journey-v2";
    if (changed.observations[0].kind === "listing") changed.observations[0].values.title = "Must roll back";
    await expect(ingest(changed, "journey-failure", 1)).rejects.toThrow("Fixture ingestion failed");
    expect(await snapshot()).toEqual(beforeReplay);
    await sql`drop trigger fail_fixture_history on change_log; drop function fail_fixture_history()`.execute(db);

    const partial: FixtureBatch = { previousCheckpoint: "journey-v1", observations: [],
      manifest: { ...batch.manifest, complete: false, completedPartitions: [], proposedCheckpoint: "must-not-commit" } };
    const incomplete = await ingest(partial, "journey-incomplete", 1);
    expect(incomplete).toMatchObject({ checkpoint: "journey-v1", complete: false, counts: { withdrawn: 0 } });
    expect((await catalog.list()).items).toHaveLength(1);
    const invalid: FixtureBatch = { ...partial, observations: [{ kind: "rejected", sourceListingId: null, code: "invalid-record" }],
      manifest: { ...batch.manifest, proposedCheckpoint: "invalid-identity" } };
    expect(await ingest(invalid, "journey-invalid", 1)).toMatchObject({ checkpoint: "journey-v1", complete: false, counts: { withdrawn: 0 } });
    expect((await catalog.list()).items).toHaveLength(1);
    const withdrawn = await ingest({ ...partial, manifest: { ...batch.manifest, proposedCheckpoint: "journey-v2" } }, "journey-withdrawal", 1);
    expect(withdrawn.counts.withdrawn).toBe(1);
    await act(async () => container.querySelector<HTMLButtonElement>(".job-list button")!.click());
    await wait(() => expect(container.querySelector('[role="alert"]')?.textContent).toContain("404"));
    expect(container.querySelector(".catalog-apply")).toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    await app.close();
    await db.destroy();
    await isolated.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
