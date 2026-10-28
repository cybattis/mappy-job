import { test, expect, type Page } from "@playwright/test";
import { Migrator, sql } from "kysely";
import type { FastifyInstance } from "fastify";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDatabase } from "../src/server/database.js";
import { AppMigrationProvider } from "../src/server/migrations/provider.js";
import { createServer } from "../src/server/http/create-server.js";
import { createCatalog } from "../src/modules/catalog/read-catalog.js";
import { createSearch } from "../src/modules/search/search.js";
import { createFranceTravailOperations } from "../src/modules/local-operations/france-travail-operations.js";
import { createSystemOperations } from "../src/modules/local-operations/system-operations.js";
import { createLocalChanges } from "../src/modules/local-changes/local-changes.js";
import { loadConfig } from "../src/server/config.js";
import { writeResolvedLocationClaim } from "../src/modules/geography/resolve-location.js";
import type { DatabaseSchema } from "../src/server/database.js";
import { listSearchAnchors } from "../src/modules/geography/resolve-location.js";
import { geocodingStatus } from "../src/modules/geography/geocode.js";
import {
  listPossibleDuplicates,
  reviewPossibleDuplicate,
} from "../src/modules/grouping/grouping.js";
import { FixtureAdapter } from "../src/modules/source-ingestion/fixture-adapter.js";
import { ingestFixture } from "../src/modules/source-ingestion/ingest-fixture.js";
import type {
  ListingValues,
  Observation,
} from "../src/modules/source-ingestion/adapter.js";
import {
  startIsolatedPostgis,
  type IsolatedDatabase,
} from "../src/test/postgis-harness.js";

let isolated: IsolatedDatabase;
let database: ReturnType<typeof createDatabase>;
let app: FastifyInstance;
let address: string;
let operations: ReturnType<typeof createFranceTravailOperations>;
let system:ReturnType<typeof createSystemOperations>;
let directory:string;

test.beforeAll(async () => {
  isolated = await startIsolatedPostgis();
  database = createDatabase(isolated.connectionString, {
    purpose: "maintenance",
  });
  const migration = await new Migrator({
    db: database,
    provider: new AppMigrationProvider(),
  }).migrateToLatest();
  if (migration.error) throw migration.error;
  const allowedOrigins: string[] = [];
  operations = createFranceTravailOperations({ database, env: {} });
  directory=await mkdtemp(join(tmpdir(),"browser-operations-"));
  system=createSystemOperations({database,sourceOperations:operations,config:loadConfig({DATABASE_URL:isolated.connectionString,BACKUP_DIR:directory,FRANCE_TRAVAIL_SYNC_ENABLED:"false"})});
  app = await createServer(
    { allowedOrigins, staticRoot: resolve("dist/client") },
    async () => ({
      overall: "ready",
      checkedAt: new Date().toISOString(),
      checks: [],
    }),
    createCatalog(database, {}, { includeFixture: true }),
    undefined,
    operations,
    {
      search: createSearch(database, { includeFixture: true }),
      anchors: (query) => listSearchAnchors(database, query),
      geocodingStatus: () => geocodingStatus(database),
      possibleDuplicates: (input) => listPossibleDuplicates(database, input),
      reviewDuplicate: (input) => reviewPossibleDuplicate(database, input),
    },
    createLocalChanges(database),
    system,
  );
  address = await app.listen({ host: "127.0.0.1", port: 0 });
  allowedOrigins.push(address);
});

test.afterAll(async () => {
  await operations?.stop();
  await system?.close();
  await app?.close();
  await database?.destroy();
  await isolated?.stop();
  if(directory)await rm(directory,{recursive:true,force:true});
});

