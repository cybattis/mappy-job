import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { sql, type Kysely } from "kysely";
import { z } from "zod";

const code = z.string().regex(/^[0-9A-Z]{2,5}$/);
const communeSchema = z
  .object({
    code,
    name: z.string().min(1).max(512),
    parentCode: code.nullable(),
    departmentCode: code,
    regionCode: code,
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
    pointMethod: z.enum(["ign-chef-lieu", "ign-polygon-point-on-surface"]),
  })
  .strict();
const payloadSchema = z
  .object({
    communes: z.array(communeSchema).min(1).max(50_000),
    postalPairs: z
      .array(z.tuple([code, z.string().regex(/^[0-9]{5}$/)]))
      .max(100_000),
    departments: z
      .array(z.object({ code, name: z.string(), regionCode: code }).strict())
      .max(200),
    regions: z.array(z.object({ code, name: z.string() }).strict()).max(50),
  })
  .strict();
const manifestSchema = z
  .object({
    version: z.string().min(1).max(128),
    transformationVersion: z.literal("geography-v1"),
    payloadSha256: z.string().regex(/^[0-9a-f]{64}$/),
    communes: z.number().int(),
    postalPairs: z.number().int(),
    overseas: z.record(z.string(), z.number().int()),
  })
  .passthrough();
export type GeographyReference = {
  payload: z.infer<typeof payloadSchema>;
  manifest: z.infer<typeof manifestSchema>;
};

export async function readPinnedGeographyReference(): Promise<GeographyReference> {
  const [compressed, metadata] = await Promise.all([
    readFile(join(import.meta.dirname, "data/france-2026.json.gz")),
    readFile(join(import.meta.dirname, "data/manifest.json")),
  ]);
  const manifest = manifestSchema.parse(JSON.parse(metadata.toString("utf8")));
  const bytes = gunzipSync(compressed, { maxOutputLength: 16 * 1024 * 1024 });
  if (
    createHash("sha256").update(bytes).digest("hex") !== manifest.payloadSha256
  )
    throw new Error("Geography reference checksum mismatch");
  const payload = payloadSchema.parse(JSON.parse(bytes.toString("utf8")));
  const identities = new Set(payload.communes.map((row) => row.code));
  if (
    identities.size !== payload.communes.length ||
    payload.communes.length !== manifest.communes ||
    payload.postalPairs.length !== manifest.postalPairs ||
    payload.postalPairs.some(([identity]) => !identities.has(identity))
  )
    throw new Error("Geography reference coverage mismatch");
  for (const [prefix, expected] of Object.entries(manifest.overseas)) {
    if (
      payload.communes.filter((row) => row.code.startsWith(prefix)).length !==
      expected
    )
      throw new Error("Geography overseas coverage mismatch");
  }
  return { payload, manifest };
}

// Caller owns the transaction and reprocessing of existing claims. Source facts
// are never part of this reference import. JSON contains only public references.
export async function importGeographyReference<DB>(
  database: Kysely<DB>,
  reference: GeographyReference,
): Promise<void> {
  const { payload, manifest } = reference;
  await sql`delete from geography_postal; delete from geography_commune;
    delete from geography_department; delete from geography_region;`.execute(
    database,
  );
  await sql`insert into geography_commune
    (code,name,parent_code,department_code,region_code,latitude,longitude,reference_version,point_method)
    select code,name,"parentCode","departmentCode","regionCode",latitude,longitude,${manifest.version},"pointMethod"
    from jsonb_to_recordset(${JSON.stringify(payload.communes)}::jsonb)
      as item(code text,name text,"parentCode" text,"departmentCode" text,"regionCode" text,latitude double precision,
        longitude double precision,"pointMethod" text)`.execute(database);
  await sql`insert into geography_postal(commune_code,postal_code)
    select pair->>0,pair->>1 from jsonb_array_elements(${JSON.stringify(payload.postalPairs)}::jsonb) pair`.execute(
    database,
  );
  await sql`insert into geography_department(code,name,region_code)
    select code,name,"regionCode" from jsonb_to_recordset(${JSON.stringify(payload.departments)}::jsonb)
      as item(code text,name text,"regionCode" text)`.execute(database);
  await sql`insert into geography_region(code,name)
    select code,name from jsonb_to_recordset(${JSON.stringify(payload.regions)}::jsonb) as item(code text,name text)`.execute(
    database,
  );
  await sql`insert into geography_reference(singleton,version,manifest,imported_at)
    values(true,${manifest.version},${JSON.stringify(manifest)}::jsonb,now())
    on conflict(singleton) do update set version=excluded.version,manifest=excluded.manifest,imported_at=excluded.imported_at`.execute(
    database,
  );
}
