import { describe, expect, it } from "vitest";
import type { CollectionEvent, CollectionRequest } from "./adapter.js";
import { validateCollection } from "./adapter-contract.js";
import { FranceTravailAdapter, FRANCE_TRAVAIL_PARTITION, type FranceTravailPage } from "./france-travail-adapter.js";

const request: CollectionRequest = { runId: "offline", mode: "dry-run", checkpoint: null };
const collect = async (adapter: FranceTravailAdapter, input = request): Promise<CollectionEvent[]> => {
  const events: CollectionEvent[] = [];
  for await (const event of adapter.collect(input)) events.push(event);
  return events;
};
const row = (index: number): Record<string, unknown> => ({
  id: `ID${index}`, intitule: `Job ${index}`, dateCreation: "2026-01-01T00:00:00Z",
  dateActualisation: "2026-01-02T00:00:00Z", lieuTravail: {
    libelle: "Paris", commune: "75056", codePostal: "75001", latitude: 48.85, longitude: 2.35,
  },
  contact: { urlPostulation: `https://candidat.francetravail.fr/offres/recherche/detail/ID${index}` },
});
const page = (start: number, end: number, total: number): FranceTravailPage => ({
  status: end === total - 1 ? 200 : 206,
  contentRange: `offres ${start}-${end}/${total}`,
  body: { resultats: Array.from({ length: end - start + 1 }, (_, offset) => row(start + offset)) },
});
const paged = (total: number) => {
  const ranges: string[] = [];
  const adapter = new FranceTravailAdapter(async (range) => {
    ranges.push(range);
    if (total === 0) return { status: 204, contentRange: "*/0" };
    const [start, requestedEnd] = range.split("-").map(Number);
    return page(start, Math.min(requestedEnd, total - 1), total);
  });
  return { adapter, ranges };
};
const manifest = (events: CollectionEvent[]) => validateCollection(events);

 describe("bounded offline France Travail collector", () => {
  for (const [total, calls, covered] of [
    [0, ["0-149"], true], [150, ["0-149"], true],
    [151, ["0-149", "150-150"], true], [3150, [], true], [3151, [], false],
  ] as const) {
    it(`handles ${total} without Source-wide completeness`, async () => {
      const { adapter, ranges } = paged(total);
      const events = await collect(adapter);
      const result = manifest(events);
      expect(result.observedCount).toBe(Math.min(total, 3150));
      expect(result.scope).toBe("incremental");
      expect(result.complete).toBe(false);
      expect(result.expectedPartitions).toEqual([FRANCE_TRAVAIL_PARTITION]);
      expect(result.completedPartitions).toEqual(covered ? [FRANCE_TRAVAIL_PARTITION] : []);
      expect(events.at(-1)?.kind).toBe("manifest");
      expect(ranges).toEqual(calls.length ? calls : Array.from({ length: 21 }, (_, n) =>
        `${n * 150}-${n * 150 + 149}`));
      expect(ranges.every((range) => {
        const [start, end] = range.split("-").map(Number);
        return start <= 3000 && end <= 3149 && end - start < 150;
      })).toBe(true);
    });
  }

  it("maps only bounded Source-neutral fields and approved exact URL", async () => {
    const events = await collect(new FranceTravailAdapter(async () => ({
      ...page(0, 0, 1), body: { resultats: [{ ...row(0),
        dateCreation: "2026-01-01", dateActualisation: "2026-01-02T00:00:00Z",
        origineOffre: { origine: "2", partenaires: [{ nom: "Partner", url: "https://partner.example/?token=secret" }],
          urlOrigine: "https://partner.example/?token=secret" },
        contact: { urlPostulation: "https://elsewhere.example/apply?token=secret" },
        lieuTravail: { libelle: "Paris", codePostal: "75001", latitude: 48.85 },
      }] },
    })));
    const first = events[0];
    expect(first?.kind).toBe("observation");
    if (first?.kind !== "observation" || first.observation.kind !== "listing") throw new Error("Missing listing");
    expect(first.observation.values).toMatchObject({
      publishedAt: null, updatedAt: "2026-01-02T00:00:00Z", originalUrl: null,
      applicationUrls: [], upstreamPublisher: { name: "Partner", listingId: null },
      workLocationMode: "unspecified",
      location: { latitude: null, longitude: null, precision: "postal-ambiguous" },
    });
    expect(JSON.stringify(events)).not.toContain("secret");
    expect(manifest(events).complete).toBe(false);
  });

  it("keeps unknown IDs and malformed records incomplete", async () => {
    const events = await collect(new FranceTravailAdapter(async () => ({
      ...page(0, 1, 2), body: { resultats: [{ intitule: "Unidentified" }, { id: "ID1" }] },
    })));
    expect(events.filter((event) => event.kind === "observation")).toEqual([
      { kind: "observation", observation: { kind: "rejected", sourceListingId: null, code: "invalid-record" } },
      { kind: "observation", observation: { kind: "rejected", sourceListingId: "ID1", code: "missing-required-field" } },
    ]);
    expect(manifest(events).completedPartitions).toEqual([]);
  });

  it.each([
    { label: "missing header", response: { ...page(0, 1, 2), contentRange: null } },
    { label: "drifting start", response: { ...page(0, 1, 2), contentRange: "offres 1-2/2" } },
    { label: "short body", response: { ...page(0, 1, 2), body: { resultats: [row(0)] } } },
    { label: "false success status", response: { ...page(0, 1, 151), status: 200 } },
    { label: "missing body", response: { status: 206, contentRange: "offres 0-1/2" } },
    { label: "invalid zero", response: { status: 204, contentRange: "*/0", body: { resultats: [] } } },
  ])("rejects $label without raw diagnostics", async ({ response }) => {
    const events = await collect(new FranceTravailAdapter(async () => response));
    expect(events[0]).toEqual({ kind: "diagnostic", diagnostic: { code: "retrieval-failed", attempt: 1 } });
    expect(manifest(events).completedPartitions).toEqual([]);
  });

  it("rejects total drift and duplicate identities across pages", async () => {
    for (const second of [page(150, 150, 152), {
      ...page(150, 150, 151), body: { resultats: [row(0)] },
    }]) {
      let count = 0;
      const events = await collect(new FranceTravailAdapter(async () => ++count === 1
        ? page(0, 149, 151) : second));
      expect(manifest(events).completedPartitions).toEqual([]);
      expect(manifest(events).observedCount).toBe(count === 2 && second.contentRange === "offres 150-150/151" ? 151 : 150);
    }
  });

  it("reports transport error by code and keeps checkpoint unchanged", async () => {
    const events = await collect(new FranceTravailAdapter(async () => {
      throw new Error("private-token-in-upstream-error");
    }), { ...request, checkpoint: "old" });
    expect(events[0]).toEqual({ kind: "diagnostic", diagnostic: { code: "retrieval-failed", attempt: 1 } });
    expect(JSON.stringify(events)).not.toContain("private-token");
    expect(manifest(events)).toMatchObject({ complete: false, completedPartitions: [], proposedCheckpoint: "old" });
  });
});