test.beforeEach(async ({ context }) => {
  await sql`truncate job_listing, employment_opportunity, source_sync_state, local_override cascade`.execute(
    database,
  );
  await database
    .insertInto("source_registry")
    .values({
      source_key: "fixture",
      display_name: "Authored browser fixture",
      permission_status: "offline-fixture",
      terms_version: "browser-v1",
      cadence: "offline",
      retention_policy: "authored data",
      attribution: "Authored proof only",
      allowed_operations: "offline fixture collection",
      permitted_domains: "jobs.example.org",
    })
    .onConflict((conflict) =>
      conflict
        .column("source_key")
        .doUpdateSet({ permission_status: "offline-fixture" }),
    )
    .execute();
  const now = new Date().toISOString();
  const observations: Observation[] = [];
  const add = (id: string, title: string, extra: Partial<ListingValues> = {}) =>
    observations.push({
      kind: "listing",
      sourceListingId: id,
      values: {
        title,
        description: "Développement logiciels et systèmes. Authored proof.",
        employerName: `Employer ${id}`,
        publishedAt: now,
        updatedAt: now,
        expiresAt: null,
        originalUrl: `https://jobs.example.org/listing/${id}`,
        applicationUrls: [`https://jobs.example.org/apply/${id}`],
        contractCode: "CDI",
        occupationCodes: ["M1805"],
        workLocationMode: "on-site",
        upstreamPublisher: null,
        location: {
          label: "Paris",
          communeCode: "75056",
          postalCode: "75001",
          latitude: 48.85637977,
          longitude: 2.35248592,
          precision: "point",
        },
        ...extra,
      },
    });
  add("commune", "Ingénieur commune", {
    location: {
      label: "Paris",
      communeCode: "75056",
      postalCode: "75001",
      latitude: 48.8566,
      longitude: 2.3522,
      precision: "commune",
    },
  });
  add("point", "Ingénieur point");
  for (let i = 0; i < 48; i++) add(`local${i}`, `Ingénieur logiciel ${i}`);
  add("reviewa", "Ingénieur revue A", { employerName: "Review company" });
  add("reviewb", "Ingénieur revue B", { employerName: "Review company" });
  add("remote", "Ingénieur distant", {
    workLocationMode: "fully-remote",
    location: {
      label: "France",
      communeCode: null,
      postalCode: null,
      latitude: null,
      longitude: null,
      precision: "unknown",
    },
  });
  add("broad", "Ingénieur région", {
    location: {
      label: "Île-de-France",
      communeCode: null,
      postalCode: null,
      latitude: null,
      longitude: null,
      precision: "region",
    },
  });
  const result = await ingestFixture({
    database,
    baseRevision: 0,
    acceptedTermsVersion: "browser-v1",
    request: {
      runId: `browser-seed-${randomUUID()}`,
      mode: "manual",
      checkpoint: null,
    },
    adapter: new FixtureAdapter([
      {
        previousCheckpoint: null,
        observations,
        manifest: {
          scope: "complete",
          complete: true,
          expectedPartitions: ["fixture"],
          completedPartitions: ["fixture"],
          sourceUpdatedAt: now,
          proposedCheckpoint: "seeded",
        },
      },
    ]),
    policy: {
      permittedApplicationHostnames: ["jobs.example.org"],
      permittedOriginalHostnames: ["jobs.example.org"],
      applicationUrlRules: [
        { hostname: "jobs.example.org", path: /^\/apply\/[a-z0-9]+$/ },
      ],
      originalUrlRules: [
        { hostname: "jobs.example.org", path: /^\/listing\/[a-z0-9]+$/ },
      ],
    },
  });
  expect(result.counts.accepted).toBe(54);
  // Destination checks are authored validity evidence. No Source or job host is contacted.
  await database
    .updateTable("application_destination")
    .set({ check_status: "valid", last_checked_at: new Date() })
    .execute();
  await database
    .updateTable("job_listing")
    .set({ lifecycle: "available", suppression_reason: null })
    .execute();
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === address) return route.continue();
    if (
      url.href ===
      "https://data.geopf.fr/annexes/ressources/vectorTiles/styles/PLAN.IGN/standard.json"
    )
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          version: 8,
          sources: {},
          layers: [
            {
              id: "test-background",
              type: "background",
              paint: { "background-color": "#dce4d9" },
            },
          ],
        }),
      });
    return route.abort();
  });
});

async function search(page: Page, text = "ingenieur") {
  // Wait for the status badge before acting; a change in trust invalidates the mounted search.
  await expect(
    page.getByRole("link", { name: /Catalog status:.*Open System status/ }),
  ).toBeVisible();
  await page.getByLabel("Role, employer or keywords").fill(text);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.locator(".search-card").first()).toBeVisible();
}

