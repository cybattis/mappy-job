import { createHash } from "node:crypto";
import { sql, type Kysely } from "kysely";
import { z } from "zod";

const precisionSchema = z.enum([
  "point",
  "address",
  "street",
  "locality",
  "commune",
  "postal-ambiguous",
  "department",
  "region",
  "unknown",
]);
const evidenceSchema = z
  .object({
    label: z.string().max(512).nullable().optional(),
    communeCode: z.string().max(64).nullable().optional(),
    postalCode: z.string().max(64).nullable().optional(),
    latitude: z.number().finite().min(-90).max(90).nullable().optional(),
    longitude: z.number().finite().min(-180).max(180).nullable().optional(),
    precision: precisionSchema,
  })
  .strict();
export type LocationEvidence = z.infer<typeof evidenceSchema>;
export type ResolvedLocation = {
  latitude: number | null;
  longitude: number | null;
  precision: LocationEvidence["precision"];
  communeCode: string | null;
  referenceVersion: string;
  transformationVersion: "geography-v1";
  evidenceHash: string;
  needsGeocoding: boolean;
};
type Commune = { code: string; latitude: number; longitude: number };
export const locationEvidenceHash = (evidence: LocationEvidence) =>
  createHash("sha256")
    .update(
      JSON.stringify([
        evidence.label ?? null,
        evidence.communeCode ?? null,
        evidence.postalCode ?? null,
        evidence.latitude ?? null,
        evidence.longitude ?? null,
        evidence.precision,
      ]),
    )
    .digest("hex");

export async function resolveLocationEvidence<DB>(
  database: Kysely<DB>,
  value: unknown,
): Promise<ResolvedLocation> {
  const parsed = evidenceSchema.safeParse(value);
  if (!parsed.success) throw new Error("Invalid approved location evidence");
  const evidence = parsed.data;
  const reference = (
    await sql<{
      version: string;
    }>`select version from geography_reference where singleton`.execute(
      database,
    )
  ).rows[0];
  if (!reference) throw new Error("Geography reference unavailable");
  const result: ResolvedLocation = {
    latitude: null,
    longitude: null,
    precision: evidence.precision,
    communeCode: null,
    referenceVersion: reference.version,
    transformationVersion: "geography-v1",
    evidenceHash: locationEvidenceHash(evidence),
    needsGeocoding: false,
  };
  let communes: Commune[] = [];
  if (evidence.communeCode) {
    communes = (
      await sql<Commune>`select code,latitude,longitude from geography_commune
      where code=${evidence.communeCode} and (${evidence.postalCode ?? null}::text is null or exists (
        select 1 from geography_postal where postal_code=${evidence.postalCode ?? null} and (commune_code=code or commune_code in (
          select child.code from geography_commune child where child.parent_code=geography_commune.code))))`.execute(
        database,
      )
    ).rows;
  } else if (evidence.postalCode) {
    communes = (
      await sql<Commune>`select code,latitude,longitude from geography_commune
      join geography_postal on commune_code=code where postal_code=${evidence.postalCode}`.execute(
        database,
      )
    ).rows;
  }
  if (communes.length === 1) result.communeCode = communes[0].code;
  const sourcePoint = evidence.latitude != null && evidence.longitude != null;
  if (
    sourcePoint &&
    ["point", "address", "street", "locality"].includes(evidence.precision)
  ) {
    result.latitude = evidence.latitude!;
    result.longitude = evidence.longitude!;
    return result;
  }
  // An ambiguous or contradictory pair cannot create a representative point.
  // Explicit Source workplace coordinates above remain Source evidence.
  if ((evidence.communeCode || evidence.postalCode) && communes.length !== 1) {
    result.precision = evidence.postalCode ? "postal-ambiguous" : "unknown";
    return result;
  }
  if (
    evidence.precision === "commune" ||
    (evidence.precision === "postal-ambiguous" && communes.length === 1) ||
    (evidence.precision === "unknown" && communes.length === 1)
  ) {
    if (communes.length === 1) {
      result.latitude = communes[0].latitude;
      result.longitude = communes[0].longitude;
      result.precision = "commune";
    } else result.precision = "unknown";
    return result;
  }
  if (["address", "street", "locality"].includes(evidence.precision)) {
    result.needsGeocoding = Boolean(evidence.label?.trim());
    result.precision = "unknown";
  }
  // Department, region and unknown free text remain broad. No employer address,
  // guessed coordinates, or name-only commune matching enters this boundary.
  return result;
}

