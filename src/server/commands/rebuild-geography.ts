import { sql, type Kysely } from "kysely";
import { pathToFileURL } from "node:url";
import { loadConfig } from "../config.js";
import { createDatabase, type DatabaseSchema } from "../database.js";
import {
  readPinnedGeographyReference,
  importGeographyReference,
} from "../../modules/geography/reference.js";
import { rebuildLocationClaims } from "../../modules/geography/resolve-location.js";
import {
  lockGrouping,
  reconcileGrouping,
} from "../../modules/grouping/grouping.js";

export async function rebuildGeography(
  database: Kysely<DatabaseSchema>,
): Promise<{ version: string; claims: number }> {
  const reference = await readPinnedGeographyReference();
  return database.transaction().execute(async (tx) => {
    await sql`select pg_advisory_xact_lock(73129,29)`.execute(tx);
    await lockGrouping(tx);
    await importGeographyReference<DatabaseSchema>(tx, reference);
    await sql`delete from geocoding_cache`.execute(tx);
    const claims = await rebuildLocationClaims<DatabaseSchema>(tx);
    await reconcileGrouping(tx, new Date());
    await sql`select search_rebuild_projection()`.execute(tx);
    return { version: reference.manifest.version, claims };
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const database = createDatabase(loadConfig().DATABASE_URL, {
    purpose: "maintenance",
  });
  try {
    console.log(JSON.stringify(await rebuildGeography(database)));
  } catch {
    console.error(
      "Geography rebuild unavailable; existing committed state is preserved",
    );
    process.exitCode = 1;
  } finally {
    await database.destroy();
  }
}