test("desktop actual database search, honest Source precision, pagination, map synchronization and explicit pan search", async ({
  page,
}) => {
  let searches = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/search") searches++;
  });
  const mapWorker = page.waitForEvent("worker");
  await page.goto(`${address}/#catalog`);
  await expect(page.getByRole("button", { name: "Sample atlas", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Offline fixture preview", exact: true })).toHaveCount(0);
  await expect(page.locator(".owner-status-banner")).toHaveCount(0);
  await expect(page.getByLabel("France Travail Source warning")).toHaveCount(0);
  await page.getByRole("link", { name: /Catalog status:.*Open System status/ }).click();
  await expect(page.getByRole("heading", { name: "System status", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Location resolution", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Job catalog", exact: true }).click();
  expect(await (await mapWorker).evaluate(() => self.location.origin)).toBe(address);
  await expect(page.locator(".search-card")).toHaveCount(0);
  expect(searches).toBe(0);
  await search(page);
  await expect(page.locator(".search-card")).toHaveCount(50);
  await page
    .getByRole("button", { name: "Load 50 more local opportunities" })
    .click();
  await expect(page.locator(".result-local .search-card")).toHaveCount(52);
  const titles = await page
    .locator(".result-local .search-card strong")
    .allTextContents();
  expect(new Set(titles).size).toBe(52);
  await page
    .getByRole("button", { name: "Load 50 more remote opportunities" })
    .click();
  await expect(page.locator(".result-remote .search-card")).toHaveCount(1);
  await expect(page.locator(".result-broad .search-card")).toHaveCount(0);
  await page.getByRole("button", { name: "Reveal broad results" }).click();
  await page
    .getByRole("button", { name: "Load 50 more broad opportunities" })
    .click();
  await expect(page.locator(".result-broad .search-card")).toHaveCount(1);
  await expect(page.locator(".search-cluster")).toHaveCount(1);
  await page.locator(".search-cluster").click();
  await expect(page.locator(".map-pin")).toHaveCount(52);
  await page
    .getByRole("button", {
      name: "Select opportunity: Ingénieur commune",
      exact: true,
    })
    .click();
  const commune = page
    .locator(".search-card")
    .filter({ has: page.getByText("Ingénieur commune", { exact: true }) });
  await expect(commune).toHaveAttribute("aria-pressed", "true");
  await expect(commune).toBeFocused();
  await expect(commune).toContainText("commune (approximate)");
  await commune
    .locator("..")
    .getByRole("button", { name: "Review Sources and apply" })
    .click();
  await expect(page.getByRole("dialog")).toContainText("Geography reference");
  await expect(page.getByRole("dialog")).toContainText("48.8566");
  await page
    .getByRole("button", { name: "Close Opportunity Sources and application" })
    .click();
  await page
    .locator(".search-card")
    .filter({ has: page.getByText("Ingénieur point", { exact: true }) })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Select opportunity: Ingénieur point",
      exact: true,
    }),
  ).toBeFocused();
  await page
    .locator(".search-card")
    .filter({ has: page.getByText("Ingénieur point", { exact: true }) })
    .locator("..")
    .getByRole("button", { name: "Review Sources and apply" })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "Original Source coordinates",
  );
  await expect(page.getByRole("dialog")).toContainText(
    "48.85637977, 2.35248592 (point)",
  );
  await page
    .getByRole("button", { name: "Close Opportunity Sources and application" })
    .click();
  const beforePan = searches;
  const canvas = page.locator(".maplibregl-canvas");
  const bounds = (await canvas.boundingBox())!;
  await page.mouse.move(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    bounds.x + bounds.width / 2 + 80,
    bounds.y + bounds.height / 2 + 20,
    { steps: 8 },
  );
  await page.mouse.up();
  await expect(
    page.getByRole("button", { name: /Search this area/ }),
  ).toBeVisible();
  expect(searches).toBe(beforePan);
  await page.getByRole("button", { name: /Search this area/ }).click();
  await expect(page.locator(".search-chips")).toContainText("Map center");
  await expect.poll(() => searches).toBe(beforePan + 1);

  // Zooming out and dragging to the viewport edge cannot turn this into a world map.
  await canvas.hover();
  await page.mouse.wheel(0, 20_000);
  for (let step = 0; step < 3; step++) {
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await page.mouse.down();
    await page.mouse.move(bounds.x + 5, bounds.y + 5, { steps: 8 });
    await page.mouse.up();
  }
  await expect(page.getByRole("button", { name: /Search this area/ })).toBeVisible();
  const boundedRequest = page.waitForRequest(request =>
    request.method() === "POST" && new URL(request.url()).pathname === "/api/search");
  await page.getByRole("button", { name: /Search this area/ }).click();
  const boundedAnchor = (await boundedRequest).postDataJSON().anchor;
  expect(boundedAnchor.longitude).toBeGreaterThanOrEqual(-5.6);
  expect(boundedAnchor.longitude).toBeLessThanOrEqual(10);
  expect(boundedAnchor.latitude).toBeGreaterThanOrEqual(41.2);
  expect(boundedAnchor.latitude).toBeLessThanOrEqual(51.6);
});