it("drains transport diagnostic evidence before terminal collection manifest", async () => {
  const diagnostics: import("./adapter.js").Diagnostic[] = [{code:"rate-limit",attempt:1,retryAfterSeconds:2},{code:"retry",attempt:1}];
  const transport = Object.assign(async () => ({status:204,contentRange:"*/0"}), {drainDiagnostics:()=>diagnostics.splice(0)});
  const events = await collect(new FranceTravailAdapter(transport));
  expect(events.map(event=>event.kind)).toEqual(["diagnostic","diagnostic","manifest"]);
  expect(events[0]).toEqual({kind:"diagnostic",diagnostic:{code:"rate-limit",attempt:1,retryAfterSeconds:2}});
});
it("emits queued diagnostic evidence before propagating exhaustive collection failure", async () => {
  const diagnostics: import("./adapter.js").Diagnostic[] = [{code:"rate-limit",attempt:1,retryAfterSeconds:2}];
  const transport = Object.assign(async () => ({status:204,contentRange:"*/0"}), {drainDiagnostics:()=>diagnostics.splice(0)});
  const iterator = new FranceTravailAdapter(transport,{previousIds:async function*(){}}).collect(request)[Symbol.asyncIterator]();
  expect((await iterator.next()).value).toEqual({kind:"diagnostic",diagnostic:{code:"rate-limit",attempt:1,retryAfterSeconds:2}});
  await expect(iterator.next()).rejects.toThrow("FRANCE_TRAVAIL_INCOMPLETE_COLLECTION");
});

it("accepts documented headerless empty 204 in bounded adapter", async () => {
  const events=await collect(new FranceTravailAdapter(async()=>({status:204,contentRange:null})));
  expect(events.at(-1)).toMatchObject({kind:"manifest",manifest:{observedCount:0,completedPartitions:[FRANCE_TRAVAIL_PARTITION]}});
});
it("accepts documented terminal 206 in bounded adapter", async () => {
  const events=await collect(new FranceTravailAdapter(async()=>({status:206,contentRange:"offres 0-0/1",body:{resultats:[row(0)]}})));
  expect(events.at(-1)).toMatchObject({kind:"manifest",manifest:{observedCount:1,completedPartitions:[FRANCE_TRAVAIL_PARTITION]}});
});
