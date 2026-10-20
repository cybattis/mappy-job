// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { request as httpRequest } from "node:http";
import { join, resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { App } from "../client/App.js";
import { createCatalog } from "../modules/catalog/read-catalog.js";
import { createSearch } from "../modules/search/search.js";
import { listSearchAnchors } from "../modules/geography/resolve-location.js";
import { geocodingStatus } from "../modules/geography/geocode.js";
import { listPossibleDuplicates, reviewPossibleDuplicate } from "../modules/grouping/grouping.js";
import { createFranceTravailOperations } from "../modules/local-operations/france-travail-operations.js";
import { yesterdayFranceTravailWindow } from "../modules/local-operations/france-travail-day.js";
import { buildLiveReadinessDependencies } from "../modules/local-operations/create-readiness-provider.js";
import { checkReadiness } from "../modules/local-operations/readiness.js";
import { createDatabase } from "../server/database.js";
import { createServer } from "../server/http/create-server.js";
import { loadConfig } from "../server/config.js";
import { runMigrations } from "../server/commands/migrate.js";
import { startIsolatedPostgis } from "./postgis-harness.js";
import { createFranceTravailReplay } from "./france-travail-replay.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("proves first-slice owner synchronization, safe inspection, lifecycle recovery and durable restart", { timeout: 180_000 }, async () => {
  const isolated = await startIsolatedPostgis();
  const directory = await mkdtemp(join(tmpdir(), "first-slice-owner-"));
  const replay = createFranceTravailReplay(4);
  replay.records.forEach((record,index)=>{record.dateCreation=new Date(Date.parse(yesterdayFranceTravailWindow(new Date()).from)+3_600_000+index*1000).toISOString();});
  const nativeFetch = globalThis.fetch;
  const originalUrl = window.location.href;
  let database = createDatabase(isolated.connectionString);
  let sourceException = false;
  const providerFetch: typeof fetch = async (...args) => {
    if (sourceException) throw new Error("PRIVATE_PROVIDER_BODY replay-secret");
    return replay.fetch(...args);
  };
  const manager = () => createFranceTravailOperations({ database, env: replay.env, fetch: providerFetch,
    sleep: async () => {}, random: () => 0,
    destinationDependencies: {
      resolve: async hostname => { expect(hostname).toBe("candidat.francetravail.fr"); return ["93.184.216.34"]; },
      head: async request => {
        expect(request.hostname).toBe("candidat.francetravail.fr");
        expect(request.address).toBe("93.184.216.34"); expect(request.redirect).toBe("manual");
        return { status: 200 };
      },
    } });
  let operations = manager();
  const allowedOrigins: string[] = [];
  const server = () => createServer({ allowedOrigins, staticRoot: resolve("dist/client") },
    () => checkReadiness(buildLiveReadinessDependencies({ db: database,
      config: loadConfig({ ...replay.env, DATABASE_URL: isolated.connectionString, BACKUP_DIR: directory }),
      verifyBackup: isolated.verifyBackup })), createCatalog(database), undefined, operations, {
        search: createSearch(database), anchors: query => listSearchAnchors(database, query),
        geocodingStatus: () => geocodingStatus(database),
        possibleDuplicates: input => listPossibleDuplicates(database, input),
        reviewDuplicate: input => reviewPossibleDuplicate(database, input),
      });
  let app = await server();
  let address = "";
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container);
  const snapshot = async () => ({
    listings: await database.selectFrom("job_listing").selectAll().orderBy("id").execute(),
    opportunities: await database.selectFrom("employment_opportunity").selectAll().orderBy("id").execute(),
    memberships: await database.selectFrom("opportunity_membership").selectAll().orderBy("job_listing_id").execute(),
    destinations: await database.selectFrom("application_destination").selectAll().orderBy("id").execute(),
    locations: await database.selectFrom("location_claim").selectAll().orderBy("id").execute(),
    history: await database.selectFrom("change_log").selectAll().orderBy("id").execute(),
    state: await database.selectFrom("source_sync_state").selectAll().orderBy("source_key").execute(),
  });
  const json = async (path: string) => nativeFetch(`${address}${path}`).then(response => response.json());
  const run = async (runId: string, scope: "complete" | "incremental") => {
    const response = await nativeFetch(`${address}/api/sources/france-travail/run-now`, { method: "POST",
      headers: { Origin: address, "Content-Type": "application/json" }, body: JSON.stringify({ runId, scope }) });
    expect(response.status).toBe(200); return response.json();
  };
  const wait = async (assertion: () => void) => vi.waitFor(async () => {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); }); assertion();
  }, { timeout: 5000 });
  const remount = async () => {
    await act(async () => root.render(null));
    window.history.replaceState(null, "", "#france-travail");
    await act(async () => root.render(<App />));
    await wait(() => expect(container.querySelector(".source-status dl")).not.toBeNull());
    await act(async () => [...container.querySelectorAll<HTMLButtonElement>(".source-nav button")].find(button => button.textContent === "Job catalog")!.click());
    await act(async () => {
      const input = container.querySelector<HTMLInputElement>('.search-bar input')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'engineer');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => container.querySelector('form.search-bar')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  };
  try {
    await runMigrations(isolated.connectionString, directory, { create: isolated.createBackup, verify: isolated.verifyBackup });
    const bootstrap = (await readdir(directory)).filter(file => file.endsWith(".dump"));
    expect(bootstrap).toHaveLength(1); await isolated.verifyBackup(join(directory, bootstrap[0]));
    expect(await database.selectFrom("job_listing").selectAll().execute()).toEqual([]);
    address = await app.listen({ host: "127.0.0.1", port: 0 }); allowedOrigins.push(address);
    expect((await json("/api/readiness")).checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "database", status: "ready" }), expect.objectContaining({ name: "schema", status: "ready" }),
      expect.objectContaining({ name: "backup", status: "ready" }),
    ]));
    const staticResponse = await nativeFetch(address);
    expect(staticResponse.status).toBe(200); expect(await staticResponse.text()).toContain('<div id="root"></div>');
    const nonLocalHost = await new Promise<number>((resolve, reject) => {
      const request = httpRequest(`${address}/api/sources/france-travail/status`, { headers: { Host: "evil.example" } }, response => {
        response.resume(); resolve(response.statusCode!);
      }); request.on("error", reject); request.end();
    });
    expect(nonLocalHost).toBe(403);
    expect((await nativeFetch(`${address}/api/sources/france-travail/run-now`, { method: "POST",
      headers: { Origin: "https://evil.example", "Content-Type": "application/json" }, body: "{}" })).status).toBe(403);
    const first = await run("owner-full-first", "complete");
    expect(first).toMatchObject({ scope: "incremental", complete: true, committed: true, status: "completed", checkpoint:null, counts: { fetched: 4, accepted: 4, updated: 4 } });
    expect(first.coverage).toBeNull();
    expect(first.creationWindow).toEqual(yesterdayFranceTravailWindow(new Date()));
    const initial = await snapshot();
    expect(initial.listings.map(row => row.source_listing_id).sort()).toEqual(["J00000", "J00001", "J00002", "J00003"]);
    for (const listing of initial.listings) {
      const input = replay.records.find(row => row.id === listing.source_listing_id)!;
      expect(listing).toMatchObject({ source_key: "france-travail", lifecycle: "available", suppression_reason: null,
        content_hash: expect.stringMatching(/^[a-f0-9]{64}$/), transformation_version: "prepare-v2",
        original_values: expect.objectContaining({ title: input.intitule, description: input.description, employerName: input.entreprise.nom,
          publishedAt: input.dateCreation, updatedAt: input.dateActualisation,
          originalUrl: input.contact.courriel, applicationUrls: [input.contact.courriel], contractCode: "CDI", occupationCodes: ["M1805"],
          location: expect.objectContaining({ label: input.lieuTravail.libelle, communeCode: input.lieuTravail.commune,
            postalCode: input.lieuTravail.codePostal, latitude: input.lieuTravail.latitude, longitude: input.lieuTravail.longitude, precision: "commune" }) }),
        normalized_values: { publishedAt: input.dateCreation, updatedAt: "2026-02-01T12:00:00.000Z", expiresAt: null, workLocationMode: "unspecified" },
        normalization_metadata: expect.objectContaining({ title: { version: "prepare-v2", status: "known" },
          "location.precision": { version: "prepare-v2", status: "known" } }),
      });
      expect(JSON.stringify(listing)).not.toContain("Omitted contact");
      expect(initial.destinations.find(row => row.job_listing_id === listing.id)).toMatchObject({ url: input.contact.courriel,
        domain: "candidat.francetravail.fr", check_status: "valid", last_checked_at: expect.any(Date) });
      const commune = await database.selectFrom('geography_commune').select(['latitude', 'longitude'])
        .where('code', '=', input.lieuTravail.commune).executeTakeFirstOrThrow();
      expect(initial.locations.find(row => row.job_listing_id === listing.id)).toMatchObject({ precision: "commune",
        latitude: commune.latitude, longitude: commune.longitude,
        original_evidence: expect.objectContaining({ latitude: input.lieuTravail.latitude, longitude: input.lieuTravail.longitude }) });
    }
    const calls = replay.calls.length;
    const receipts = await database.selectFrom("ingestion_run").selectAll().orderBy("id").execute();
    expect(await run("owner-full-first", "complete")).toEqual(first);
    expect(replay.calls).toHaveLength(calls); expect(await snapshot()).toEqual(initial);
    expect(await database.selectFrom("ingestion_run").selectAll().orderBy("id").execute()).toEqual(receipts);
    vi.stubGlobal("fetch", (input: string | URL | Request, options?: RequestInit) => {
      const headers = new Headers(options?.headers);
      if (options?.method === 'POST') headers.set('Origin', address);
      return nativeFetch(new URL(String(input), address), { ...options, headers });
    });
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await remount();
    await wait(() => expect(container.textContent).toContain("Review Sources and apply"));
    await act(async () => container.querySelector<HTMLButtonElement>(".review-source")!.click());
    await wait(() => expect(document.querySelector(".catalog-apply")).not.toBeNull());
    const detail = document.querySelector('[role="dialog"] article')!;
    for (const wording of ["France Travail", "France Travail listing-database license", "Attribution", "Location Precision", "commune", "prepare-v2", "Contact details"]) expect(detail.textContent).toContain(wording);
    expect(detail.textContent).not.toMatch(/verified live|guaranteed|Omitted contact/i);
    const apply = detail.querySelector<HTMLAnchorElement>(".catalog-apply")!;
    expect(apply.textContent).toContain("Apply on candidat.francetravail.fr");
    expect(new URL(apply.href).pathname).toMatch(/^\/api\/listings\/[a-f0-9-]+\/apply$/);
    const outbound=await nativeFetch(`${address}${new URL(apply.href).pathname}`,{redirect:"manual"});
    expect(outbound.status).toBe(303);
    expect(outbound.headers.get("location")).toMatch(/^https:\/\/candidat\.francetravail\.fr\/offres\/recherche\/detail\/J0000[0-3]$/);
    expect(apply.target).toBe("_blank"); expect(apply.rel).toBe("noopener noreferrer");
    expect(detail.querySelectorAll("time")).toHaveLength(4);
    expect(container.textContent).not.toContain("Last complete reconciliation");
    expect(container.textContent).not.toContain("Run now");

    replay.records[0].intitule = "Updated replay engineer";
    replay.records[0].dateActualisation = new Date().toISOString();
    const incremental = await run("owner-incremental", "incremental");
    expect(incremental).toMatchObject({ scope: "incremental", committed: true, complete:true, counts: { fetched: 4, accepted: 4, updated: 1, withdrawn: 0 } });
    const updated = await snapshot();
    expect(updated.state[0].checkpoint).toBe(initial.state[0].checkpoint);
    expect(updated.state[0].last_complete_at).toEqual(initial.state[0].last_complete_at);
    expect(updated.listings.find(row => row.source_listing_id === "J00000")!.original_values).toMatchObject({ title: "Updated replay engineer" });
    for (const row of initial.listings.filter(row => row.source_listing_id !== "J00000")) expect(updated.listings.find(next => next.id === row.id))
      .toMatchObject({id:row.id,original_values:row.original_values,content_hash:row.content_hash});
    expect(updated.memberships).toEqual(initial.memberships);
    replay.fail("collection");
    expect(await run("owner-incomplete", "complete")).toMatchObject({ committed: false, complete: false, status: "failed", attempts: 3, retries: 2 });
    expect(await snapshot()).toEqual(updated); replay.fail(null);
    const originalId = replay.records[0].id; replay.records[0].id = "";
    expect(await run("owner-malformed", "complete")).toMatchObject({ committed: true, complete: false, status: "incomplete",
      counts: { fetched: 4, accepted: 3, quarantined: 1, updated: 0, withdrawn: 0 } });
    const partial = await snapshot();
    expect(partial.listings.find(row => row.source_listing_id === originalId)).toEqual(updated.listings.find(row => row.source_listing_id === originalId));
    expect(partial.state[0]).toEqual({ ...updated.state[0], revision: updated.state[0].revision + 1 });
    expect(partial.history).toEqual(updated.history);
    expect(partial.memberships).toEqual(updated.memberships);
    replay.records[0].id = originalId;
    sourceException = true;
    expect(await run("owner-source-exception", "complete")).toMatchObject({ committed: false, status: "failed" });
    expect(await snapshot()).toEqual(partial);
    const failedStatus = await json("/api/sources/france-travail/status");
    expect(failedStatus).toMatchObject({ health: "degraded", lastError: "FRANCE_TRAVAIL_NETWORK_FAILED" });
    expect(JSON.stringify(failedStatus)).not.toContain("PRIVATE_PROVIDER_BODY"); sourceException = false;
    await remount(); expect(container.querySelector(".catalog-status-pill")).not.toBeNull();
    expect(container.textContent).not.toContain("nationwide coverage is incomplete");

    const removed = replay.records.splice(3, 1)[0];
    const limited = await run("owner-window-omission", "complete");
    expect(limited).toMatchObject({ complete: true, committed: true, counts: { withdrawn: 0 } });
    const omitted = await database.selectFrom("job_listing").selectAll().where("source_listing_id", "=", removed.id).executeTakeFirstOrThrow();
    expect(omitted).toEqual(partial.listings.find(row=>row.source_listing_id===removed.id));
    await database.updateTable("job_listing").set({ lifecycle: "suppressed", suppression_reason: "owner-hide" }).where("source_listing_id", "=", "J00001").execute();
    await remount();
    await wait(() => expect(container.querySelector(".review-source")).not.toBeNull());
    await act(async () => container.querySelector<HTMLButtonElement>(".review-source")!.click());
    await wait(() => expect(document.querySelector(".catalog-apply")).not.toBeNull());
    await database.updateTable("job_listing").set({ last_observed_at: new Date(Date.now() - 86_400_001) }).where("source_key", "=", "france-travail").execute();
    const stale = await json("/api/sources/france-travail/status");
    expect(stale).toMatchObject({ health: "stale", counts: { available: 0, stale: 3, suppressed: 1, withdrawn: 0 } });
    expect((await json("/api/opportunities")).items).toEqual([]);
    expect(document.querySelector(".catalog-apply")).not.toBeNull();
    // The mounted status poll must invalidate the selected detail without a page reload.
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    await wait(() => expect(document.querySelector(".catalog-apply")).toBeNull());
    expect(container.querySelector(".catalog-status-pill")).not.toBeNull();
    expect(container.textContent).not.toContain("Stale listings are excluded");
    replay.records[0].dateActualisation = new Date().toISOString();
    const staleUpdate = await run("owner-stale-incremental", "incremental");
    expect(staleUpdate.committed).toBe(true);
    expect((await json("/api/opportunities")).items).toHaveLength(2);
    expect(await json("/api/sources/france-travail/status")).toMatchObject({ health: "degraded",
      counts: { available: 2, stale: 1, suppressed: 1, withdrawn: 0 } });
    // Partial recovery must not publish a missing gateway or an owner-hidden listing.
    replay.records[2].contact.courriel = "";
    await remount();
    await act(async () => [...container.querySelectorAll<HTMLButtonElement>(".source-nav button")].find(button => button.textContent === "France Travail synchronization")!.click());
    expect(window.location.hash).toBe("#france-travail");
    expect(document.querySelector(".catalog-apply")).toBeNull();
    const runButton = container.querySelector<HTMLButtonElement>(".source-status button")!;
    await act(async () => runButton.click());
    await wait(() => expect(container.textContent).toContain("1 available · 1 stale · 0 withdrawn · 2 suppressed"));
    expect(container.textContent).toContain("Complete reconciliation deadline"); expect(container.textContent).toContain("Last synchronization run");
    await act(async () => [...container.querySelectorAll<HTMLButtonElement>(".source-nav button")].find(button => button.textContent === "Job catalog")!.click());
    await act(async () => {
      const input = container.querySelector<HTMLInputElement>('.search-bar input')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'engineer');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => container.querySelector('form.search-bar')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await wait(() => expect(container.querySelectorAll(".search-card")).toHaveLength(1));
    const recovered = await json("/api/sources/france-travail/status");
    expect(recovered).toMatchObject({ health: "degraded", counts: { available: 1, stale: 1, suppressed: 2, withdrawn: 0 },
      lastError: null, lastRun: { mode: "manual", scope: "incremental", complete: true, committed: true } });
    expect(await database.selectFrom("job_listing").select(["lifecycle", "suppression_reason"]).where("source_listing_id", "=", "J00001").executeTakeFirstOrThrow())
      .toEqual({ lifecycle: "suppressed", suppression_reason: "owner-hide" });
    const durable = await snapshot();
    const operationState = await database.selectFrom("source_operation_state").selectAll().execute();
    const backup = await isolated.createBackup(isolated.connectionString, directory); await isolated.verifyBackup(backup);
    const restored = createDatabase(await isolated.restoreBackup(backup));
    try {
      expect(await restored.selectFrom("source_sync_state").selectAll().execute()).toEqual(durable.state);
      expect(await restored.selectFrom("job_listing").selectAll().orderBy("id").execute()).toEqual(durable.listings);
      const restoredEvidence = JSON.stringify({ listings: durable.listings,
        runs: await restored.selectFrom("ingestion_run").selectAll().execute(),
        operations: await restored.selectFrom("source_operation_state").selectAll().execute() });
      for (const forbidden of ["replay-secret", "replay-client", "replay-token", "PRIVATE_PROVIDER_BODY", "Omitted contact"]) expect(restoredEvidence).not.toContain(forbidden);
    } finally { await restored.destroy(); }
    await act(async () => root.render(null)); await operations.stop(); await app.close(); await database.destroy();
    await isolated.restart(); database = createDatabase(isolated.connectionString); operations = manager();
    app = await server(); address = await app.listen({ host: "127.0.0.1", port: 0 }); allowedOrigins.push(address);
    expect(await snapshot()).toEqual(durable);
    expect(await database.selectFrom("source_operation_state").selectAll().execute()).toEqual(operationState);
    expect(await json("/api/sources/france-travail/status")).toEqual(recovered);
    const beforeRestartCalls = replay.calls.length; expect(await operations.tick()).toBeNull(); expect(replay.calls).toHaveLength(beforeRestartCalls);
    expect((await nativeFetch(address)).status).toBe(200);
  } finally {
    await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); vi.useRealTimers();
    window.history.replaceState(null, "", originalUrl);
    await operations.stop(); await app.close(); await database.destroy(); await isolated.stop(); await rm(directory, { recursive: true, force: true });
  }
});