test("390 px, keyboard focus, draft facets, tile failure and reasoned duplicate review", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("https://data.geopf.fr/**", (route) => route.abort());
  await page.goto(`${address}/#catalog`);
  await search(page, "ingenieur point");
  await expect(page.locator(".real-map-column")).not.toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  const filters = page.getByRole("button", { name: /^Filters \(/ });
  await filters.click();
  const dialog = page.getByRole("dialog", { name: "Search filters" });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Close Search filters" }),
  ).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(
    dialog.getByRole("button", { name: "Apply filters" }),
  ).toBeFocused();
  await dialog.getByLabel("Permanent", { exact: true }).check();
  await dialog.getByRole("button", { name: "Apply filters" }).click();
  await expect(filters).toBeFocused();
  await expect(page.locator(".search-chips")).toContainText("Permanent");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.locator(".search-card")).toHaveCount(1);
  await page.screenshot({
    path: "test-results/real-search-390.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await expect(
    page.getByText(
      /Map unavailable\. Search, list and Source details remain usable/,
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Use OpenStreetMap Standard fallback" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "List", exact: true }).click();
  await page.getByRole("button", { name: "Review Sources and apply" }).click();
  await expect(page.locator(".catalog-apply")).toBeVisible();
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Review possible duplicates" })
    .click();
  const review = page.getByRole("dialog", {
    name: "Possible duplicate review",
  });
  await expect(
    review.getByRole("button", { name: "Keep this pair separate" }),
  ).toBeDisabled();
  await review
    .getByLabel("Required short reason")
    .fill("Authored distinct vacancies confirmed for browser proof");
  await review.getByRole("button", { name: "Keep this pair separate" }).click();
  await expect(review).toContainText("No pending possible pairs.");
  const overrides = await database
    .selectFrom("local_override")
    .selectAll()
    .execute();
  expect(overrides).toHaveLength(1);
  expect(overrides[0].reason).toBe(
    "Authored distinct vacancies confirmed for browser proof",
  );
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 640, height: 900 });
  await filters.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1280, height: 900 });
  // Chromium's native CSS zoom exercises doubled rendered controls and text;
  // the 640 px case above separately proves viewport reflow at 200% scale.
  await page.evaluate(() => {
    document.documentElement.style.zoom = "2";
  });
  await filters.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Apply filters" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/real-search-200-percent.png",
    fullPage: true,
  });
});