export async function writeResolvedLocationClaim<DB>(
  database: Kysely<DB>,
  listingId: string,
  evidence: unknown,
  ordinal = 0,
): Promise<string> {
  const resolved = await resolveLocationEvidence(database, evidence);
  const { rows } = await sql<{ id: string }>`insert into location_claim
    (job_listing_id,ordinal,original_evidence,latitude,longitude,precision,commune_code,reference_version,transformation_version)
    values(${listingId}::uuid,${ordinal},${JSON.stringify(evidence)}::jsonb,${resolved.latitude},${resolved.longitude},
      ${resolved.precision},${resolved.communeCode},${resolved.referenceVersion},${resolved.transformationVersion}) returning id`.execute(
    database,
  );
  if (resolved.needsGeocoding)
    await sql`insert into geocoding_queue(claim_id,evidence_hash,reference_version)
    values(${rows[0].id}::uuid,${resolved.evidenceHash},${resolved.referenceVersion})`.execute(
      database,
    );
  return rows[0].id;
}

export async function listSearchAnchors<DB>(
  database: Kysely<DB>,
  query: string,
) {
  if (query.length > 100) throw new RangeError("Invalid Search Anchor query");
  const pattern = `%${query.trim().replace(/[\\%_]/g, "\\$&")}%`;
  if (!query.trim()) return [];
  return (
    await sql<{
      communeCode: string;
      postalCode: string;
      name: string;
      latitude: number;
      longitude: number;
    }>`
    select code as "communeCode",postal_code as "postalCode",name,latitude,longitude
    from geography_commune join geography_postal on commune_code=code
    where code=${query.trim()} or postal_code=${query.trim()} or unaccent(lower(name)) like unaccent(lower(${pattern}))
    order by case when postal_code=${query.trim()} or code=${query.trim()} then 0 else 1 end,name,code,postal_code limit 20`.execute(
      database,
    )
  ).rows;
}

export async function rebuildLocationClaims<DB>(
  database: Kysely<DB>,
): Promise<number> {
  let cursor: string | null = null;
  let count = 0;
  while (true) {
    const rows: { id: string; original_evidence: unknown }[] = (
      await sql<{
        id: string;
        original_evidence: unknown;
      }>`select id,original_evidence from location_claim
      where (${cursor}::uuid is null or id>${cursor}::uuid) order by id limit 500`.execute(
        database,
      )
    ).rows;
    if (!rows.length) return count;
    for (const row of rows) {
      const resolved = await resolveLocationEvidence(
        database,
        row.original_evidence,
      );
      await sql`delete from geocoding_queue where claim_id=${row.id}::uuid`.execute(
        database,
      );
      await sql`update location_claim set latitude=${resolved.latitude},longitude=${resolved.longitude},precision=${resolved.precision},
        commune_code=${resolved.communeCode},reference_version=${resolved.referenceVersion},transformation_version=${resolved.transformationVersion}
        where id=${row.id}::uuid`.execute(database);
      if (resolved.needsGeocoding)
        await sql`insert into geocoding_queue(claim_id,evidence_hash,reference_version)
        values(${row.id}::uuid,${resolved.evidenceHash},${resolved.referenceVersion})`.execute(
          database,
        );
      count++;
    }
    cursor = rows.at(-1)!.id;
  }
}
