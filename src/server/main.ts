import * as path from "node:path";
import { loadConfig } from "./config.js";
import { createDatabase } from "./database.js";
import { createServer } from "./http/create-server.js";
import { createCatalog } from "../modules/catalog/read-catalog.js";
import { createSystemOperations } from "../modules/local-operations/system-operations.js";
import { createLocalChanges } from "../modules/local-changes/local-changes.js";
import { createFixturePreview } from "../modules/catalog/read-fixture-preview.js";
import { checkReadiness } from "../modules/local-operations/readiness.js";
import { buildLiveReadinessDependencies } from "../modules/local-operations/create-readiness-provider.js";
import { pruneFailedRuns } from "../modules/source-ingestion/failed-runs.js";
import { maintainListings } from "../modules/local-operations/listing-maintenance.js";
import { createFranceTravailOperations } from "../modules/local-operations/france-travail-operations.js";
import { createSearch } from "../modules/search/search.js";
import { listSearchAnchors } from "../modules/geography/resolve-location.js";
import { drainGeocodingQueue, geocodingStatus } from "../modules/geography/geocode.js";
import { listPossibleDuplicates, reviewPossibleDuplicate } from "../modules/grouping/grouping.js";

export const startApp = async () => {
  const config = loadConfig();
  const db = createDatabase(config.DATABASE_URL);
  let systemOperations:ReturnType<typeof createSystemOperations>;
  const sourceOperations = createFranceTravailOperations({ database: db, onRunCompleted:report=>systemOperations.afterSync(report) });
  let maintenance: Promise<void> | undefined;
  const maintenanceAbort = new AbortController();
  systemOperations=createSystemOperations({database:db,config,sourceOperations,signal:maintenanceAbort.signal});
  await systemOperations.log({event:"app-started"});
  if(config.FRANCE_TRAVAIL_SYNC_ENABLED)sourceOperations.start();
  const pruneFailures = () => {
    if (!maintenance) maintenance = pruneFailedRuns(db)
      .then(() => maintainListings(db,{franceTravailEnabled:config.FRANCE_TRAVAIL_SYNC_ENABLED,signal:maintenanceAbort.signal}))
      .then(() => drainGeocodingQueue(db, { signal: maintenanceAbort.signal }))
      .then(async () => {const state=await sourceOperations.status();await systemOperations.dailyBackup(state.lastRun);})
      .catch(() => { void systemOperations.log({event:"maintenance-failed"}); })
      .finally(() => { maintenance = undefined; });
  };
  pruneFailures();
  const maintenanceTimer = setInterval(pruneFailures, 60_000);
  maintenanceTimer.unref();

  const dependencies = buildLiveReadinessDependencies({ config, db });
  const readinessProvider = () => checkReadiness(dependencies);

  const staticRoot = path.resolve(process.cwd(), "dist/client");
  const allowedOrigins = [
    `http://127.0.0.1:${config.APP_PORT}`,
    `http://localhost:${config.APP_PORT}`,
    `http://[::1]:${config.APP_PORT}`,
  ];

  const app = await createServer({ allowedOrigins, staticRoot }, readinessProvider, createCatalog(db, {
    "france-travail": config.FRANCE_TRAVAIL_ACCEPTED_TERMS_VERSION,
    "la-bonne-alternance": config.LA_BONNE_ALTERNANCE_ACCEPTED_TERMS_VERSION,
  }), createFixturePreview(db), sourceOperations, {
    search: createSearch(db), anchors: query => listSearchAnchors(db, query), geocodingStatus: () => geocodingStatus(db),
    possibleDuplicates: input => listPossibleDuplicates(db, input), reviewDuplicate: input => reviewPossibleDuplicate(db, input),
  },createLocalChanges(db),systemOperations);

  const close = async () => {
    clearInterval(maintenanceTimer);
    maintenanceAbort.abort();
    await sourceOperations.stop();
    await maintenance;
    await systemOperations.close();
    await app.close();
    await db.destroy();
  };

  process.on("SIGINT", async () => {
    await close();
    process.exit(0);
  });

  process.on("SIGTERM", async () => {
    await close();
    process.exit(0);
  });

  const address = await app.listen({ host: config.APP_HOST, port: config.APP_PORT });
  console.log(`France Job Map started at ${address}`);

  return { app, db, close };
};

if (process.argv[1]?.endsWith("main.ts") || process.argv[1]?.endsWith("main.js")) {
  startApp().catch(() => {
    console.error(JSON.stringify({event:"app-start-failed"}));
    process.exit(1);
  });
}
