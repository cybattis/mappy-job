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
import { synchronizeFranceTravail } from "../modules/source-ingestion/synchronize-france-travail.js";
import { createDatabase } from "../server/database.js";
import { createServer } from "../server/http/create-server.js";
import { runMigrations } from "../server/commands/migrate.js";
import { startIsolatedPostgis } from "./postgis-harness.js";
import { createFranceTravailReplay } from "./france-travail-replay.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("synchronizes nationwide FT beyond offset cap, browses real HTTP, replays and rolls back failures", { timeout: 180_000 }, async () => {
  const isolated = await startIsolatedPostgis();
  const directory = await mkdtemp(join(tmpdir(), "france-travail-journey-"));
  const database = createDatabase(isolated.connectionString);
  const app = await createServer({ allowedOrigins: [] }, async () => ({ overall: "ready", checkedAt: new Date().toISOString(), checks: [] }), createCatalog(database));
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  let rootUnmounted = false;
  const nativeFetch = globalThis.fetch;
  const replay = createFranceTravailReplay();
  const destinations: string[] = [];
  let retryDestination = false;
  const synchronize = (runId: string) => synchronizeFranceTravail({ database, runId, env: replay.env, fetch: replay.fetch,
    destinationDependencies: {
      resolve: async hostname => { expect(hostname).toBe("candidat.francetravail.fr"); return ["93.184.216.34"]; },
      head: async request => {
        expect(request.hostname).toBe("candidat.francetravail.fr");
        expect(request.address).toBe("93.184.216.34");
        expect(request.redirect).toBe("manual");
        expect(request.url.href).toMatch(/^https:\/\/candidat\.francetravail\.fr\/offres\/recherche\/detail\/J\d{5}$/);
        destinations.push(request.url.href);
        return { status: retryDestination ? 503 : 200 };
      },
    } });
  const snapshot = async () => ({
    listings: await database.selectFrom("job_listing").selectAll().orderBy("id").execute(),
    opportunities: await database.selectFrom("employment_opportunity").selectAll().orderBy("id").execute(),
    memberships: await database.selectFrom("opportunity_membership").selectAll().orderBy("job_listing_id").execute(),
    destinations: await database.selectFrom("application_destination").selectAll().orderBy("id").execute(),
    locations: await database.selectFrom("location_claim").selectAll().orderBy("id").execute(),
    history: await database.selectFrom("change_log").selectAll().orderBy("id").execute(),
    state: await database.selectFrom("source_sync_state").selectAll().orderBy("source_key").execute(),
  });
  const receipts = () => database.selectFrom("ingestion_run").selectAll().orderBy("id").execute();
  try {
    await runMigrations(isolated.connectionString, directory, { create: isolated.createBackup, verify: isolated.verifyBackup });
    expect(await database.selectFrom("job_listing").selectAll().execute()).toEqual([]);
    const first = await synchronize("ft-journey-first");
    expect(first).toMatchObject({ complete: true, status: "completed", counts: { fetched: 3201, accepted: 3201, updated: 3201 } });
    expect(first.checkpoint).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(destinations).toHaveLength(3201);
    const initial = await snapshot();
    expect(initial.listings).toHaveLength(3201);
    expect(initial.listings.every(row => row.lifecycle === "available")).toBe(true);
    expect(initial.destinations.every(row => row.check_status === "valid")).toBe(true);
    const reunion = await database.selectFrom('geography_commune').select(['latitude', 'longitude'])
      .where('code', '=', '97411').executeTakeFirstOrThrow();
    expect(initial.locations.some(row => row.latitude === reunion.latitude && row.longitude === reunion.longitude
      && row.precision === 'commune')).toBe(true);
    const beforeReceipts = await receipts();
    expect(beforeReceipts[0]?.manifest).toMatchObject({ code: "complete",
      approval: { status: "approved", fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/) },
      collection: { scope: "complete", complete: true, observedCount: 3201,
        coverage: { method: "matching-traversals", passes: 2, records: 3201,
          digest: expect.stringMatching(/^[0-9a-f]{64}$/) } } });
    const beforeCalls = replay.calls.length;
    const beforeHeads = destinations.length;
    expect(await synchronize("ft-journey-first")).toMatchObject({ replayed: true });
    expect(replay.calls).toHaveLength(beforeCalls);
    expect(destinations).toHaveLength(beforeHeads);
    expect(await snapshot()).toEqual(initial);
    expect(await receipts()).toEqual(beforeReceipts);

    const address = await app.listen({ host: "127.0.0.1", port: 0 });
    const page = await nativeFetch(`${address}/api/opportunities?limit=50`).then(response => response.json());
    expect(page.items).toHaveLength(50);
    expect(page.nextCursor).toBeTruthy();
    vi.stubGlobal("fetch", (input: string | URL | Request, options?: RequestInit) => nativeFetch(new URL(String(input), address), options));
    await act(async () => root.render(<CatalogPanel />));
    const wait = async (assertion: () => void) => vi.waitFor(async () => {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); }); assertion();
    }, { timeout: 5000 });
    await wait(() => expect(container.querySelector(".job-list button")).not.toBeNull());
    await act(async () => container.querySelector<HTMLButtonElement>(".job-list button")!.click());
    await wait(() => expect(container.querySelector("article")).not.toBeNull());
    const detail = container.querySelector("article")!;
    for (const value of ["Authored replay description", "Employer description", "Mensuel de 3000 Euros", "Débutant accepté",
      "35H/semaine", "M1805", "CDI", "prepare-v2", "France Travail listing-database license", "Update date", "Attribution", "Location Precision"]) {
      expect(detail.textContent).toContain(value);
    }
    expect(detail.querySelector('img[alt="France Travail logo"]')).not.toBeNull();
    expect(detail.querySelectorAll("time")).toHaveLength(4);
    expect(detail.textContent).not.toContain("Omitted contact");
    const apply = detail.querySelector<HTMLAnchorElement>(".catalog-apply")!;
    expect(apply.textContent).toContain("Apply on candidat.francetravail.fr");
    expect(new URL(apply.href).pathname).toMatch(/^\/api\/listings\/[a-f0-9-]+\/apply$/);
    const outbound=await app.inject({url:new URL(apply.href).pathname,headers:{host:"127.0.0.1"}});
    expect(outbound.statusCode).toBe(303);
    expect(outbound.headers.location).toMatch(/^https:\/\/candidat\.francetravail\.fr\/offres\/recherche\/detail\/J\d{5}$/);
    expect(apply.rel).toBe("noopener noreferrer");
    expect(apply.target).toBe("_blank");

    // UI assertions are complete; stop its freshness timer before the long backend-only checks.
    await act(async () => root.unmount());
    rootUnmounted = true;

    const second = await synchronize("ft-journey-unchanged");
    expect(second).toMatchObject({ complete: true, counts: { updated: 0, withdrawn: 0 } });
    const stable = await snapshot();
    expect(stable.listings.map(row => [row.id, row.content_hash])).toEqual(initial.listings.map(row => [row.id, row.content_hash]));
    expect(stable.opportunities).toEqual(initial.opportunities);
    expect(stable.memberships).toEqual(initial.memberships);
    expect(stable.history).toEqual(initial.history);

    replay.fail("collection");
    await expect(synchronize("ft-journey-collection-failure")).rejects.toThrow("Source ingestion failed");
    expect(await snapshot()).toEqual(stable);
    replay.fail("detail"); replay.exclude(replay.records[0].id);
    await expect(synchronize("ft-journey-detail-failure")).rejects.toThrow("Source ingestion failed");
    expect(await snapshot()).toEqual(stable);
    replay.fail(null); replay.exclude(null); retryDestination = true;
    await database.updateTable("application_destination").set({last_checked_at:new Date(Date.now()-86_400_001)}).execute();
    expect(await synchronize("ft-journey-destination-failure")).toMatchObject({complete:true,status:"completed",counts:{accepted:3201,withdrawn:0}});
    const pendingDestinations = await snapshot();
    expect(pendingDestinations.listings.every(row=>row.lifecycle==='suppressed'&&row.suppression_reason==='destination-unchecked')).toBe(true);
    expect(pendingDestinations.destinations.every(row=>row.check_status==='pending')).toBe(true);
    retryDestination = false;
    await sql`create function fail_ft_journey_history() returns trigger language plpgsql as $$
      begin raise exception 'intentional journey transaction failure'; end $$;
      create trigger fail_ft_journey_history before insert on change_log for each row execute function fail_ft_journey_history();`.execute(database);
    replay.records[0].intitule = "Must roll back";
    await expect(synchronize("ft-journey-sql-failure")).rejects.toThrow("Source ingestion failed");
    expect(await snapshot()).toEqual(pendingDestinations);
    const failed = (await receipts()).filter(row => row.status === "failed");
    expect(failed).toHaveLength(3);
    for (const row of failed) {
      const collectionFailure = ["ft-journey-collection-failure", "ft-journey-detail-failure"].includes(row.run_key);
      expect(row.manifest).toEqual({ code: "ingestion-failed",
        ...(collectionFailure ? { failure: { reason: "coverage-incomplete", coverage: {
          check: row.run_key === "ft-journey-collection-failure" ? "page-format" : "previous-detail-invalid",
        } } } : {}) });
      expect(JSON.stringify(row)).not.toContain("replay-secret");
      expect(JSON.stringify(row)).not.toContain("intentional journey transaction failure");
    }
    await sql`drop trigger fail_ft_journey_history on change_log; drop function fail_ft_journey_history()`.execute(database);
  } finally {
    if (!rootUnmounted) await act(async () => root.unmount());
    container.remove(); vi.unstubAllGlobals();
    await app.close(); await database.destroy(); await isolated.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
