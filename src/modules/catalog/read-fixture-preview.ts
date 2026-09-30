import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../../server/database.js";

export type FixturePreviewItem = {
  id: string;
  source: { key: "fixture"; name: string; attribution: string };
  title: string;
  employerName: string | null;
  location: string | null;
  publishedAt: string | null;
};

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

// Reject embedded contact details rather than carrying untrusted fixture text into the preview.
const safeText = (value: unknown): string | null => {
  if (typeof value !== "string" || value.length > 512 ||
    /\/\/[a-z0-9]|\b[a-z0-9.-]+\.[a-z]{2,}(?:\/|\b)|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b|\+?\d[\d\s().-]{7,}\d/i.test(value)) return null;
  return value;
};

export const createFixturePreview = (db: Kysely<DatabaseSchema>) => ({
  async list(input: { limit?: number } = {}): Promise<{ items: FixturePreviewItem[] }> {
    const limit = input.limit ?? 20;
    if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw new RangeError("Invalid fixture preview limit");
    const rows = await db.selectFrom("job_listing as j")
      .innerJoin("source_registry as s", "s.source_key", "j.source_key")
      .innerJoin("source_sync_state as sync", "sync.source_key", "j.source_key")
      .innerJoin("ingestion_run as run", "run.id", "j.last_run_id")
      .select(["j.id", "j.original_values", "j.published_at", "s.display_name", "s.attribution"])
      .where("j.source_key", "=", "fixture")
      .where("s.permission_status", "=", "offline-fixture")
      .where("j.lifecycle", "=", "suppressed")
      .where("run.status", "=", "completed")
      .where("j.suppression_reason", "is not", null)
      .where(sql<boolean>`sync.last_complete_at between now() - interval '24 hours' and now()`)
      .where(sql<boolean>`j.last_observed_at between now() - interval '24 hours' and now()`)
      .where(sql<boolean>`(j.expires_at is null or j.expires_at > now())`)
      .orderBy("j.id", "asc").limit(limit).execute();
    const items: FixturePreviewItem[] = rows.map((row) => {
      const values = record(row.original_values);
      const location = record(values.location);
      return {
        id: row.id,
        source: { key: "fixture", name: safeText(row.display_name) ?? "Offline fixture",
          attribution: safeText(row.attribution) ?? "Synthetic fixture" },
        title: safeText(values.title) ?? "[Title unavailable]",
        employerName: safeText(values.employerName),
        location: safeText(location.label),
        publishedAt: row.published_at?.toISOString() ?? null,
      };
    });
    return { items };
  },
});
export type FixturePreview = ReturnType<typeof createFixturePreview>;
