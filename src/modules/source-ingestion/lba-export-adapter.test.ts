import { describe, expect, it } from "vitest";
import { validateCollection } from "./adapter-contract.js";
import type { CollectionEvent, CollectionRequest } from "./adapter.js";
import { LbaExportAdapter, LBA_EXPORT_MAX_RECORDS, type LbaExport } from "./lba-export-adapter.js";
import { VerifiedJsonArrayStream } from "./parse-json-array.js";

const request: CollectionRequest = { runId: "one", mode: "manual", checkpoint: null };
const date = "2026-01-02T00:00:00Z";
const clock = () => new Date("2026-01-02T12:00:00Z");
const job = (id = "123", label = "offres_emploi_lba") => ({
  identifier: { partner_label: label, partner_job_id: id },
  offer: { title: "Engineer", description: "secret=never-persist",
    publication: { creation: date, expiration: null }, status: "Active", rome_codes: ["M1805"] },
  workplace: { name: "Example Corp", location: { address: "Paris", geopoint: { coordinates: [2.3, 48.8] } } },
  contract: { type: ["Apprentissage"], remote: "hybrid" },
  apply: { url: "https://example.org/apply" },
  contact: { email: "contact@example.org", password: "secret=never-persist" },
});
const batch = (records: unknown[], lastUpdate: unknown = date): LbaExport => ({ records, lastUpdate });
const streamed = (records: unknown[], lastUpdate: unknown = date): LbaExport => {
  const bytes = new TextEncoder().encode(JSON.stringify(records));
  async function* chunks() {
    for (let offset = 0; offset < bytes.length; offset += 7) yield bytes.subarray(offset, offset + 7);
  }
  const body = new VerifiedJsonArrayStream(chunks(), { expectedContentLength: bytes.byteLength });
  return { lastUpdate, records: body, provenance: { endpoint: "official-jobs-export",
    response: { status: 200, contentType: "application/json", contentEncoding: "identity",
      declaredContentLength: bytes.byteLength, body } } };
};
async function collect(data: LbaExport, input = request): Promise<CollectionEvent[]> {
  const events: CollectionEvent[] = [];
  for await (const event of new LbaExportAdapter(async () => data, clock).collect(input)) events.push(event);
  return events;
}
const manifest = (events: CollectionEvent[]) => validateCollection(events);

