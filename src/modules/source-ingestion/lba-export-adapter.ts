import type { CollectionEvent, CollectionRequest, ListingValues, Observation, SourceAdapter } from "./adapter.js";
import { VerifiedJsonArrayStream } from "./parse-json-array.js";

// Trusted injected transport attests response origin and metadata; no production transport exists.
// This does not establish publisher nationwide completeness or authorization by itself.
// Expiring download URLs never enter collection events or provenance.
export interface LbaExportProvenance {
  readonly endpoint: "official-jobs-export";
  readonly response: {
    readonly status: 200;
    readonly contentType: "application/json";
    readonly contentEncoding: "identity";
    readonly declaredContentLength: number;
    readonly body: VerifiedJsonArrayStream;
  };
}
export type LbaExport = { lastUpdate: unknown; records: unknown; provenance?: LbaExportProvenance };
export type LbaExportTransport = (signal?: AbortSignal) => Promise<LbaExport>;
export const LBA_EXPORT_MAX_RECORDS = 250_000;
const PARTITION = "daily-export";
const RECRUITER_LABEL = "recruteurs_lba";
const MAX_RESPONSE_BYTES = 256 * 1024 * 1024;
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown, limit = 512): string | null =>
  typeof value === "string" && value.length > 0 && value.length <= limit && value.trim() === value &&
  !/[\u0000-\u001f\u007f]/.test(value) ? value : null;
const optional = (value: unknown, limit = 512): string | null =>
  typeof value === "string" && value.length <= limit && !/[\u0000-\u001f\u007f]/.test(value) ? value : null;
const timestamp = (value: unknown): string | null => {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value)) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  const parsed = new Date(ms);
  return parsed.getUTCFullYear() === Number(value.slice(0, 4)) &&
    parsed.getUTCMonth() + 1 === Number(value.slice(5, 7)) && parsed.getUTCDate() === Number(value.slice(8, 10)) &&
    parsed.getUTCHours() === Number(value.slice(11, 13)) && parsed.getUTCMinutes() === Number(value.slice(14, 16)) &&
    parsed.getUTCSeconds() === Number(value.slice(17, 19)) ? parsed.toISOString() : null;
};
const safeUrl = (value: unknown): string | null => {
  if (typeof value !== "string" || value.length > 2048 || /[\s\\\u0000-\u001f\u007f]/.test(value) || value.includes("#")) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port && !url.search &&
      /^[a-z0-9.-]+$/i.test(url.hostname) && url.hostname.includes(".") &&
      url.origin + url.pathname === value ? value : null;
  } catch { return null; }
};

function mapListing(record: Record<string, unknown>, id: string, label: string, partnerJobId: string): Observation {
  const offer = object(record.offer) ? record.offer : {};
  const title = text(offer.title);
  if (!title) return { kind: "rejected", sourceListingId: id, code: "missing-required-field" };
  if (offer.status !== "Active") return { kind: "rejected", sourceListingId: id, code: "unsupported-value" };
  const workplace = object(record.workplace) ? record.workplace : {};
  const location = object(workplace.location) ? workplace.location : {};
  const geopoint = object(location.geopoint) ? location.geopoint : {};
  const coordinates = geopoint.coordinates;
  const pair = Array.isArray(coordinates) && coordinates.length === 2 &&
    typeof coordinates[0] === "number" && typeof coordinates[1] === "number" &&
    Number.isFinite(coordinates[0]) && Number.isFinite(coordinates[1]) &&
    Math.abs(coordinates[0]) <= 180 && Math.abs(coordinates[1]) <= 90 ? coordinates : null;
  const contract = object(record.contract) ? record.contract : {};
  const apply = object(record.apply) ? record.apply : {};
  const publication = object(offer.publication) ? offer.publication : {};
  const codes = offer.rome_codes;
  if (codes !== undefined && (!Array.isArray(codes) || codes.length > 64 ||
    codes.some((code) => !text(code, 128)))) return { kind: "rejected", sourceListingId: id, code: "invalid-record" };
  const types = contract.type;
  if (types !== undefined && (!Array.isArray(types) || types.length > 8 ||
    types.some((type) => !text(type, 128)))) return { kind: "rejected", sourceListingId: id, code: "invalid-record" };
  const application = safeUrl(apply.url);
  const values: ListingValues = {
    title, description: null, employerName: optional(workplace.name),
    publishedAt: timestamp(publication.creation), updatedAt: null, expiresAt: timestamp(publication.expiration),
    originalUrl: null, applicationUrls: application ? [application] : [],
    contractCode: Array.isArray(types) && types.length === 1 ? types[0] as string : null,
    occupationCodes: Array.isArray(codes) ? codes as string[] : [],
    workLocationMode: contract.remote === "remote" ? "fully-remote" :
      contract.remote === "hybrid" ? "hybrid" : contract.remote === "onsite" ? "on-site" : "unspecified",
    location: { label: null, communeCode: null, postalCode: null,
      longitude: pair ? pair[0] : null, latitude: pair ? pair[1] : null, precision: pair ? "point" : "unknown" },
    upstreamPublisher: { name: label, listingId: partnerJobId },
  };
  return { kind: "listing", sourceListingId: id, values };
}

