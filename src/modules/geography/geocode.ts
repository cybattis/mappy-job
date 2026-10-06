import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { sql, type Kysely } from "kysely";
import { z } from "zod";
import {
  locationEvidenceHash,
  resolveLocationEvidence,
  type LocationEvidence,
} from "./resolve-location.js";
import {
  evaluateSourcePermission,
  type SourceRegistryEntry,
} from "../source-ingestion/permission.js";

const GEOCODER_URL = "https://data.geopf.fr/geocodage/search";
const VERSION = "ign-address-geography-v1";
const resultSchema = z
  .object({
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
    communeCode: z.string().regex(/^[0-9A-Z]{5}$/),
    precision: z.enum(["address", "street", "locality", "commune"]),
    providerId: z
      .string()
      .regex(/^[A-Za-z0-9_.:-]{1,128}$/)
      .nullable(),
    score: z.number().min(0).max(1),
  })
  .strict();
type GeocodeResult = z.infer<typeof resultSchema>;
class GeocodeFailure extends Error {
  constructor(
    readonly code: string,
    readonly retryable: boolean,
    readonly retryAfterSeconds = 0,
  ) {
    super(code);
  }
}

async function retrieve(
  fetcher: typeof fetch,
  evidence: LocationEvidence,
  signal?: AbortSignal,
): Promise<GeocodeResult> {
  const url = new URL(GEOCODER_URL);
  url.search = new URLSearchParams({
    index: "address",
    q: evidence.label!,
    limit: "2",
    autocomplete: "0",
    ...(evidence.communeCode ? { citycode: evidence.communeCode } : {}),
    ...(evidence.postalCode ? { postcode: evidence.postalCode } : {}),
  }).toString();
  let response: Response;
  try {
    response = await fetcher(url, {
      redirect: "manual",
      signal: AbortSignal.any([
        AbortSignal.timeout(10_000),
        ...(signal ? [signal] : []),
      ]),
      headers: { accept: "application/json" },
    });
  } catch {
    throw new GeocodeFailure("GEOCODER_NETWORK_OR_TIMEOUT", true);
  }
  if (
    response.redirected ||
    (response.url && response.url !== url.toString()) ||
    response.status !== 200
  ) {
    void response.body?.cancel().catch(() => {});
    const header = response.headers.get("retry-after");
    const seconds =
      header && /^\d+$/.test(header)
        ? Number(header)
        : header
          ? Math.max(0, Math.ceil((Date.parse(header) - Date.now()) / 1000))
          : 0;
    const retry = response.status === 429 || response.status >= 500;
    throw new GeocodeFailure(
      retry ? "GEOCODER_TEMPORARY_HTTP" : "GEOCODER_REQUEST_REJECTED",
      retry,
      Number.isFinite(seconds) ? seconds : 0,
    );
  }
  if (!response.body)
    throw new GeocodeFailure("GEOCODER_RESPONSE_INVALID", false);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > 512 * 1024)
        throw new GeocodeFailure("GEOCODER_RESPONSE_TOO_LARGE", false);
      chunks.push(next.value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    if (error instanceof GeocodeFailure) throw error;
    throw new GeocodeFailure("GEOCODER_NETWORK_OR_TIMEOUT", true);
  } finally {
    reader.releaseLock();
  }
  const featureSchema = z.object({
    geometry: z.object({
      type: z.literal("Point"),
      coordinates: z.tuple([
        z.number().finite().min(-180).max(180),
        z.number().finite().min(-90).max(90),
      ]),
    }),
    properties: z.object({
      citycode: z.string(),
      postcode: z.string().optional(),
      type: z.enum(["housenumber", "street", "locality", "municipality"]),
      score: z.number().min(0).max(1).optional(),
      _score: z.number().min(0).max(1).optional(),
      id: z.string().optional(),
    }),
  });
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const features = z
      .object({ features: z.array(featureSchema).max(2) })
      .parse(body).features;
    const ranked = features
      .map((feature) => ({
        ...feature,
        score: feature.properties.score ?? feature.properties._score ?? 0,
      }))
      .sort((a, b) => b.score - a.score);
    const best = ranked[0];
    // Scores choose between candidates; Location Precision comes from the
    // provider result type capped by explicit Source granularity, never score.
    if (
      !best ||
      best.score < 0.7 ||
      (ranked[1] && best.score - ranked[1].score < 0.1)
    )
      throw new GeocodeFailure("GEOCODER_AMBIGUOUS", false);
    if (evidence.postalCode && best.properties.postcode !== evidence.postalCode)
      throw new GeocodeFailure("GEOCODER_EVIDENCE_CONFLICT", false);
    const providerPrecision = (
      {
        housenumber: "address",
        street: "street",
        locality: "locality",
        municipality: "commune",
      } as const
    )[best.properties.type];
    const precisions = ["address", "street", "locality", "commune"] as const;
    const sourceIndex = precisions.indexOf(
      evidence.precision as (typeof precisions)[number],
    );
    const precision =
      precisions[Math.max(sourceIndex, precisions.indexOf(providerPrecision))];
    const providerId = /^[A-Za-z0-9_.:-]{1,128}$/.test(best.properties.id ?? "")
      ? best.properties.id!
      : null;
    return resultSchema.parse({
      latitude: best.geometry.coordinates[1],
      longitude: best.geometry.coordinates[0],
      communeCode: best.properties.citycode,
      precision,
      providerId,
      score: best.score,
    });
  } catch (error) {
    if (error instanceof GeocodeFailure) throw error;
    throw new GeocodeFailure("GEOCODER_RESPONSE_INVALID", false);
  }
}

