import { z } from "zod";
import { readFranceTravailCredentials } from "../modules/source-ingestion/france-travail-credentials.js";
import { destinationCheckConcurrency } from "../modules/source-ingestion/check-destination.js";

const environmentSchema = z.object({
  APP_HOST: z.string().min(1).default("127.0.0.1"),
  APP_PORT: z.coerce.number().int().min(1).max(65535).default(3081),
  DATABASE_URL: z.string().min(1).default("postgres://localhost:5432/mappy_job"),
  BACKUP_DIR: z.string().min(1).default("./backups"),
  FRANCE_TRAVAIL_CLIENT_ID: z.string().optional(),
  FRANCE_TRAVAIL_CLIENT_SECRET: z.string().optional(),
  FRANCE_TRAVAIL_SYNC_ENABLED: z.enum(["true", "false"]).default("true").transform((value) => value === "true"),
  FRANCE_TRAVAIL_LINK_CHECK_CONCURRENCY: z.string().optional().transform(destinationCheckConcurrency),
  LA_BONNE_ALTERNANCE_API_KEY: z.string().optional(),
  FRANCE_TRAVAIL_ACCEPTED_TERMS_VERSION: z.string().optional(),
  LA_BONNE_ALTERNANCE_ACCEPTED_TERMS_VERSION: z.string().optional(),
});

export type AppConfig = z.infer<typeof environmentSchema>;

export const loadConfig = (environment: NodeJS.ProcessEnv = process.env): AppConfig => {
  try {
    const credentials = readFranceTravailCredentials(environment);
    return environmentSchema.parse({ ...environment,
      FRANCE_TRAVAIL_CLIENT_ID: credentials.clientId || undefined,
      FRANCE_TRAVAIL_CLIENT_SECRET: credentials.clientSecret || undefined });
  } catch { throw new Error("Invalid application configuration"); }
};