export class LbaExportAdapter implements SourceAdapter {
  readonly sourceKey = "la-bonne-alternance";
  constructor(private readonly transport: LbaExportTransport,
    private readonly now: () => Date = () => new Date()) {}

  async *collect(request: CollectionRequest): AsyncIterable<CollectionEvent> {
    request.signal?.throwIfAborted();
    let data: LbaExport;
    try { data = await this.transport(request.signal); }
    catch {
      request.signal?.throwIfAborted();
      yield { kind: "diagnostic", diagnostic: { code: "retrieval-failed", attempt: 1 } };
      yield { kind: "manifest", manifest: {
        scope: "complete", complete: false, expectedPartitions: [PARTITION], completedPartitions: [],
        observedCount: 0, sourceUpdatedAt: null, proposedCheckpoint: request.checkpoint,
      } };
      return;
    }
    request.signal?.throwIfAborted();
    const records = data?.records;
    const streamed = records instanceof VerifiedJsonArrayStream &&
      (!request.signal || records.signal === request.signal);
    const response = object(data?.provenance) && object(data.provenance.response) ? data.provenance.response : null;
    const attested = streamed && data.provenance?.endpoint === "official-jobs-export" &&
      response?.status === 200 && response.contentType === "application/json" &&
      response.contentEncoding === "identity" && response.body === records &&
      Number.isSafeInteger(response.declaredContentLength) &&
      (response.declaredContentLength as number) >= 0 &&
      (response.declaredContentLength as number) <= MAX_RESPONSE_BYTES &&
      response.declaredContentLength === records.expectedContentLength;
    const bounded = Array.isArray(records) ? records.length <= LBA_EXPORT_MAX_RECORDS : streamed;
    const updatedAt = timestamp(data?.lastUpdate);
    const previous = request.checkpoint === null ? null : timestamp(request.checkpoint);
    const ageMs = updatedAt === null ? NaN : this.now().getTime() - Date.parse(updatedAt);
    let complete = attested && updatedAt !== null && ageMs >= -5 * 60_000 && ageMs <= 36 * 60 * 60_000 &&
      (request.checkpoint === null || previous !== null && Date.parse(updatedAt) >= Date.parse(previous));
    let observedCount = 0;
    let rawCount = 0;
    const seen = new Set<string>();
    if (bounded) try {
      for await (const record of records as unknown[] | VerifiedJsonArrayStream) {
        request.signal?.throwIfAborted();
        if (++rawCount > LBA_EXPORT_MAX_RECORDS) { complete = false; break; }
        const identifier = object(record) && object(record.identifier) ? record.identifier : null;
        const label = identifier ? text(identifier.partner_label) : null;
        if (label === RECRUITER_LABEL) continue;
        const jobId = identifier ? text(identifier.partner_job_id) : null;
        const candidate = label && jobId ? JSON.stringify([label, jobId]) : null;
        const id = candidate !== null && candidate.length <= 512 ? candidate : null;
        if (id === null || seen.has(id)) complete = false;
        if (id !== null) seen.add(id);
        const observation: Observation = id === null ?
          { kind: "rejected", sourceListingId: null, code: "invalid-record" } :
          object(record) ? mapListing(record, id, label!, jobId!) :
          { kind: "rejected", sourceListingId: id, code: "invalid-record" };
        if (observation.kind === "rejected") complete = false;
        observedCount++;
        yield { kind: "observation", observation };
      }
    } catch {
      request.signal?.throwIfAborted();
      complete = false;
      yield { kind: "diagnostic", diagnostic: { code: "retrieval-failed", attempt: 1 } };
    }
    request.signal?.throwIfAborted();
    if (streamed && records instanceof VerifiedJsonArrayStream && !records.complete) complete = false;
    yield { kind: "manifest", manifest: {
      scope: "complete", complete, expectedPartitions: [PARTITION], completedPartitions: complete ? [PARTITION] : [],
      observedCount, sourceUpdatedAt: updatedAt, proposedCheckpoint: complete ? updatedAt : request.checkpoint,
    } };
  }
}