export async function drainGeocodingQueue<DB>(
  database: Kysely<DB>,
  options: {
    fetch?: typeof fetch;
    limit?: number;
    sleep?: (ms: number) => Promise<void>;
    now?: () => Date;
    signal?: AbortSignal;
  } = {},
): Promise<{ processed: number; failed: number; deferred: number }> {
  const limit = options.limit ?? 100;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    throw new RangeError("Invalid geocoding batch bound");
  const now = options.now ?? (() => new Date());
  const sleep =
    options.sleep ??
    ((ms: number) => delay(ms, undefined, { signal: options.signal }));
  return database.connection().execute(async (reserved) => {
    const acquired = (
      await sql<{
        locked: boolean;
      }>`select pg_try_advisory_lock(73129,29) locked`.execute(reserved)
    ).rows[0].locked;
    const report = { processed: 0, failed: 0, deferred: 0 };
    if (!acquired) return report;
    try {
      for (let index = 0; index < limit; index++) {
        if (options.signal?.aborted) break;
        const row = (
          await sql<{
            claim_id: string;
            evidence_hash: string;
            reference_version: string;
            attempts: number;
            original_evidence: LocationEvidence;
            registry: SourceRegistryEntry;
          }>`
          select queue.*,claim.original_evidence,to_jsonb(registry) registry from geocoding_queue queue
          join location_claim claim on claim.id=queue.claim_id
          join job_listing listing on listing.id=claim.job_listing_id
          join source_registry registry on registry.source_key=listing.source_key
          where queue.state='pending' and queue.attempts<4 and queue.next_run_at<=${now()}
            and listing.lifecycle<>'withdrawn' order by queue.next_run_at,queue.claim_id limit 1`.execute(
            reserved,
          )
        ).rows[0];
        if (!row) break;
        if (evaluateSourcePermission(row.registry) !== "permitted") {
          await sql`update geocoding_queue set state='failed',last_error='GEOCODER_SOURCE_DENIED',updated_at=${now()}
            where claim_id=${row.claim_id}::uuid`.execute(reserved);
          report.failed++;
          continue;
        }
        try {
          const resolved = await resolveLocationEvidence<DB>(
            reserved,
            row.original_evidence,
          );
          if (
            !resolved.needsGeocoding ||
            resolved.evidenceHash !== row.evidence_hash ||
            resolved.referenceVersion !== row.reference_version
          )
            throw new GeocodeFailure("GEOCODER_STALE_EVIDENCE", false);
          const cacheKey = createHash("sha256")
            .update(
              JSON.stringify([
                row.evidence_hash,
                row.reference_version,
                VERSION,
              ]),
            )
            .digest("hex");
          const cached = (
            await sql<{
              result: unknown;
            }>`select result from geocoding_cache where cache_key=${cacheKey}
            and reference_version=${row.reference_version} and transformation_version=${VERSION}`.execute(
              reserved,
            )
          ).rows[0];
          let result: GeocodeResult;
          if (cached) result = resultSchema.parse(cached.result);
          else {
            result = await retrieve(
              options.fetch ?? fetch,
              row.original_evidence,
              options.signal,
            );
            await sleep(1000);
          }
          const commune = (
            await sql<{
              latitude: number;
              longitude: number;
              parent_code: string | null;
            }>`select latitude,longitude,parent_code from geography_commune
            where code=${result.communeCode}`.execute(reserved)
          ).rows[0];
          if (!commune)
            throw new GeocodeFailure("GEOCODER_OUTSIDE_TERRITORY", false);
          if (
            row.original_evidence.communeCode &&
            row.original_evidence.communeCode !== result.communeCode &&
            row.original_evidence.communeCode !== commune.parent_code
          )
            throw new GeocodeFailure("GEOCODER_EVIDENCE_CONFLICT", false);
          if (result.precision === "commune")
            result = {
              ...result,
              latitude: commune.latitude,
              longitude: commune.longitude,
            };
          await reserved.transaction().execute(async (tx) => {
            await sql`select pg_advisory_xact_lock(73129,33)`.execute(tx);
            const current = (
              await sql<{
                original_evidence: LocationEvidence;
                reference_version: string;
              }>`select original_evidence,reference_version
              from location_claim where id=${row.claim_id}::uuid for update`.execute(
                tx,
              )
            ).rows[0];
            const reference = (
              await sql<{
                version: string;
              }>`select version from geography_reference where singleton`.execute(
                tx,
              )
            ).rows[0];
            if (
              !current ||
              current.reference_version !== row.reference_version ||
              reference?.version !== row.reference_version ||
              locationEvidenceHash(current.original_evidence) !==
                row.evidence_hash
            )
              throw new GeocodeFailure("GEOCODER_STALE_EVIDENCE", false);
            await sql`insert into geocoding_cache(cache_key,reference_version,transformation_version,result,processed_at)
              values(${cacheKey},${row.reference_version},${VERSION},${JSON.stringify(result)}::jsonb,${now()})
              on conflict(cache_key) do nothing`.execute(tx);
            await sql`update location_claim set latitude=${result.latitude},longitude=${result.longitude},precision=${result.precision},
              commune_code=${result.communeCode},transformation_version=${VERSION} where id=${row.claim_id}::uuid`.execute(
              tx,
            );
            await sql`update geocoding_queue set state='completed',attempts=attempts+1,last_error=null,updated_at=${now()}
              where claim_id=${row.claim_id}::uuid`.execute(tx);
          });
          report.processed++;
        } catch (error) {
          if (options.signal?.aborted) break;
          const failure =
            error instanceof GeocodeFailure
              ? error
              : new GeocodeFailure("GEOCODER_VALIDATION_FAILED", false);
          const attempts = row.attempts + 1;
          const retry =
            failure.retryable &&
            attempts < 4 &&
            failure.retryAfterSeconds <= 86400;
          await sql`update geocoding_queue set state=${retry ? "pending" : "failed"},attempts=${attempts},
            last_error=${failure.retryAfterSeconds > 86400 ? "GEOCODER_RETRY_DELAY_UNSUPPORTED" : failure.code},
            next_run_at=${new Date(now().getTime() + Math.max(1000 * 2 ** attempts + Math.floor(Math.random() * 1000), Math.min(86400, failure.retryAfterSeconds) * 1000))},
            updated_at=${now()} where claim_id=${row.claim_id}::uuid`.execute(
            reserved,
          );
          if (retry) report.deferred++;
          else report.failed++;
          await sleep(1000);
        }
      }
      return report;
    } finally {
      await sql`select pg_advisory_unlock(73129,29)`.execute(reserved);
    }
  });
}

export async function geocodingStatus<DB>(database: Kysely<DB>) {
  return (
    await sql<{
      pending: number;
      failed: number;
      lastError: string | null;
    }>`select
    count(*) filter(where state='pending')::integer pending,count(*) filter(where state='failed')::integer failed,
    (select last_error from geocoding_queue where last_error is not null order by updated_at desc limit 1) as "lastError"
    from geocoding_queue`.execute(database)
  ).rows[0];
}
