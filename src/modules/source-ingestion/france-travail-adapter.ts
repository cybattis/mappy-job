import { franceTravailListingUrl } from "./france-travail-policy.js";
import { mapFranceTravailDetails } from "./france-travail-details.js";
import { collectExhaustiveFranceTravail } from "./france-travail-exhaustive.js";
import type { CollectionEvent, CollectionRequest, Diagnostic, ListingValues, Observation, SourceAdapter } from "./adapter.js";

export const FRANCE_TRAVAIL_PARTITION = "single-bounded-partition";

// Transport supplies already sanitized, untrusted search responses; this module has no HTTP client.
export type FranceTravailPage = {
  status: number;
  contentRange: string | null;
  body?: unknown;
};
export type FranceTravailSearch = {
  range?: string;
  minCreationDate?: string;
  maxCreationDate?: string;
  origineOffre?: "1" | "2";
  codeROME?: string;
  typeContrat?: string;
};
export type FranceTravailTransport = ((
  range: string, signal?: AbortSignal
) => Promise<FranceTravailPage>) & {
  drainDiagnostics?: () => Diagnostic[];
  search?: (parameters: FranceTravailSearch, signal?: AbortSignal) => Promise<FranceTravailPage>;
  detail?: (id: string, signal?: AbortSignal) => Promise<FranceTravailPage>;
  references?: (kind: "metiers" | "typesContrats", signal?: AbortSignal) => Promise<unknown>;
};
export type FranceTravailExhaustiveOptions = {
  previousIds: () => AsyncIterable<string>;
  scope?: "complete" | "incremental";
  creationWindow?: { from: string; to: string; endExclusive?: true };
};

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown, limit: number): string | null =>
  typeof value === "string" && value.length <= limit && !/[\u0000-\u001f\u007f]/.test(value)
    ? value : null;
const multilineText = (value: unknown, limit: number): string | null =>
  typeof value === "string" && value.length <= limit && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value) ? value : null;
const date = (value: unknown): string | null => {
  const candidate = text(value, 128);
  return candidate && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|[+-]\d\d:\d\d)$/.test(candidate) &&
    Number.isFinite(Date.parse(candidate)) ? candidate : null;
};
const coordinate = (value: unknown, limit: number): number | null =>
  typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= limit ? value : null;

export function franceTravailObservation(value: unknown): Observation {
  const row = object(value) ? value : {};
  const id = text(row.id, 512);
  const sourceListingId = id && id.trim() !== "" ? id : null;
  if (!sourceListingId) return { kind: "rejected", sourceListingId: null, code: "invalid-record" };
  const title = text(row.intitule, 512);
  if (!title?.trim()) return { kind: "rejected", sourceListingId, code: "missing-required-field" };
  const place = object(row.lieuTravail) ? row.lieuTravail : {};
  const latitude = coordinate(place.latitude, 90);
  const longitude = coordinate(place.longitude, 180);
  const contact = object(row.contact) ? row.contact : {};
  const enterprise = object(row.entreprise) ? row.entreprise : {};
  const origin = object(row.origineOffre) ? row.origineOffre : {};
  const partners = Array.isArray(origin.partenaires) ? origin.partenaires : [];
  const firstPartner = object(partners[0]) ? partners[0] : {};
  const partnerName = origin.origine === "2" ? text(firstPartner.nom, 512) : null;
  const originUrl = franceTravailListingUrl(origin.urlOrigine, sourceListingId);
  const url = franceTravailListingUrl(contact.urlPostulation, sourceListingId) ?? franceTravailListingUrl(contact.courriel, sourceListingId) ?? originUrl;
  const originalUrl = originUrl ?? url;
  const values: ListingValues = {
    details: mapFranceTravailDetails(row),
    title, description: multilineText(row.description, 32_768), employerName: text(enterprise.nom, 512),
    publishedAt: date(row.dateCreation), updatedAt: date(row.dateActualisation), expiresAt: null,
    originalUrl, applicationUrls: url ? [url] : [],
    contractCode: text(row.typeContrat, 128),
    occupationCodes: text(row.romeCode, 128) ? [text(row.romeCode, 128)!] : [],
    workLocationMode: "unspecified",
    location: {
      label: text(place.libelle, 512), communeCode: text(place.commune, 64),
      postalCode: text(place.codePostal, 64),
      latitude: latitude !== null && longitude !== null ? latitude : null,
      longitude: latitude !== null && longitude !== null ? longitude : null,
      precision: text(place.commune, 64) ? "commune" : text(place.codePostal, 64) ? "postal-ambiguous" : "unknown",
    },
    upstreamPublisher: partnerName ? { name: partnerName, listingId: null } : null,
  };
  return { kind: "listing", sourceListingId, values };
}

