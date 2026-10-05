import { randomUUID } from "node:crypto";
import { createDatabase } from "../database.js";
import type { FranceTravailSynchronizationOptions } from "../../modules/source-ingestion/synchronize-france-travail.js";
import { createFranceTravailOperations } from "../../modules/local-operations/france-travail-operations.js";

export async function runSynchronizeFranceTravailCommand(args: readonly string[],
  options: Omit<FranceTravailSynchronizationOptions, "runId">): Promise<string> {
  if (args[0] !== "--manual" || ![1, 3].includes(args.length) ||
    (args.length === 3 && (args[1] !== "--run-id" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,239}$/.test(args[2])))) {
    throw new Error("FRANCE_TRAVAIL_MANUAL_FLAG_REQUIRED");
  }
  const runKey = args[2] ?? randomUUID();
  const operations = createFranceTravailOperations(options);
  try {
    const result = await operations.runNow({ runId: runKey, mode: "manual", scope: options.scope ?? "complete" });
    if (!result.complete || !result.committed) throw new Error("FRANCE_TRAVAIL_SYNCHRONIZATION_FAILED");
    return `FRANCE_TRAVAIL_SYNCHRONIZATION: ${JSON.stringify({ runKey, ...result })}`;
  } catch { throw new Error("FRANCE_TRAVAIL_SYNCHRONIZATION_FAILED"); }
  finally { await operations.stop(); }
}

if (process.argv[1]?.endsWith("/synchronize-france-travail.js") || process.argv[1]?.endsWith("/synchronize-france-travail.ts")) {
  const main = async (): Promise<string> => {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL_REQUIRED");
    const database = createDatabase(process.env.DATABASE_URL);
    const controller = new AbortController();
    const cancel = () => controller.abort();
    process.once("SIGINT", cancel);
    process.once("SIGTERM", cancel);
    try { return await runSynchronizeFranceTravailCommand(process.argv.slice(2), { database, signal: controller.signal }); }
    finally {
      process.removeListener("SIGINT", cancel);
      process.removeListener("SIGTERM", cancel);
      await database.destroy();
    }
  };
  main().then((result) => console.log(result))
    .catch(() => { console.error("FRANCE_TRAVAIL_SYNCHRONIZATION_FAILED"); process.exitCode = 1; });
}