test("discovery HTTP rejects cross-origin mutation, invalid geometry, unconstrained search and unreasoned review", async ({
  request,
}) => {
  const headers = { Origin: address, "Content-Type": "application/json" };
  for (const path of ["/api/search", "/api/possible-duplicates/review"]) {
    const denied = await request.post(`${address}${path}`, {
      headers: { ...headers, Origin: "https://untrusted.example" },
      data: {},
    });
    expect(denied.status()).toBe(403);
  }
  for (const data of [
    {},
    { anchor: { kind: "map", latitude: 91, longitude: 0 } },
    { text: "ingenieur", radiusKm: 3 },
    { text: "ingenieur", categories: ["Z99"] },
    { text: "ingenieur", sources: ["unknown"] },
  ]) {
    expect(
      (await request.post(`${address}/api/search`, { headers, data })).status(),
    ).toBe(400);
  }
  const pairs = await request.get(`${address}/api/possible-duplicates`);
  expect(pairs.headers()["cache-control"]).toBe("no-store");
  const pair = (await pairs.json()).items[0];
  expect(pair).toBeTruthy();
  const rejected = await request.post(
    `${address}/api/possible-duplicates/review`,
    {
      headers,
      data: {
        leftListingId: pair.leftListingId,
        rightListingId: pair.rightListingId,
        action: "merge",
        reason: " ",
      },
    },
  );
  expect(rejected.status()).toBe(400);
  expect(
    await database.selectFrom("local_override").selectAll().execute(),
  ).toHaveLength(0);
  expect(
    (
      await request.get(`${address}/api/geography/anchors?q=${"x".repeat(101)}`)
    ).status(),
  ).toBe(400);
});

