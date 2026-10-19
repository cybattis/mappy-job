import { FranceTravailIndex } from "./france-travail-index.js";
import { createHash } from "node:crypto";
import { AdapterFailure, type CoverageFailureDetails, type CollectionEvent, type CollectionRequest } from "./adapter.js";
import { franceTravailObservation, type FranceTravailExhaustiveOptions, type FranceTravailPage, type FranceTravailSearch, type FranceTravailTransport } from "./france-travail-adapter.js";

export const FRANCE_TRAVAIL_NATIONWIDE_PARTITION = "nationwide-exhaustive";
const MIN_DATE = "0001-01-01T00:00:00Z";
const MAX_DATE = "9999-12-31T23:59:59Z";
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const fail = (
  check: CoverageFailureDetails["check"],
  expected?: number,
  observed?: number,
): never => {
  const safeCount = (value: number | undefined) =>
    value !== undefined &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= 100_000_000;
  const error = new AdapterFailure("coverage-incomplete", undefined, {
    check,
    ...(safeCount(expected) ? { expected } : {}),
    ...(safeCount(observed) ? { observed } : {}),
  });
  error.message = "FRANCE_TRAVAIL_INCOMPLETE_COLLECTION";
  throw error;
};
const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (object(value)) return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  return JSON.stringify(value);
};
type RecordEvidence = { row: unknown; hash: string };
type Records = Map<string, RecordEvidence>;
type SearchResult = { total: number; rows: Records; next: number; unidentified: number };
function parse(page: FranceTravailPage, range = "0-149", allowLengthDifference = false): SearchResult {
  const [requestedFirst, requestedLast] = range.split("-").map(Number);
  if (requestedFirst === 0 && page.status === 204 && (page.contentRange == null || page.contentRange === "*/0") && page.body == null) return { total: 0, rows: new Map(), next: 0, unidentified: 0 };
  const match = /^offres (0|[1-9]\d*)-(0|[1-9]\d*)\/(0|[1-9]\d*)$/.exec(page.contentRange ?? "");
  if (!match || !object(page.body) || !Array.isArray(page.body.resultats)) return fail("page-format");
  const first = Number(match[1]), last = Number(match[2]), total = Number(match[3]);
  if (!Number.isSafeInteger(total) || total < 1 || total > 2_000_000 || first !== requestedFirst ||
      last !== Math.min(requestedLast, total - 1) || last < first) return fail("page-range");
  if (page.status !== 200 && page.status !== 206) return fail("page-format");
  if (page.body.resultats.length !== last - first + 1 &&
      !(allowLengthDifference && Math.abs(page.body.resultats.length - (last - first + 1)) === 1))
    return fail("page-length", last - first + 1, page.body.resultats.length);
  const rows: Records = new Map();
  let unidentified = 0;
  for (const row of page.body.resultats) {
    if (!object(row) || typeof row.id !== "string" || row.id.length > 512 || !/^[A-Za-z0-9]+$/.test(row.id)) {
      unidentified++;
      continue;
    }
    const hash = createHash("sha256").update(canonical(row)).digest("hex");
    if (rows.has(row.id)) return fail("duplicate-id");
    rows.set(row.id, { row, hash });
  }
  return { total, rows, next: last + 1, unidentified };
}
const iso = (seconds: number): string => new Date(seconds * 1_000).toISOString().replace(".000Z", "Z");

