import { sql, type Kysely, type Selectable } from "kysely";
import { z } from "zod";
import type { DatabaseSchema } from "../../server/database.js";
import { lockGrouping } from "../grouping/grouping.js";
import { isSafeSourceListingIdentity } from "../source-ingestion/source-listing-identity.js";

const uuid = z.string().uuid();
export const correctionFieldSchema = z.enum([
  "title",
  "employerName",
  "description",
]);
export type CorrectionField = z.infer<typeof correctionFieldSchema>;
const correctionSchema = z
  .object({
    field: correctionFieldSchema,
    value: z.string().max(32_768).nullable(),
  })
  .strict()
  .refine(
    (value) =>
      value.field !== "title" ||
      (value.value !== null && value.value.trim().length > 0),
  )
  .refine(
    (value) =>
      value.field === "description" ||
      value.value === null ||
      value.value.length <= 512,
  )
  .refine((value) => value.value === null || !value.value.includes("\0"));
export const localChangeSchema = z
  .object({
    listingId: uuid,
    kind: z.enum(["hide", "correct"]),
    reason: z
      .string()
      .trim()
      .min(1)
      .max(500)
      .refine((value) => !value.includes("\0")),
    correction: correctionSchema.optional(),
  })
  .strict()
  .refine((value) => (value.kind === "correct") === Boolean(value.correction));
export type LocalChangeInput = z.infer<typeof localChangeSchema>;
export type LocalChange = {
  id: string;
  listingId: string | null;
  opportunityId: string | null;
  sourceKey: string | null;
  sourceListingId: string | null;
  kind: "hide" | "correct";
  correction: { field: CorrectionField; value: string | null } | null;
  reason: string;
  createdAt: string;
  clearedAt: string | null;
};

type StoredChange = Selectable<DatabaseSchema["local_override"]>;
const dto = (row: StoredChange): LocalChange => ({
  id: row.id,
  listingId: row.job_listing_id,
  opportunityId: row.opportunity_id,
  sourceKey: row.source_key,
  sourceListingId:
    row.source_key &&
    row.source_listing_id &&
    isSafeSourceListingIdentity(row.source_key, row.source_listing_id)
      ? row.source_listing_id
      : null,
  kind: row.kind === "hide" ? "hide" : "correct",
  correction: correctionSchema.safeParse(row.value).success
    ? correctionSchema.parse(row.value)
    : null,
  reason: row.reason,
  createdAt: row.created_at.toISOString(),
  clearedAt: row.cleared_at?.toISOString() ?? null,
});
const safeReason = (reason: string) =>
  reason.replace(
    /\b(?:password|client_secret|access_token|authorization)\s*[:=]\s*\S+/gi,
    "[redacted credential]",
  );

export async function listLocalChanges(
  database: Kysely<DatabaseSchema>,
  input: { cursor?: string; limit?: number } = {},
) {
  const limit = input.limit ?? 50;
  if (
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 50 ||
    (input.cursor && !uuid.safeParse(input.cursor).success)
  )
    throw new RangeError("Invalid local-change page");
  let query = database
    .selectFrom("local_override")
    .selectAll()
    .where("kind", "in", ["hide", "correct"]);
  if (input.cursor) query = query.where("id", ">", input.cursor);
  const rows = await query
    .orderBy("id")
    .limit(limit + 1)
    .execute();
  return {
    items: rows.slice(0, limit).map(dto),
    nextCursor: rows.length > limit ? rows[limit - 1].id : null,
  };
}

export async function activeLocalCorrections(
  database: Kysely<DatabaseSchema>,
  listingId: string,
): Promise<LocalChange[]> {
  const rows = await database
    .selectFrom("local_override")
    .selectAll()
    .where("job_listing_id", "=", listingId)
    .where("kind", "=", "correct")
    .where("cleared_at", "is", null)
    .where("created_at", "<=", new Date())
    .orderBy("created_at")
    .orderBy("id")
    .execute();
  return rows.map(dto).filter((value) => value.correction !== null);
}