test("private corrections preserve Source facts, hide reversibly, and keep owner controls usable at 390 px and enlarged layout",async({page})=>{
  const listing=randomUUID(),opportunity=randomUUID(),sourceId="OWNERBROWSER1",now=new Date();
  const title="Unique trust inspection engineer";
  const original={title,description:"Authored Source body",employerName:"Authored Source employer",publishedAt:now.toISOString(),updatedAt:now.toISOString(),expiresAt:null,
    originalUrl:`https://candidat.francetravail.fr/offres/recherche/detail/${sourceId}`,applicationUrls:[`https://candidat.francetravail.fr/offres/recherche/detail/${sourceId}`],contractCode:"CDI",occupationCodes:["M1805"],workLocationMode:"on-site",upstreamPublisher:null,
    location:{label:"Paris",communeCode:"75056",postalCode:"75001",latitude:48.8566,longitude:2.3522,precision:"commune"}};
  await database.transaction().execute(async tx=>{
    await tx.updateTable("source_registry").set({permission_status:"approved"}).where("source_key","=","france-travail").execute();
    await tx.insertInto("source_sync_state").values({source_key:"france-travail",checkpoint:null,last_complete_at:null,source_view_updated_at:null}).execute();
    await tx.insertInto("job_listing").values({id:listing,source_key:"france-travail",source_listing_id:sourceId,original_values:JSON.stringify(original),normalized_values:JSON.stringify({workLocationMode:"on-site",publishedAt:now.toISOString(),updatedAt:now.toISOString()}),normalization_metadata:JSON.stringify({publishedAt:{version:"prepare-v2",status:"known",timezone:"UTC"}}),transformation_version:"prepare-v2",lifecycle:"available",first_observed_at:now,last_observed_at:now,published_at:now}).execute();
    await tx.insertInto("employment_opportunity").values({id:opportunity,created_at:now,earliest_published_at:now}).execute();
    await tx.insertInto("opportunity_membership").values({job_listing_id:listing,opportunity_id:opportunity,joined_at:now}).execute();
    await tx.insertInto("application_destination").values({job_listing_id:listing,url:original.originalUrl,domain:"candidat.francetravail.fr",check_status:"valid",last_checked_at:now,last_attempted_at:now,next_check_at:new Date(now.getTime()+86400000)}).execute();
    await writeResolvedLocationClaim<DatabaseSchema>(tx,listing,original.location);
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto(`${address}/#catalog`);await search(page,"unique trust");
  await page.getByRole("button",{name:"Review Sources and apply"}).click();
  const detail=page.getByRole("dialog");
  await expect(detail.getByRole("heading",{name:title,exact:true})).toBeVisible();
  await expect(detail).toContainText("Source reports available");await expect(detail).toContainText("may require sign-in");
  await expect(detail.getByRole("link",{name:"Original Source listing",exact:true})).toHaveAttribute("href",`/api/listings/${listing}/original`);
  await detail.getByLabel("Private value").fill("Astrophysicien privé browser");await detail.getByLabel("Reason",{exact:true}).fill("Private browser preference");
  await detail.getByRole("button",{name:"Save local correction"}).click();await expect(detail).not.toBeVisible();
  await search(page,"astrophysicien");await expect(page.locator(".search-card")).toHaveCount(1);await expect(page.locator(".search-card")).toContainText("Private owner correction");
  await page.getByRole("button",{name:"Review Sources and apply"}).click();await expect(detail.getByRole("heading",{name:title,exact:true})).toBeVisible();
  await detail.getByLabel("Private action").selectOption("hide");await detail.getByLabel("Reason",{exact:true}).fill("Private browser hide");await detail.getByRole("button",{name:"Hide listing",exact:true}).click();
  await expect(detail).not.toBeVisible();await expect(page.locator(".search-card")).toHaveCount(0);
  expect((await page.request.get(`${address}/api/listings/${listing}/apply`,{maxRedirects:0})).status()).toBe(404);
  await page.getByRole("button",{name:"Local changes",exact:true}).click();
  const hide=page.locator("li").filter({has:page.getByRole("heading",{name:"Hidden listing",exact:true})});
  await hide.getByRole("button",{name:"Reverse private change"}).click();await expect(hide).toContainText("Reversed");
  const correction=page.locator("li").filter({has:page.getByRole("heading",{name:"Local title",exact:true})});await correction.getByRole("button",{name:"Reverse private change"}).click();await expect(correction).toContainText("Reversed");
  expect((await database.selectFrom("job_listing").select("original_values").where("id","=",listing).executeTakeFirstOrThrow()).original_values).toEqual(original);
  await page.getByRole("button",{name:"System status",exact:true}).click();await expect(page.getByRole("heading",{name:"System status",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Rebuild search",exact:true}).click();await expect(page.getByRole("status").filter({hasText:"Action completed"})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await page.evaluate(()=>{document.documentElement.style.zoom="2"});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await expect(page.getByRole("button",{name:"Restore backup",exact:true})).toBeDisabled();
});

test("dark theme follows the system, preserves search drafts and persists across pages and reload", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(`${address}/#catalog`);
  const theme = page.getByRole("button", { name: "Dark theme", exact: true });
  await expect(theme).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await expect(page.locator(".search-bar")).toHaveCSS("background-color", "rgb(33, 34, 37)");
  await expect(page.locator(".maplibregl-ctrl-group")).toHaveCSS("background-color", "rgb(33, 34, 37)");
  await expect(page.locator(".maplibregl-canvas")).toHaveCSS("filter", /invert/);
  const statusBadge = page.getByRole("link", { name: /Catalog status:.*Open System status/ });
  const menuGeometry = () => page.locator(".source-nav button").evaluateAll(buttons =>
    buttons.map(button => {
      const box = button.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    }));
  const withStatus = await menuGeometry();
  await statusBadge.evaluate(element => { element.style.display = "none"; });
  expect(await menuGeometry()).toEqual(withStatus);
  await page.locator(".catalog-status-pill").evaluate(element => { element.style.removeProperty("display"); });
  await statusBadge.focus();
  await expect(page.locator(".catalog-status-label")).toBeVisible();
  await page.getByLabel("Role, employer or keywords").fill("ingenieur");
  await theme.focus();
  await page.keyboard.press("Space");
  await expect(theme).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".maplibregl-canvas")).toHaveCSS("filter", "none");
  await expect(page.getByLabel("Role, employer or keywords")).toHaveValue("ingenieur");
  await page.keyboard.press("Space");
  await page.emulateMedia({ colorScheme: "light" });
  await page.reload();
  await expect(theme).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await page.getByRole("button", { name: "Filters (0)", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toHaveCSS("background-color", "rgb(33, 34, 37)");
  const contrasts = await page.locator(".search-sheet, .search-bar button[type=submit], .catalog-status-pill").evaluateAll(elements => {
    const luminance = (color: string) => {
      const channels = color.match(/[\d.]+/g)!.slice(0, 3).map(Number).map(value => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
    };
    return elements.map(element => {
      const style = getComputedStyle(element);
      const foreground = luminance(style.color), background = luminance(style.backgroundColor);
      return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
    });
  });
  expect(contrasts).toHaveLength(3);
  contrasts.forEach(contrast => expect(contrast).toBeGreaterThanOrEqual(4.5));
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "System status", exact: true }).click();
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await expect(page.locator(".owner-controls button").first()).toHaveCSS("background-color", "rgb(33, 34, 37)");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