// Every split conserves its parent's unique ID set. Inclusive date overlap is deduplicated
// only when the complete record agrees. This proves a traversal, not an atomic snapshot.
export async function* collectExhaustiveFranceTravail(
  transport: FranceTravailTransport, options: FranceTravailExhaustiveOptions, request: CollectionRequest,
): AsyncIterable<CollectionEvent> {
  if (!transport.search || !transport.detail || !transport.references) return fail("transport-unavailable");
  const window = options.creationWindow;
  if (window && (!Number.isFinite(Date.parse(window.from)) || !Number.isFinite(Date.parse(window.to)) ||
      Date.parse(window.from) > Date.parse(window.to))) throw new AdapterFailure("configuration");
  let partial = false;
  const search = async (parameters: FranceTravailSearch): Promise<SearchResult> => {
    for (let attempt = 0; ; attempt++) {
      request.signal?.throwIfAborted();
      const page = await transport.search!(parameters, request.signal);
      request.signal?.throwIfAborted();
      try {
        const result = parse(page, parameters.range);
        if (result.unidentified > 0) partial = true;
        return result;
      } catch (error) {
        const coverage = error instanceof AdapterFailure ? error.coverage : undefined;
        if (coverage?.check !== "page-length" || coverage.expected === undefined ||
            coverage.observed === undefined) throw error;
        // Retry count anomalies first. A remaining one-row difference permits
        // observations only, never a complete reconciliation or checkpoint.
        if (Math.abs(coverage.observed - coverage.expected) === 1 && attempt >= 2) {
          const result = parse(page, parameters.range, true);
          partial = true;
          return result;
        }
        if (attempt >= 2 || (coverage.observed > coverage.expected &&
            Math.abs(coverage.observed - coverage.expected) !== 1)) throw error;
      }
    }
  };
  const refs = new Map<string, readonly string[]>();
  const referenceCodes = async (kind: "metiers" | "typesContrats"): Promise<readonly string[]> => {
    const known = refs.get(kind);
    if (known) return known;
    request.signal?.throwIfAborted();
    const response = await transport.references!(kind, request.signal);
    if (!Array.isArray(response) || response.length === 0 || response.length > 10_000) return fail("reference-invalid");
    const codes: string[] = [];
    for (const entry of response) {
      if (!object(entry) || typeof entry.code !== "string" || !/^[A-Za-z0-9]+$/.test(entry.code) || codes.includes(entry.code)) return fail("reference-invalid");
      codes.push(entry.code);
    }
    codes.sort();
    refs.set(kind, codes);
    return codes;
  };
  const index = new FranceTravailIndex();
  const startedAt = new Date().toISOString();
  const incremental = options.scope === "incremental" || window !== undefined;
  const checkpointTime = request.checkpoint === null ? null : Date.parse(request.checkpoint);
  if (incremental && checkpointTime !== null && !Number.isFinite(checkpointTime)) {
    index.close();
    return fail("checkpoint-invalid");
  }
  // Nationwide incremental mode selects changed records locally. A limited
  // publication window instead refreshes every eligible observed listing.
  const changedSinceCheckpoint = (observation: ReturnType<typeof franceTravailObservation>): boolean => {
    if (window) return true;
    if (!incremental || checkpointTime === null || observation.kind !== "listing") return true;
    const dates = [observation.values.updatedAt, observation.values.publishedAt];
    if (dates.some(value => value === null || !Number.isFinite(Date.parse(value)))) return true;
    const lowerBound = Math.floor(checkpointTime / 1_000) * 1_000 - 1_000;
    return dates.some(value => Date.parse(value!) >= lowerBound);
  };
  let observedCount = 0;
  const add = (walk: number, node: number, id: string, hash: string): boolean => {
    try { return index.add(walk, node, id, hash); }
    catch (error) {
      if (!window || !(error instanceof AdapterFailure) || error.coverage?.check !== "record-changed") throw error;
      // Keep the first individually validated version already emitted for this
      // day. A later provider mutation proves incomplete coverage, never absence.
      const first = index.hash(walk, id);
      if (!first) throw error;
      partial = true;
      index.add(walk, node, id, first);
      return false;
    }
  };
  const prove = (walk: number, node: number, parent: SearchResult): void => {
    try { index.prove(walk, node, parent.total, parent.rows); return; }
    catch (error) {
      const coverage = error instanceof AdapterFailure ? error.coverage : undefined;
      if (window && coverage?.check === "record-changed") { partial = true; return; }
      // Per-page gaps accumulate across a partition. They prevent completeness,
      // but do not invalidate the individually validated observations.
      if (coverage?.check === "partition-count" && coverage.expected !== undefined &&
          coverage.observed !== undefined) partial = true;
      else if (coverage?.check !== "partition-sample" || !partial) throw error;
    }
    // Retain content validation for present samples even when counts cannot
    // prove coverage. Missing samples never justify deletion in a partial run.
    try { index.validateSamples(walk, node, parent.rows, true); }
    catch (error) {
      if (!window || !(error instanceof AdapterFailure) || error.coverage?.check !== "record-changed") throw error;
      partial = true;
    }
  };
  try {
  const visit = async function* (parameters: FranceTravailSearch, parent: SearchResult, walk: number, category = 0): AsyncGenerator<CollectionEvent, number> {
    const node = index.node();
    if (parent.total <= 3150) {
      let page = parent;
      let offset = 0;
      do {
        for (const [id, evidence] of [...page.rows].sort(([a], [b]) => a.localeCompare(b, "en"))) {
          let observation = franceTravailObservation(evidence.row);
          // The provider's upper bound is inclusive. Index its exact midnight
          // boundary for pagination proofs, but do not import the following day.
          if (window?.endExclusive && observation.kind === "listing" &&
              Date.parse(observation.values.publishedAt ?? "") === Date.parse(window.to)) {
            add(walk, node, id, evidence.hash);
            continue;
          }
          if (window && observation.kind === "listing") {
            const published = Date.parse(observation.values.publishedAt ?? "");
            if (!Number.isFinite(published) || published < Date.parse(window.from) || published > Date.parse(window.to)) {
              observation = { kind: "rejected", sourceListingId: id, code: "unsupported-value" };
            }
          }
          if (observation.kind !== "listing") partial = true;
          const added = add(walk, node, id, evidence.hash);
          if (walk === 1 && added && changedSinceCheckpoint(observation)) {
            observedCount++;
            yield { kind: "observation", observation };
          }
        }
        if (walk === 1) for (let rejected = 0; rejected < page.unidentified; rejected++) {
          observedCount++;
          yield { kind: "observation", observation: { kind: "rejected", sourceListingId: null, code: "invalid-record" } };
        }
        offset = page.next;
        const remaining = Math.min(parent.total, page.total);
        if (offset >= remaining) break;
        page = await search({ ...parameters, range: `${offset}-${Math.min(offset + 149, remaining - 1)}` });
        if (page.total !== parent.total) {
          // A bounded publication-day import can retain individually validated
          // observations despite provider count drift. It remains incomplete;
          // full reconciliation keeps its stricter count proof.
          if (!window && Math.abs(page.total - parent.total) !== 1) return fail("page-total-changed", parent.total, page.total);
          partial = true;
        }
      } while (true);
      prove(walk, node, parent);
      return node;
    }
    const min = Date.parse(parameters.minCreationDate!) / 1_000;
    const max = Date.parse(parameters.maxCreationDate!) / 1_000;
    let queries: FranceTravailSearch[];
    let nextCategory = category;
    if (max - min > 1) {
      // Preserve fractional timestamps by keeping adjacent-second intervals intact.
      const midpoint = Math.floor((min + max) / 2);
      queries = [
        { ...parameters, maxCreationDate: iso(midpoint) },
        { ...parameters, minCreationDate: iso(midpoint) },
      ];
    } else if (category === 0) {
      queries = ["1", "2"].map(origineOffre => ({ ...parameters, origineOffre: origineOffre as "1" | "2" }));
      nextCategory = 1;
    } else if (category === 1) {
      queries = (await referenceCodes("metiers")).map(codeROME => ({ ...parameters, codeROME }));
      nextCategory = 2;
    } else if (category === 2) {
      queries = (await referenceCodes("typesContrats")).map(typeContrat => ({ ...parameters, typeContrat }));
      nextCategory = 3;
    } else return fail("partition-unsplittable");
    for (const query of queries) index.merge(node, yield* visit(query, await search(query), walk, nextCategory));
    prove(walk, node, parent);
    return node;
  };
  const bounds = { minCreationDate: window?.from ?? MIN_DATE, maxCreationDate: window?.to ?? MAX_DATE };
  for (const walk of window ? [1] : [1, 2]) {
    let root = await search(window ? bounds : {});
    let bounded = window ? root : await search(bounds);
    // Separate requests may straddle a provider update. Retry at most two fresh
    // pairs before traversal, retaining only the matched pair's count and samples.
    for (let retry = 0; !window && bounded.total !== root.total && retry < 2; retry++) {
      root = await search({});
      bounded = await search(bounds);
    }
    if (bounded.total !== root.total) {
      if (Math.abs(bounded.total - root.total) !== 1) return fail("date-filter-count", root.total, bounded.total);
      partial = true;
    }
    const node = yield* visit(bounds, bounded, walk);
    prove(walk, node, root);
    if (partial) break;
  }
  let coverage;
  if (!partial && !window) {
    try { coverage = index.matchingWalks(); }
    catch (error) {
      const failure = error instanceof AdapterFailure ? error.coverage : undefined;
      if (failure?.check !== "traversals-differ" || failure.expected === undefined ||
          failure.observed === undefined || Math.abs(failure.expected - failure.observed) !== 1) throw error;
      partial = true;
    }
  }
  // Missing previous records require a positive detail result or documented deletion status.
  for await (const id of incremental || partial || window ? [] : options.previousIds()) {
    request.signal?.throwIfAborted();
    if (!/^[A-Za-z0-9]+$/.test(id)) return fail("previous-detail-invalid");
    if (index.has(id)) continue;
    const detail = await transport.detail(id, request.signal);
    request.signal?.throwIfAborted();
    if (detail.status === 204 && detail.body == null) {
      index.deletion(id);
      observedCount++;
      yield { kind: "observation", observation: { kind: "deleted", sourceListingId: id } };
      continue;
    }
    if (detail.status !== 200 || !object(detail.body) || detail.body.id !== id) return fail("previous-detail-invalid");
    const observation = franceTravailObservation(detail.body);
    if (observation.kind !== "listing") return fail("previous-detail-invalid");
    index.add(2, index.node(), id, createHash("sha256").update(canonical(detail.body)).digest("hex"));
    observedCount++;
    yield { kind: "observation", observation };
  }
  request.signal?.throwIfAborted();
  yield { kind: "manifest", manifest: {
    scope: incremental ? "incremental" : "complete", complete: !partial,
    ...(incremental || partial || window ? {} : { reconciliation: "explicit-deletions" as const, coverage }),
    expectedPartitions: [window ? "publication-window" : FRANCE_TRAVAIL_NATIONWIDE_PARTITION],
    completedPartitions: partial ? [] : [window ? "publication-window" : FRANCE_TRAVAIL_NATIONWIDE_PARTITION],
    observedCount, sourceUpdatedAt: null, proposedCheckpoint: partial || window ? null : startedAt,
  } };
  } finally { index.close(); }
}
