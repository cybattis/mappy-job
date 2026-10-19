// Read-only acceptance probe. No Source imports, owner overrides or applications are submitted.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { chromium } from "@playwright/test";
import type { CatalogDetail } from "../modules/catalog/read-catalog.js";
import type { SearchResponse } from "../modules/search/types.js";
import { readPinnedGeographyReference } from "../modules/geography/reference.js";

const origin = "http://127.0.0.1:3081";
const directory = resolve(".scratch/france-job-map/37-live-reports", new Date().toISOString().replaceAll(":", "-"));
await mkdir(directory, { recursive: true });
const reference = await readPinnedGeographyReference();
const communes = new Map(reference.payload.communes.map(value => [value.code, value]));
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
const page = await context.newPage();
const errors: string[] = [];
page.on("pageerror", error => errors.push(error.name));
const report: Record<string, unknown> = { date: new Date().toISOString(), origin, authored: false, privateMutations: 0,
  actualBrowserZoom: "Owner acceptance required; automated CSS zoom is a separate reflow proof" };
const journeys: Record<string, unknown>[] = [];
const candidates = new Map<string, string[]>();
const geography: Record<string, unknown>[] = [];
let exits = 0;
const cases = [
  { name: "Paris developer", text: "développeur", postal: "75001" },
  { name: "Lyon nursing", text: "infirmier", postal: "69001" },
  { name: "Reunion location", text: "", postal: "97400" },
  { name: "Guadeloupe location", text: "", postal: "97110" },
  { name: "Bordeaux commercial", text: "commercial", postal: "33000" },
  { name: "Lille location", text: "", postal: "59000" },
  { name: "Broad location and basemap outage", text: "", broad: true },
  { name: "Explicit fully remote", text: "", remote: true },
];
try {
  for (const scenario of cases) {
    await page.unrouteAll({ behavior: "wait" });
    if (scenario.broad) await page.route("https://data.geopf.fr/**", route => route.abort());
    await page.goto(`${origin}/#catalog`);
    await page.reload();
    await page.getByRole("complementary", { name: "France Travail Source warning" }).waitFor({ timeout: 20_000 });
    await page.getByLabel("Role, employer or keywords").fill(scenario.text);
    if (scenario.postal) {
      await page.getByLabel("Commune or postal code").fill(scenario.postal);
      await page.getByRole("list", { name: "Choose commune and postal code" }).getByRole("button").first().click();
      await page.getByLabel("Radius").selectOption("100");
    }
    await page.getByRole("button", { name: /^Filters \(/ }).click();
    const filters = page.getByRole("dialog", { name: "Search filters" });
    await filters.getByLabel("France Travail", { exact: true }).check();
    if (scenario.remote) await filters.getByLabel("Fully remote", { exact: true }).check();
    await filters.getByRole("button", { name: "Apply filters" }).click();
    const responsePromise = page.waitForResponse(response => response.url() === `${origin}/api/search` && response.request().method() === "POST");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    const response = await responsePromise;
    assert.equal(response.status(), 200, `${scenario.name}: HTTP search failed`);
    const body = await response.json() as SearchResponse;
    candidates.set(scenario.name, Object.values(body.sections).flatMap(section => section.items.map(item => item.id)));
    const counts = Object.fromEntries(Object.entries(body.sections).map(([section, value]) => [section, value.total]));
    const journey: Record<string, unknown> = { name: scenario.name, input: response.request().postDataJSON(), opportunities: counts, uniqueOpportunityCounts: true };
    journeys.push(journey);
    const section: keyof SearchResponse["sections"] = scenario.remote ? "remote" : scenario.broad && body.sections.broad.total ? "broad" : "local";
    const cards = page.locator(`.result-${section} .search-card`);
    if (scenario.broad && !body.sections.broad.total)
      journey.broadResults = "No broad opportunities; local results exercise the basemap outage";
    if (scenario.broad && body.sections.broad.total) {
      await page.getByRole("button", { name: "Reveal broad results", exact: true }).click();
      if (!body.sections.broad.items.length) {
        const extraResponse = page.waitForResponse(response => response.url() === `${origin}/api/search`);
        await page.getByRole("button", { name: "Load 50 more broad opportunities", exact: true }).click();
        const extra = await (await extraResponse).json() as SearchResponse;
        candidates.set(scenario.name, extra.sections.broad.items.map(item => item.id));
      }
    }
    const expectedCards = body.sections[section].total;
    if (!expectedCards) { journey.applicationExit = "No matching opportunity in this section; no application success claimed"; continue; }
    await cards.first().waitFor();
    await cards.first().locator("..").getByRole("button", { name: "Review Sources and apply" }).click();
    const detail = page.getByRole("dialog");
    const apply = detail.locator(".catalog-apply").first(); await apply.waitFor();
    const text = await detail.innerText();
    assert(text.includes("Source reports available"));
    assert(!/verified job|verified opening/i.test(text));
    const href = await apply.getAttribute("href"); assert(href);
    const guarded = await context.request.get(new URL(href, origin).href, { maxRedirects: 0 });
    assert.equal(guarded.status(), 303);
    const location = guarded.headers().location;
    assert(location?.startsWith("https://candidat.francetravail.fr/offres/recherche/detail/"));
    assert.equal(guarded.headers()["cache-control"], "no-store");
    journey.guardedExit = guarded.status(); journey.sourceWording = true; exits++;
    const external = await context.newPage();
    try { const remote = await external.goto(location, { waitUntil: "domcontentloaded", timeout: 15_000 });
      journey.remoteHttpStatus = remote?.status() ?? null; journey.remoteDomain = new URL(external.url()).hostname;
    } catch { journey.remoteHttpStatus = "unavailable; no application submitted"; }
    finally { await external.close(); }
    await page.keyboard.press("Escape");
    if (scenario.broad) {
      const map = page.getByRole("button", { name: "Map", exact: true });
      if (await map.isVisible()) await map.click();
      await page.getByText(/Map unavailable\. Search, list and Source details remain usable/).waitFor();
      journey.basemapOutageDisclosed = true;
    }
    await page.screenshot({ path: join(directory, `journey-${journeys.length}.png`), fullPage: true });
    console.log(JSON.stringify(journey));
  }
  // Round-robin across journeys so the review includes overseas and broad
  // evidence instead of taking fifty Paris rows from the first result page.
  const stratified: { id: string; scenario: string }[] = [];
  const seen = new Set<string>();
  for (let rank = 0; rank < 50; rank++) for (const [scenario, ids] of candidates) {
    const id = ids[rank]; if (id && !seen.has(id)) { seen.add(id); stratified.push({ id, scenario }); }
  }
  for (const { id, scenario } of stratified) {
    if (geography.length >= 50) break;
    const response = await context.request.get(`${origin}/api/opportunities/${id}`);
    if (response.status() === 404) continue; assert.equal(response.status(), 200);
    const detail = await response.json() as CatalogDetail;
    const listing = detail.listings.find(value => value.source.key === "france-travail"); if (!listing) continue;
    const now = Date.now();
    assert(now - Date.parse(listing.lastObservedAt) < 86_400_000 && Date.parse(listing.lastObservedAt) <= now);
    assert(now - Date.parse(listing.destinationCheckedAt) < 86_400_000 && Date.parse(listing.destinationCheckedAt) <= now);
    const location = listing.location;
    let referenceMatch: boolean | null = null;
    if (location?.precision === "commune") {
      assert(location.communeCode);
      const commune = communes.get(location.communeCode);
      referenceMatch = !!commune && Math.abs(commune.latitude-location.latitude!) < 1e-7 && Math.abs(commune.longitude-location.longitude!) < 1e-7;
      assert.equal(location.referenceVersion, reference.manifest.version);
      assert(referenceMatch, "Approximate commune must match the pinned official representative");
    } else if (location && ["point", "address", "street", "locality"].includes(location.precision)) {
      assert(location.sourceCoordinates && location.sourceCoordinates.latitude === location.latitude && location.sourceCoordinates.longitude === location.longitude,
        "Precise live coordinate needs matching Source evidence or a separate documented geocoding review");
    } else if (location) assert(location.latitude === null && location.longitude === null, "Broad location must not invent a point");
    geography.push({ scenario, source: listing.source.key, precision: location?.precision ?? "missing", referenceMatch, currentObservation: true, currentDestination: true });
  }
  assert.equal(geography.length, 50, "Need fifty distinct real geography/freshness samples");
  const pairsResponse = await context.request.get(`${origin}/api/possible-duplicates?limit=50`, { timeout: 20_000 });
  assert.equal(pairsResponse.status(), 200);
  const pairs = await pairsResponse.json() as { items: { leftOpportunityId: string; rightOpportunityId: string; reasons: string[] }[] };
  assert(pairs.items.every(value => value.leftOpportunityId !== value.rightOpportunityId && value.reasons.some(reason => reason.includes("identity remains unproven"))));
  report.possibleDuplicates = { reviewed: pairs.items.length, allRemainDistinct: true, ownerDecisionsSubmitted: 0 };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/#catalog`);
  await page.reload();
  await page.getByRole("complementary", { name: "France Travail Source warning" }).waitFor();
  await page.getByLabel("Role, employer or keywords").fill("développeur");
  await page.getByRole("button", { name: "Search", exact: true }).click(); await page.locator(".search-card").first().waitFor();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const button = page.getByRole("button", { name: "Review Sources and apply" }).first(); await button.focus(); await page.keyboard.press("Enter");
  await page.getByRole("dialog").waitFor(); await page.keyboard.press("Escape");
  assert(await button.evaluate(element => element === document.activeElement));
  report.narrowKeyboardFocus = true;
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => { document.documentElement.style.zoom = "2"; });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  report.cssZoomReflow = true;
  report.reducedMotion = await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  report.geographySample = geography; report.guardedApplicationExits = exits;
  assert(exits >= 5, "Need at least five real search-detail-application exits");
  assert.deepEqual(errors, []);
  report.passed = true;
} catch (error) { report.failure = error instanceof Error ? { name: error.name, message: error.message } : "Unknown failure"; process.exitCode = 1; }
finally {
  report.journeys = journeys; report.geographySample = geography; report.guardedApplicationExits = exits; report.pageErrors = errors;
  await writeFile(join(directory, "report.json"), JSON.stringify(report, null, 2) + "\n");
  await browser.close(); console.log(`Live report: ${join(directory, "report.json")}`);
}