export async function applyLocalChange(
  database: Kysely<DatabaseSchema>,
  input: LocalChangeInput,
): Promise<LocalChange> {
  const parsed = localChangeSchema.safeParse(input);
  if (!parsed.success)
    throw new RangeError(
      "A listing, supported correction and short reason are required",
    );
  const value = parsed.data;
  const at = new Date();
  return database.transaction().execute(async (tx) => {
    await lockGrouping(tx);
    const listing = await tx
      .selectFrom("job_listing")
      .selectAll()
      .where("id", "=", value.listingId)
      .forUpdate()
      .executeTakeFirst();
    if (
      !listing ||
      !["france-travail", "la-bonne-alternance"].includes(listing.source_key)
    )
      throw new RangeError("Choose a real Source listing");
    if (value.kind === "correct" && listing.original_values === null)
      throw new RangeError("Withdrawn Source facts cannot be corrected");
    const active = await tx
      .selectFrom("local_override")
      .selectAll()
      .where("job_listing_id", "=", listing.id)
      .where("kind", "=", value.kind)
      .where("cleared_at", "is", null)
      .forUpdate()
      .execute();
    const same = active.find(
      (row) =>
        value.kind === "hide" ||
        correctionSchema.safeParse(row.value).data?.field ===
          value.correction?.field,
    );
    if (
      same &&
      (value.kind === "hide" ||
        (JSON.stringify(same.value) === JSON.stringify(value.correction) &&
          same.reason === safeReason(value.reason)))
    )
      return dto(same);
    if (same) {
      await tx
        .updateTable("local_override")
        .set({ cleared_at: at })
        .where("id", "=", same.id)
        .execute();
      await tx
        .insertInto("change_log")
        .values({
          source_key: listing.source_key,
          job_listing_id: listing.id,
          opportunity_id: null,
          run_id: null,
          origin: "private_owner",
          action: "local-correction-replaced",
          override_id: same.id,
          created_at: at,
        })
        .execute();
    }
    const row = await tx
      .insertInto("local_override")
      .values({
        job_listing_id: listing.id,
        opportunity_id: null,
        kind: value.kind,
        value: value.correction ? JSON.stringify(value.correction) : null,
        reason: safeReason(value.reason),
        created_at: at,
        cleared_at: null,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    await tx
      .insertInto("change_log")
      .values({
        source_key: listing.source_key,
        job_listing_id: listing.id,
        opportunity_id: null,
        run_id: null,
        origin: "private_owner",
        action:
          value.kind === "hide"
            ? "listing-hidden-locally"
            : "listing-corrected-locally",
        override_id: row.id,
        created_at: at,
      })
      .execute();
    return dto(row);
  });
}

export async function reverseLocalChange(
  database: Kysely<DatabaseSchema>,
  id: string,
): Promise<LocalChange> {
  if (!uuid.safeParse(id).success) throw new RangeError("Invalid local change");
  return database.transaction().execute(async (tx) => {
    await lockGrouping(tx);
    const row = await tx
      .selectFrom("local_override")
      .selectAll()
      .where("id", "=", id)
      .where("kind", "in", ["hide", "correct"])
      .forUpdate()
      .executeTakeFirst();
    if (!row) throw new RangeError("Local change not found");
    if (row.cleared_at) return dto(row);
    const at = new Date();
    const root =
      row.opportunity_id &&
      row.kind === "hide" &&
      row.value &&
      typeof row.value === "object"
        ? (row.value as Record<string, unknown>).rootOverrideId
        : null;
    const targets =
      typeof root === "string" && uuid.safeParse(root).success
        ? await tx
            .selectFrom("local_override")
            .selectAll()
            .where("kind", "=", "hide")
            .where("opportunity_id", "is not", null)
            .where("cleared_at", "is", null)
            .where(sql<boolean>`value->>'rootOverrideId'=${root}`)
            .forUpdate()
            .execute()
        : [row];
    for (const target of targets) {
      await tx
        .updateTable("local_override")
        .set({ cleared_at: at })
        .where("id", "=", target.id)
        .execute();
      await tx
        .insertInto("change_log")
        .values({
          source_key: target.source_key,
          job_listing_id: target.job_listing_id,
          opportunity_id: target.opportunity_id,
          run_id: null,
          origin: "private_owner",
          action: "local-change-reversed",
          override_id: target.id,
          created_at: at,
        })
        .execute();
    }
    return dto({ ...row, cleared_at: at });
  });
}

export const createLocalChanges = (database: Kysely<DatabaseSchema>) => ({
  list: (input?: Parameters<typeof listLocalChanges>[1]) =>
    listLocalChanges(database, input),
  apply: (input: LocalChangeInput) => applyLocalChange(database, input),
  reverse: (id: string) => reverseLocalChange(database, id),
});
