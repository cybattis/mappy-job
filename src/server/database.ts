import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";

export type DatabaseSchema = {
  source_registry: {
    source_key: string;
    display_name: string;
    permission_status: string;
    terms_version: string;
    cadence: string;
    retention_policy: string;
    attribution: string;
    allowed_operations: string;
    permitted_domains: string;
  };
};

export const createDatabase = (connectionString: string) => new Kysely<DatabaseSchema>({
  dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString, max: 10 }) }),
});