describe("LBA parsed daily export adapter", () => {
  it("accepts empty attested export and advances checkpoint", async () => {
    const events = await collect(streamed([]));
    expect(manifest(events)).toEqual({ scope: "complete", complete: true,
      expectedPartitions: ["daily-export"], completedPartitions: ["daily-export"], observedCount: 0,
      sourceUpdatedAt: "2026-01-02T00:00:00.000Z", proposedCheckpoint: "2026-01-02T00:00:00.000Z" });
  });
  it("retains job offers, excludes recruiter leads, and preserves partner identity", async () => {
    const records = [job("lead", "recruteurs_lba"), job("posted"), job("partner", "Partner X")];
    const events = await collect(batch(records));
    expect(new LbaExportAdapter(async () => batch(records), clock).sourceKey).toBe("la-bonne-alternance");
    expect(events.filter((event) => event.kind === "observation")).toHaveLength(2);
    expect(events[0]).toMatchObject({ kind: "observation", observation: { kind: "listing",
      sourceListingId: '["offres_emploi_lba","posted"]', values: {
        upstreamPublisher: { name: "offres_emploi_lba", listingId: "posted" },
        contractCode: "Apprentissage", workLocationMode: "hybrid", publishedAt: "2026-01-02T00:00:00.000Z",
        applicationUrls: ["https://example.org/apply"], description: null, location: { precision: "point" } } } });
    expect(events[1]).toMatchObject({ kind: "observation", observation: { kind: "listing",
      sourceListingId: '["Partner X","partner"]', values: {
        upstreamPublisher: { name: "Partner X", listingId: "partner" } } } });
    expect(manifest(events)).toMatchObject({ observedCount: 2, complete: false });
    expect(manifest(await collect(streamed(records)))).toMatchObject({ observedCount: 2, complete: true });
    expect(JSON.stringify(events)).not.toContain("secret=never-persist");
    expect(JSON.stringify(events)).not.toContain("contact@example.org");
  });
  it("does not complete unknown job identity, malformed job, or duplicate", async () => {
    for (const records of [
      [{ identifier: { partner_label: "offres_emploi_lba" }, offer: { title: "Engineer" } }],
      [job(), { ...job("broken"), offer: { title: null } }],
      [job(), job()],
      [{ ...job(), offer: { title: "Engineer", status: "Filled" } }],
      [null],
    ]) {
      const events = await collect(streamed(records));
      expect(manifest(events)).toMatchObject({ complete: false, proposedCheckpoint: null, completedPartitions: [] });
    }
  });
  it("rejects stale and invalid export timestamps", async () => {
    for (const data of [streamed([job()], "not-a-date"), streamed([job()], "2026-01-01T00:00:00Z")]) {
      const events = await collect(data, { ...request, checkpoint: "2026-01-02T00:00:00.000Z" });
      expect(manifest(events)).toMatchObject({ complete: false, proposedCheckpoint: "2026-01-02T00:00:00.000Z" });
      expect(events.some((event) => event.kind === "observation" && event.observation.kind === "deleted")).toBe(false);
    }
  });
  it("does not withdraw on old or future daily exports", async () => {
    for (const lastUpdate of ["2025-12-31T23:00:00Z", "2026-01-02T12:10:00Z"]) {
      const events = await collect(streamed([job()], lastUpdate));
      expect(manifest(events)).toMatchObject({ complete: false, proposedCheckpoint: null, completedPartitions: [] });
      expect(events.some((event) => event.kind === "observation" && event.observation.kind === "deleted")).toBe(false);
    }
  });
  it("refuses overlarge parsed export without processing rows", async () => {
    const events = await collect(batch(new Array(LBA_EXPORT_MAX_RECORDS + 1).fill(job())));
    expect(manifest(events)).toMatchObject({ complete: false, observedCount: 0, proposedCheckpoint: null });
  });
  it("replays deterministically and drops tokenized outbound URLs", async () => {
    const data = batch([{ ...job(), apply: { url: "https://example.org/apply?token=secret" } }]);
    const first = await collect(data);
    expect(await collect(data)).toEqual(first);
    expect(first[0]).toMatchObject({ observation: { values: { applicationUrls: [] } } });
    expect(JSON.stringify(first)).not.toContain("token=secret");
  });
  it("consumes attested byte-streamed daily export without loading an array", async () => {
    const events = await collect(streamed([job("lead", "recruteurs_lba"), job("posted")]));
    expect(manifest(events)).toMatchObject({ complete: true, observedCount: 1 });
    expect(events[0]).toMatchObject({ kind: "observation", observation: {
      sourceListingId: '["offres_emploi_lba","posted"]' } });
  });
  it("marks truncated streamed export incomplete without leaking payload", async () => {
    async function* chunks() {
      yield new TextEncoder().encode(`[${JSON.stringify(job())}, {"secret":"private-token"`);
    }
    const events = await collect({ lastUpdate: date, records: new VerifiedJsonArrayStream(chunks()) });
    expect(events[0]).toMatchObject({ kind: "observation", observation: { kind: "listing" } });
    expect(events[1]).toEqual({ kind: "diagnostic", diagnostic: { code: "retrieval-failed", attempt: 1 } });
    expect(manifest(events)).toMatchObject({ complete: false, proposedCheckpoint: null, completedPartitions: [] });
    expect(JSON.stringify(events)).not.toContain("private-token");
  });
  it("never trusts a normally ended but unverified record iterator", async () => {
    async function* partial() { yield job(); }
    const events = await collect({ lastUpdate: date, records: partial() });
    expect(manifest(events)).toMatchObject({ complete: false, observedCount: 0, completedPartitions: [],
      proposedCheckpoint: null });
  });
  it("keeps synthetic arrays and unverified streams incomplete", async () => {
    expect(manifest(await collect(batch([])))).toMatchObject({ complete: false, proposedCheckpoint: null });
    const body = new VerifiedJsonArrayStream((async function* () { yield new TextEncoder().encode("[]"); })());
    expect(manifest(await collect({ lastUpdate: date, records: body })))
      .toMatchObject({ complete: false, proposedCheckpoint: null });
  });
  it("requires valid provenance bound to exact response body and length", async () => {
    const missing = streamed([job()]);
    expect(manifest(await collect({ ...missing, provenance: undefined }))).toMatchObject({ complete: false });
    for (const alter of [
      (evidence: NonNullable<LbaExport["provenance"]>) => ({ ...evidence, endpoint: "other" }),
      (evidence: NonNullable<LbaExport["provenance"]>) => ({ ...evidence,
        response: { ...evidence.response, declaredContentLength: -1 } }),
      (evidence: NonNullable<LbaExport["provenance"]>) => ({ ...evidence,
        response: { ...evidence.response, declaredContentLength: 256 * 1024 * 1024 + 1 } }),
      (evidence: NonNullable<LbaExport["provenance"]>) => ({ ...evidence,
        response: { ...evidence.response, body: streamed([]).records } }),
      (evidence: NonNullable<LbaExport["provenance"]>) => ({ ...evidence,
        response: { ...evidence.response, contentEncoding: "gzip" } }),
    ]) {
      const data = streamed([job()]);
      expect(manifest(await collect({ ...data,
        provenance: alter(data.provenance!) as LbaExport["provenance"] })))
        .toMatchObject({ complete: false, proposedCheckpoint: null });
    }
    expect(manifest(await collect(streamed([job()])))).toMatchObject({ complete: true });
  });
  it("rejects syntactically valid truncated subset whose declared byte length is larger", async () => {
    const data = streamed([job()]);
    const bytes = new TextEncoder().encode(JSON.stringify([job()]));
    const body = new VerifiedJsonArrayStream((async function* () { yield bytes; })(),
      { expectedContentLength: bytes.byteLength + 10 });
    const events = await collect({ ...data, records: body, provenance: {
      ...data.provenance!, response: { ...data.provenance!.response,
        body, declaredContentLength: bytes.byteLength + 10 } } });
    expect(events.some((event) => event.kind === "diagnostic")).toBe(true);
    expect(manifest(events)).toMatchObject({ complete: false, proposedCheckpoint: null, completedPartitions: [] });
  });
  it("rejects composite source IDs exceeding downstream limit", async () => {
    const events = await collect(streamed([job("j".repeat(500), "l".repeat(20))]));
    expect(events[0]).toMatchObject({ kind: "observation", observation: { kind: "rejected",
      sourceListingId: null, code: "invalid-record" } });
    expect(manifest(events)).toMatchObject({ complete: false, proposedCheckpoint: null });
  });
  it("interrupts a stalled streaming read using request signal", async () => {
    const controller = new AbortController();
    let resolveRead: (() => void) | undefined;
    const stalled: AsyncIterable<Uint8Array> = {
      [Symbol.asyncIterator]() {
        return { next: () => new Promise<IteratorResult<Uint8Array>>((resolve) => {
          resolveRead = () => resolve({ done: true, value: undefined });
        }), return: async () => ({ done: true, value: undefined }) };
      },
    };
    const records = new VerifiedJsonArrayStream(stalled, { signal: controller.signal });
    const pending = collect({ lastUpdate: date, records }, { ...request, signal: controller.signal });
    await Promise.resolve();
    controller.abort();
    await expect(pending).rejects.toThrow();
    resolveRead?.();
  });
  it("reports transport errors by code only", async () => {
    const events: CollectionEvent[] = [];
    for await (const event of new LbaExportAdapter(async () => { throw new Error("secret=never-persist"); }, clock)
      .collect(request)) events.push(event);
    expect(events[0]).toEqual({ kind: "diagnostic", diagnostic: { code: "retrieval-failed", attempt: 1 } });
    expect(manifest(events).complete).toBe(false);
    expect(JSON.stringify(events)).not.toContain("secret=never-persist");
  });
});