export class FranceTravailAdapter implements SourceAdapter {
  readonly sourceKey = "france-travail";
  constructor(private readonly transport: FranceTravailTransport, private readonly exhaustive?: FranceTravailExhaustiveOptions) {}

  async *collect(request: CollectionRequest): AsyncIterable<CollectionEvent> {
    const drain = (): CollectionEvent[] => (this.transport.drainDiagnostics?.() ?? []).map(diagnostic => ({ kind: "diagnostic", diagnostic }));
    try {
      for await (const event of this.collectEvents(request)) {
        yield* drain();
        yield event;
      }
    } catch (error) {
      yield* drain();
      throw error;
    }
    yield* drain();
  }
  private async *collectEvents(request: CollectionRequest): AsyncIterable<CollectionEvent> {
    if (this.exhaustive) {
      yield* collectExhaustiveFranceTravail(this.transport, this.exhaustive, request);
      return;
    }
    let observedCount = 0;
    let consistent = true;
    let total: number | null = null;
    let next = 0;
    const ids = new Set<string>();
    // No snapshot/full-view proof or exhaustive partition plan: never claim Source-wide completeness.
    while (next === 0 || (total !== null && next < total && next <= 3000)) {
      request.signal?.throwIfAborted();
      const end = Math.min(next + 149, 3149, total === null ? 3149 : total - 1);
      let page: FranceTravailPage;
      try {
        page = await this.transport(`${next}-${end}`, request.signal);
      } catch {
        request.signal?.throwIfAborted();
        consistent = false;
        yield { kind: "diagnostic", diagnostic: { code: "retrieval-failed", attempt: 1 } };
        break;
      }
      request.signal?.throwIfAborted();
      if (next === 0 && page?.status === 204 && (page.contentRange == null || page.contentRange === "*/0") && page.body == null) {
        total = 0;
        break;
      }
      const match = page && (page.status === 200 || page.status === 206) &&
        /^offres (0|[1-9]\d*)-(0|[1-9]\d*)\/(0|[1-9]\d*)$/.exec(page.contentRange ?? "");
      if (!match || !object(page.body) || !Array.isArray(page.body.resultats)) {
        consistent = false;
        yield { kind: "diagnostic", diagnostic: { code: "retrieval-failed", attempt: 1 } };
        break;
      }
      const [, firstText, lastText, totalText] = match;
      const first = Number(firstText);
      const last = Number(lastText);
      const reportedTotal = Number(totalText);
      const rows: unknown[] = page.body.resultats;
      if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) ||
        !Number.isSafeInteger(reportedTotal) || first !== next || last > end ||
        last < first || reportedTotal <= last || (total !== null && reportedTotal !== total) ||
        rows.length !== last - first + 1 || last !== Math.min(end, reportedTotal - 1)) {
        consistent = false;
        yield { kind: "diagnostic", diagnostic: { code: "retrieval-failed", attempt: 1 } };
        break;
      }
      total = reportedTotal;
      for (const row of rows) {
        request.signal?.throwIfAborted();
        const mapped = franceTravailObservation(row);
        if (mapped.kind === "rejected") consistent = false;
        if (mapped.sourceListingId !== null) {
          if (ids.has(mapped.sourceListingId)) consistent = false;
          ids.add(mapped.sourceListingId);
        }
        observedCount++;
        yield { kind: "observation", observation: mapped };
      }
      next = last + 1;
      if (next >= 3150) break;
    }
    request.signal?.throwIfAborted();
    const partitionCovered = consistent && total !== null && total <= 3150 && next === total;
    yield { kind: "manifest", manifest: {
      scope: "incremental", complete: false,
      expectedPartitions: [FRANCE_TRAVAIL_PARTITION],
      completedPartitions: partitionCovered ? [FRANCE_TRAVAIL_PARTITION] : [],
      observedCount, sourceUpdatedAt: null, proposedCheckpoint: request.checkpoint,
    } };
  }
}
