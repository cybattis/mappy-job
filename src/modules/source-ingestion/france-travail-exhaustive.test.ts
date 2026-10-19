import { existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FranceTravailAdapter, type FranceTravailTransport, type FranceTravailSearch, type FranceTravailPage } from "./france-travail-adapter.js";
import type { CollectionEvent } from "./adapter.js";

const row = (id: string, second = 0, origin = "1", codeROME = "A", typeContrat = "CDI") => ({
  id, intitule: `Job ${id}`, dateCreation: new Date(Date.UTC(2026, 0, 1) + second * 1000).toISOString(),
  origineOffre: { origine: origin }, romeCode: codeROME, typeContrat,
});
const makePage = (rows: ReturnType<typeof row>[], range = "0-149"): FranceTravailPage => {
  const [first, end] = range.split("-").map(Number);
  if (rows.length === 0) return {status:204,contentRange:"*/0"};
  const resultats = rows.slice(first, Math.min(end + 1, rows.length));
  const last = first + resultats.length - 1;
  return {status:last === rows.length - 1 ? 200 : 206,contentRange:`offres ${first}-${last}/${rows.length}`,body:{resultats}};
};
function fixture(rows: ReturnType<typeof row>[], previous: string[] = [], detail: FranceTravailPage = { status: 204, contentRange: null }, scope: "complete" | "incremental" = "complete", creationWindow?: { from: string; to: string; endExclusive?:true }) {
  const searches: FranceTravailSearch[] = [];
  const details: string[] = [];
  const transport: FranceTravailTransport = Object.assign(async () => makePage(rows), {
    search: async (parameters: FranceTravailSearch) => {
      searches.push(parameters);
      return makePage(rows.filter(row =>
        (!parameters.minCreationDate || Date.parse(row.dateCreation) >= Date.parse(parameters.minCreationDate)) &&
        (!parameters.maxCreationDate || Date.parse(row.dateCreation) <= Date.parse(parameters.maxCreationDate)) &&
        (!parameters.origineOffre || row.origineOffre.origine === parameters.origineOffre) &&
        (!parameters.codeROME || row.romeCode === parameters.codeROME) &&
        (!parameters.typeContrat || row.typeContrat === parameters.typeContrat)), parameters.range);
    },
    detail: async (id: string) => { details.push(id); return detail; },
    references: async (kind: string) => (kind === "metiers" ? ["A", "B"] : ["CDI", "CDD"]).map(code => ({ code })),
  });
  const adapter = new FranceTravailAdapter(transport, { previousIds: async function* () { yield* previous; }, scope, creationWindow });
  const collect = async (checkpoint: string | null = null) => {
    const events: CollectionEvent[] = [];
    for await (const event of adapter.collect({ runId: "test", mode: "dry-run", checkpoint })) events.push(event);
    return events;
  };
  return { transport, searches, details, collect, adapter };
}
describe("exhaustive France Travail traversal", () => {
  it("completes a half-open publication day without importing the following midnight or losing fractional final seconds", async () => {
    const creationWindow = {from:"2026-01-02T00:00:00Z",to:"2026-01-03T00:00:00Z",endExclusive:true as const};
    const input = [row('LOWER',86400),{...row('FINAL',172799),dateCreation:'2026-01-02T23:59:59.999Z'},row('NEXT',172800)];
    const {collect,details} = fixture(input,['OLD'],undefined,'complete',creationWindow);
    const events = await collect();
    expect(events.filter(event=>event.kind==='observation').map(event=>event.kind==='observation'&&event.observation.sourceListingId)).toEqual(['FINAL','LOWER']);
    expect(details).toEqual([]);
    expect(events.at(-1)).toMatchObject({kind:'manifest',manifest:{scope:'incremental',complete:true,observedCount:2,
      completedPartitions:['publication-window'],proposedCheckpoint:null}});
  });
  it("fetches only the frozen publication window, including boundaries, without global requests or withdrawals", async () => {
    const creationWindow = { from: "2026-01-02T00:00:00Z", to: "2026-01-05T00:00:00Z" };
    const input = [row("OLD", 86399), row("LOWER", 86400), row("UPPER", 345600), row("FUTURE", 345601)];
    const { collect, searches, details } = fixture(input, ["MISSING"], undefined, "incremental", creationWindow);
    const events = await collect("2026-01-06T00:00:00Z");
    expect(events.filter(event => event.kind === "observation").map(event => event.kind === "observation" && event.observation.sourceListingId)).toEqual(["LOWER", "UPPER"]);
    expect(searches).toEqual([{ minCreationDate: creationWindow.from, maxCreationDate: creationWindow.to }]);
    expect(details).toEqual([]);
    expect(events.at(-1)).toMatchObject({kind:"manifest",manifest:{scope:"incremental",complete:true,proposedCheckpoint:null,completedPartitions:["publication-window"]}});
  });
  it("keeps every partition inside the publication window beyond the provider offset cap", async () => {
    const creationWindow = { from: "2026-01-02T00:00:00Z", to: "2026-01-05T00:00:00Z" };
    const input = Array.from({ length: 3201 }, (_, index) => row(`RECENT${index}`, 86400 + index));
    const { collect, searches } = fixture([row("OLD"), ...input], [], undefined, "complete", creationWindow);
    const events = await collect();
    expect(events.filter(event => event.kind === "observation")).toHaveLength(3201);
    expect(searches.every(query => Date.parse(query.minCreationDate!) >= Date.parse(creationWindow.from) &&
      Date.parse(query.maxCreationDate!) <= Date.parse(creationWindow.to))).toBe(true);
    expect(events.at(-1)).toMatchObject({kind:"manifest",manifest:{scope:"incremental",complete:true,proposedCheckpoint:null}});
  });
  it("quarantines out-of-window and undated rows even when the provider ignores its date filters", async () => {
    const creationWindow = { from: "2026-01-02T00:00:00Z", to: "2026-01-05T00:00:00Z" };
    const { collect, transport } = fixture([], [], undefined, "incremental", creationWindow);
    transport.search = async () => makePage([row("OLD"), {...row("UNDATED"),dateCreation:"invalid"},row("RECENT",86400),row("FUTURE",345601)]);
    const events = await collect();
    expect(events.filter(event => event.kind === "observation").map(event => event.kind === "observation" && event.observation.kind)).toEqual(["rejected","rejected","listing","rejected"]);
    expect(events.at(-1)).toMatchObject({kind:"manifest",manifest:{complete:false,observedCount:4,proposedCheckpoint:null}});
  });
  it("collects more than 3150 nationwide records without offsets", async () => {
    const input = Array.from({ length: 3201 }, (_, index) => row(`ID${index}`, index));
    const { collect, searches } = fixture(input);
    const events = await collect();
    expect(events.filter(event => event.kind === "observation")).toHaveLength(input.length);
    const terminal = events.at(-1);
    if (terminal?.kind !== "manifest") throw new Error("EXPECTED_MANIFEST");
    expect(terminal.manifest.coverage).toMatchObject({method:"matching-traversals",passes:2,records:3201});
    expect(terminal.manifest.coverage!.partitions).toBeGreaterThan(2);
    expect(terminal.manifest.coverage!.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(events.at(-1)).toMatchObject({ kind: "manifest", manifest: { scope: "complete", complete: true, reconciliation: "explicit-deletions" } });
    expect(searches.every(parameters => parameters.minCreationDate === undefined || parameters.maxCreationDate !== undefined)).toBe(true);
  });
  it("emits deterministic digest without unhashed identities, independent of page order", async () => {
    const input = Array.from({length:151},(_,index) => row(`PRIVATEID${index}`,index));
    const first = (await fixture(input).collect()).at(-1);
    const reversed = (await fixture([...input].reverse()).collect()).at(-1);
    if (first?.kind !== "manifest" || reversed?.kind !== "manifest") throw new Error("EXPECTED_MANIFEST");
    expect(first.manifest.coverage).toEqual(reversed.manifest.coverage);
    expect(JSON.stringify(first.manifest.coverage)).not.toContain("PRIVATEID");
  });
  it("coverage counts and digest exclude retained and deleted previous IDs", async () => {
    const base = (await fixture([row("CURRENT")]).collect()).at(-1);
    const retained = (await fixture([row("CURRENT")],["OLD"],{status:200,contentRange:null,body:row("OLD")}).collect()).at(-1);
    const deleted = (await fixture([row("CURRENT")],["OLD"]).collect()).at(-1);
    if (base?.kind !== "manifest" || retained?.kind !== "manifest" || deleted?.kind !== "manifest") throw new Error("EXPECTED_MANIFEST");
    expect(base.manifest.coverage).toMatchObject({passes:2,records:1,partitions:2});
    expect(retained.manifest.coverage).toEqual(base.manifest.coverage);
    expect(deleted.manifest.coverage).toEqual(base.manifest.coverage);
  });
  it("rejects oversized reference lists", async () => {
    const {collect,transport} = fixture(Array.from({length:3151},(_,index) => row(`ID${index}`)));
    transport.references = async () => Array.from({length:10001},(_,index) => ({code:`CODE${index}`}));
    await expect(collect()).rejects.toThrow("FRANCE_TRAVAIL_INCOMPLETE_COLLECTION");
  });
  it.each([151,3150])("paginates stable same-bucket %s records", async count => {
    const {collect,searches} = fixture(Array.from({length:count},(_,index) => row(`P${index}`)));
    const events = await collect();
    expect(events.filter(event => event.kind === "observation")).toHaveLength(count);
    expect(searches.some(parameters => parameters.range)).toBe(true);
    expect(searches.every(parameters => !parameters.origineOffre)).toBe(true);
  });
  it.each(["range", "status"])("rejects cross-page %s corruption", async corruption => {
    const input = Array.from({length:151},(_,index) => row(`P${index}`));
    const {collect,transport} = fixture(input);
    const search = transport.search!;
    transport.search = async (parameters,signal) => {
      const page = await search(parameters,signal);
      if (!parameters.range) return page;
      if (corruption === "range") page.contentRange = "offres 0-0/151";
      if (corruption === "status") page.status = 500;
      return page;
    };
    await expect(collect()).rejects.toThrow("FRANCE_TRAVAIL_INCOMPLETE_COLLECTION");
  });
  it("splits equal-second buckets by origin, ROME, then contracts", async () => {
    const input = Array.from({ length: 12800 }, (_, index) => row(`ID${index}`, 0, index < 6400 ? "1" : "2", index % 6400 < 3200 ? "A" : "B", index % 3200 < 1600 ? "CDI" : "CDD"));
    const { collect, searches } = fixture(input);
    expect((await collect()).filter(event => event.kind === "observation")).toHaveLength(12800);
    expect(searches.some(parameters => parameters.typeContrat)).toBe(true);
  }, 20_000);
  it("preserves overloaded fractional-second intervals through categorical splits", async () => {
    const input = Array.from({ length: 12800 }, (_, index) => row(`F${index}`, 0.5, index < 6400 ? "1" : "2", index % 6400 < 3200 ? "A" : "B", index % 3200 < 1600 ? "CDI" : "CDD"));
    const { collect, searches } = fixture(input);
    expect((await collect()).filter(event => event.kind === "observation")).toHaveLength(12800);
    expect(searches.some(parameters => parameters.typeContrat)).toBe(true);
    expect(searches.filter(parameters => parameters.origineOffre).every(parameters => Date.parse(parameters.maxCreationDate!) - Date.parse(parameters.minCreationDate!) === 1000)).toBe(true);
  }, 20_000);
  it("fails closed on unsplittable overloaded fractional-second bucket", async () => {
    await expect(fixture(Array.from({length:3151},(_,index) => row(`F${index}`,0.5))).collect()).rejects.toThrow("FRANCE_TRAVAIL_INCOMPLETE_COLLECTION");
  });
  it("checks cancellation after previous IDs finish before terminal manifest", async () => {
    const { transport } = fixture([]);
    const controller = new AbortController();
    const adapter = new FranceTravailAdapter(transport,{previousIds:async function* () { controller.abort(); }});
    const iterator = adapter.collect({runId:"last-abort",mode:"dry-run",checkpoint:null,signal:controller.signal})[Symbol.asyncIterator]();
    await expect(iterator.next()).rejects.toThrow();
  });
  it("reports incomplete coverage when reference partitions omit records", async () => {
    const input = Array.from({ length: 3151 }, (_, index) => row(`ID${index}`, 0, "1", "UNKNOWN"));
    expect((await fixture(input).collect()).at(-1)).toMatchObject({ kind: "manifest", manifest: {
      complete: false, observedCount: 0, completedPartitions: [], proposedCheckpoint: null,
    } });
  });
  it("fails closed for an unsplittable overloaded bucket", async () => {
    await expect(fixture(Array.from({ length: 3151 }, (_, index) => row(`ID${index}`))).collect()).rejects.toThrow("FRANCE_TRAVAIL_INCOMPLETE_COLLECTION");
  });
  it("rechecks absent IDs and emits only documented explicit deletion", async () => {
    const { collect, details } = fixture([row("CURRENT")], ["CURRENT", "OLD", "OLD"]);
    expect(await collect()).toContainEqual({ kind: "observation", observation: { kind: "deleted", sourceListingId: "OLD" } });
    expect(details).toEqual(["OLD"]);
  });
  it("retains still-open previous records absent from search", async () => {
    const { collect } = fixture([row("CURRENT")], ["OLD"], { status: 200, contentRange: null, body: row("OLD") });
    expect((await collect()).filter(event => event.kind === "observation")).toHaveLength(2);
  });
  it.each([404, 500])("never treats detail %s as deletion", async status => {
    await expect(fixture([], ["OLD"], { status, contentRange: null }).collect()).rejects.toThrow();
  });
  it("rejects date-bound root count gaps larger than one", async () => {
    const { collect, transport } = fixture([row("A"), row("B")]);
    const search = transport.search!;
    transport.search = async (parameters, signal) => parameters.minCreationDate ? makePage([]) : search(parameters, signal);
    await expect(collect()).rejects.toThrow();
  });
  it.each([
    [1, "higher"], [1, "lower"], [2, "higher"], [2, "lower"],
  ] as const)("retries a transient %s-walk %s root count using fresh samples", async (walk, direction) => {
    const input = [row("A"), row("B")];
    const { collect, transport } = fixture(input);
    const search = transport.search!;
    const calls: FranceTravailSearch[] = [];
    let roots = 0;
    transport.search = async (parameters, signal) => {
      calls.push(parameters);
      if (!parameters.minCreationDate && ++roots === walk) {
        const stale = { ...input[0], intitule: "Discarded old content" };
        return makePage(direction === "higher" ? [stale, input[1], row("DISCARDED")] : [stale]);
      }
      return search(parameters, signal);
    };
    const events = await collect();
    expect(events.filter(event => event.kind === "observation")).toHaveLength(2);
    expect(events.at(-1)).toMatchObject({ kind: "manifest", manifest: { complete: true, coverage: { passes: 2, records: 2 } } });
    expect(calls).toHaveLength(6);
    expect(roots).toBe(3);
  });
  it("accepts matching counts on the third fresh pair before traversal", async () => {
    const { collect, transport } = fixture([row("A")]);
    const search = transport.search!;
    let roots = 0;
    transport.search = async (parameters, signal) =>
      !parameters.minCreationDate && ++roots <= 2 ? makePage([row("STALE"), row("DISCARDED")]) : search(parameters, signal);
    const events = await collect();
    expect(events.filter(event => event.kind === "observation")).toHaveLength(1);
    expect(events.at(-1)).toMatchObject({ kind: "manifest", manifest: { coverage: { passes: 2, records: 1 } } });
    expect(roots).toBe(4);
  });
  it("rejects three mismatched pairs with latest counts before emitting records", async () => {
    const { adapter, transport, details } = fixture([], ["PREVIOUS"]);
    let calls = 0;
    transport.search = async parameters => {
      calls++;
      const count = parameters.minCreationDate ? 0 : 5 - Math.ceil(calls / 2);
      return makePage(Array.from({ length: count }, (_, index) => row(`ID${index}`)));
    };
    const iterator = adapter.collect({ runId: "mismatch", mode: "dry-run", checkpoint: null })[Symbol.asyncIterator]();
    await expect(iterator.next()).rejects.toMatchObject({
      coverage: { check: "date-filter-count", expected: 2, observed: 0 },
    });
    expect(calls).toBe(6);
    expect(details).toEqual([]);
  });
  it("honors cancellation during root comparison without another pair", async () => {
    const { adapter, transport } = fixture([row("A")]);
    const search = transport.search!;
    const controller = new AbortController();
    let calls = 0;
    transport.search = async (parameters, signal) => {
      calls++;
      if (parameters.minCreationDate) {
        controller.abort();
        return makePage([]);
      }
      return search(parameters, signal);
    };
    const iterator = adapter.collect({ runId: "cancel-mismatch", mode: "dry-run", checkpoint: null, signal: controller.signal })[Symbol.asyncIterator]();
    await expect(iterator.next()).rejects.toThrow();
    expect(calls).toBe(2);
  });
  it("rejects count drift larger than one during final root recheck", async () => {
    const { collect, transport } = fixture([row("A"), row("B")]);
    let roots = 0;
    const search = transport.search!;
    transport.search = async (parameters, signal) => !parameters.minCreationDate && ++roots > 1 ? makePage([]) : search(parameters, signal);
    await expect(collect()).rejects.toThrow();
  });
  it("rejects conflicting evidence across overlapping parent and child", async () => {
    const input = Array.from({ length: 3201 }, (_, index) => row(`ID${index}`, index));
    const { collect, transport } = fixture(input);
    const search = transport.search!;
    transport.search = async (parameters, signal) => {
      const page = await search(parameters, signal);
      if (parameters.minCreationDate && parameters.minCreationDate !== "0001-01-01T00:00:00Z" && page.body) {
        const body = page.body as { resultats: ReturnType<typeof row>[] };
        body.resultats = body.resultats.map(row => ({ ...row, intitule: "changed" }));
      }
      return page;
    };
    await expect(collect()).rejects.toThrow();
  });
  it.each(["identity", "content"])("rejects same-count %s drift outside first page", async change => {
    const input = Array.from({ length: 301 }, (_, index) => row(`ID${index}`, index));
    const { collect, transport } = fixture(input);
    let roots = 0;
    const search = transport.search!;
    transport.search = async (parameters, signal) => {
      if (!parameters.minCreationDate && ++roots === 2) {
        input[250] = { ...input[250], ...(change === "identity" ? { id: "REPLACED" } : { intitule: "changed" }) };
      }
      return search(parameters, signal);
    };
    await expect(collect()).rejects.toThrow("FRANCE_TRAVAIL_INCOMPLETE_COLLECTION");
  });
  it("cleans private index on early consumer return", async () => {
    const before = new Set(readdirSync(tmpdir()).filter(name => name.startsWith("mappy-ft-")));
    const { adapter } = fixture([row("A")]);
    const iterator = adapter.collect({runId:"early",mode:"dry-run",checkpoint:null})[Symbol.asyncIterator]();
    expect((await iterator.next()).value).toMatchObject({kind:"observation"});
    const created = readdirSync(tmpdir()).filter(name => name.startsWith("mappy-ft-") && !before.has(name));
    expect(created).toHaveLength(1);
    await iterator.return?.();
    expect(existsSync(join(tmpdir(),created[0]))).toBe(false);
  });
  it("cleans private index on cancellation", async () => {
    const before = new Set(readdirSync(tmpdir()).filter(name => name.startsWith("mappy-ft-")));
    const { adapter, transport } = fixture([row("A")]);
    const controller = new AbortController();
    const search = transport.search!;
    transport.search = async (parameters, signal) => { controller.abort(); return search(parameters,signal); };
    const iterator = adapter.collect({runId:"cancel",mode:"dry-run",checkpoint:null,signal:controller.signal})[Symbol.asyncIterator]();
    await expect(iterator.next()).rejects.toThrow();
    expect(readdirSync(tmpdir()).filter(name => name.startsWith("mappy-ft-") && !before.has(name))).toEqual([]);
  });
  it("quarantines unidentified or malformed leaf records without publishing them", async () => {
    for (const invalid of [{ ...row("A"), id: "bad id" }, { ...row("A"), intitule: "" }]) {
      const events = await fixture([invalid]).collect();
      expect(events.filter(event => event.kind === "observation")).toHaveLength(1);
      expect(events[0]).toMatchObject({ kind: "observation", observation: { kind: "rejected" } });
      expect(events.at(-1)).toMatchObject({ kind: "manifest", manifest: { complete: false, proposedCheckpoint: null } });
    }
  });
});

describe("incremental France Travail traversal", () => {
  it("selects updated records with second overlap and never reconciles previous IDs", async () => {
    const old = {...row("OLD"), dateActualisation:"2026-01-01T00:00:00Z"};
    const changed = {...row("CHANGED"), dateActualisation:"2026-01-02T00:00:00.250Z"};
    const overlap = {...row("OVERLAP"), dateActualisation:"2026-01-01T23:59:59.500Z"};
    const ambiguous = row("AMBIGUOUS");
    const test = fixture([old,changed,overlap,ambiguous], ["MISSING"], undefined, "incremental");
    const events = await test.collect("2026-01-02T00:00:00.750Z");
    expect(events.filter(event => event.kind === "observation").map(event => event.kind === "observation" && event.observation.sourceListingId).sort()).toEqual(["AMBIGUOUS","CHANGED","OVERLAP"]);
    expect(test.details).toEqual([]);
    expect(events.at(-1)).toMatchObject({kind:"manifest",manifest:{scope:"incremental",complete:true,observedCount:3}});
    const manifest = events.at(-1);
    if (manifest?.kind !== "manifest") throw new Error("EXPECTED_MANIFEST");
    expect(manifest.manifest.coverage).toBeUndefined();
    expect(manifest.manifest.reconciliation).toBeUndefined();
    expect(test.searches.every(query => Object.keys(query).every(key => !key.includes("Actualisation")))).toBe(true);
  });
  it("emits all records without a committed checkpoint, and no records for unchanged valid dates", async () => {
    const rows = [{...row("OLD"),dateActualisation:"2026-01-01T00:00:00Z"}];
    const test = fixture(rows, [], undefined, "incremental");
    expect((await test.collect()).filter(event => event.kind === "observation")).toHaveLength(1);
    expect((await test.collect("2026-01-02T00:00:00Z")).at(-1)).toMatchObject({kind:"manifest",manifest:{complete:true,observedCount:0}});
  });
  it("rejects invalid checkpoint instead of skipping records", async () => {
    await expect(fixture([row("OLD")], [], undefined, "incremental").collect("invalid")).rejects.toThrow("FRANCE_TRAVAIL_INCOMPLETE_COLLECTION");
  });
});

it("reports incomplete coverage with neutral typed failure evidence", async () => {
  const test=fixture([row("ID1")]);
  test.transport.search=async()=>({status:200,contentRange:"offres 0-0/2",body:{resultats:[row("ID1")]}});
  await expect(test.collect()).rejects.toMatchObject({reason:"coverage-incomplete",httpStatus:undefined,message:"FRANCE_TRAVAIL_INCOMPLETE_COLLECTION"});
});

it("accepts documented 206 terminal pages without inferring status from offset", async () => {
  const test=fixture([row("ID1")]);
  const search=test.transport.search!;
  test.transport.search=async(parameters,signal)=>({...await search(parameters,signal),status:206});
  expect((await test.collect()).at(-1)).toMatchObject({kind:"manifest",manifest:{complete:true,observedCount:1}});
});
it("accepts bodyless headerless 204 date partitions while preserving parent proof", async () => {
  const input=Array.from({length:3201},(_,index)=>row(`ID${index}`,index));
  const test=fixture(input);
  const search=test.transport.search!;
  let empty=0;
  test.transport.search=async(parameters,signal)=>{
    const page=await search(parameters,signal);
    if(page.status===204){empty++;return {status:204,contentRange:null};}
    return page;
  };
  expect((await test.collect()).at(-1)).toMatchObject({kind:"manifest",manifest:{complete:true,observedCount:3201}});
  expect(empty).toBeGreaterThan(0);
});

it.each([{contentRange:"*/1"},{contentRange:"offres 0-0/1"},{body:{resultats:[]}}])("rejects contradictory empty 204 evidence %j", async extra => {
  const test=fixture([]);
  test.transport.search=async()=>({status:204,contentRange:null,...extra});
  await expect(test.collect()).rejects.toMatchObject({reason:"coverage-incomplete"});
});
it("rejects 204 on later pagination page", async () => {
  const test=fixture(Array.from({length:151},(_,index)=>row(`ID${index}`)));
  const search=test.transport.search!;
  test.transport.search=async(parameters,signal)=>parameters.range ? {status:204,contentRange:null} : search(parameters,signal);
  await expect(test.collect()).rejects.toMatchObject({reason:"coverage-incomplete"});
});

describe("short-page recovery", () => {
  it.each(["unfiltered root", "bounded root", "later page"])("retries the identical %s query and discards incomplete samples", async target => {
    const input = Array.from({ length: 301 }, (_, index) => row(`ID${index}`, index));
    const { collect, transport } = fixture(input);
    const search = transport.search!;
    const matchingCalls: FranceTravailSearch[] = [];
    transport.search = async (parameters, signal) => {
      const page = await search(parameters, signal);
      const matches = target === "unfiltered root" ? !parameters.minCreationDate
        : target === "bounded root" ? !!parameters.minCreationDate && !parameters.range
        : parameters.range === "150-299";
      if (matches) {
        matchingCalls.push({ ...parameters });
        if (matchingCalls.length <= 2) {
          const first = target === "later page" ? 150 : 0;
          page.body = { resultats: [row("DISCARDED"), ...input.slice(first + 1, first + 149)] };
        }
      }
      return page;
    };
    const events = await collect();
    const ids = events.flatMap(event => event.kind === "observation" && event.observation.kind === "listing" ? [event.observation.sourceListingId] : []);
    expect(ids.sort()).toEqual(input.map(record => record.id).sort());
    expect(events.at(-1)).toMatchObject({ kind: "manifest", manifest: { complete: true, coverage: { passes: 2, records: 301 } } });
    expect(matchingCalls).toHaveLength(4);
    expect(matchingCalls.every(parameters => JSON.stringify(parameters) === JSON.stringify(matchingCalls[0]))).toBe(true);
  });
  it("fails after three short responses with latest counts and no emitted records", async () => {
    const { adapter, transport } = fixture([]);
    let calls = 0;
    transport.search = async () => {
      const count = [149, 147, 148][calls++];
      return { status: 206, contentRange: "offres 0-149/301", body: { resultats: Array.from({ length: count }, (_, index) => row(`ID${index}`)) } };
    };
    const iterator = adapter.collect({ runId: "short-exhausted", mode: "dry-run", checkpoint: null })[Symbol.asyncIterator]();
    await expect(iterator.next()).rejects.toMatchObject({ coverage: { check: "page-length", expected: 150, observed: 148 } });
    expect(calls).toBe(3);
  });
  it("honors cancellation after a short response without retrying", async () => {
    const { adapter, transport } = fixture([]);
    const controller = new AbortController();
    let calls = 0;
    transport.search = async () => {
      calls++;
      controller.abort(new Error("TEST_CANCELLED"));
      return { status: 200, contentRange: "offres 0-1/2", body: { resultats: [row("A")] } };
    };
    const iterator = adapter.collect({ runId: "short-cancelled", mode: "dry-run", checkpoint: null, signal: controller.signal })[Symbol.asyncIterator]();
    await expect(iterator.next()).rejects.toThrow("TEST_CANCELLED");
    expect(calls).toBe(1);
  });
  it("rejects more than one excess row immediately without retrying", async () => {
    const { collect, transport } = fixture([]);
    let calls = 0;
    transport.search = async () => {
      calls++;
      return { status: 206, contentRange: "offres 0-149/301", body: { resultats: Array.from({ length: 152 }, (_, index) => row(`ID${index}`)) } };
    };
    await expect(collect()).rejects.toMatchObject({ coverage: { check: "page-length", expected: 150, observed: 152 } });
    expect(calls).toBe(1);
  });
  it("rejects total drift in a full replacement page", async () => {
    const input = Array.from({ length: 301 }, (_, index) => row(`ID${index}`, index));
    const { collect, transport } = fixture(input);
    const search = transport.search!;
    let retries = 0;
    transport.search = async (parameters, signal) => {
      const page = await search(parameters, signal);
      if (parameters.range === "150-299") {
        retries++;
        if (retries === 1) page.body = { resultats: input.slice(150, 299) };
        else page.contentRange = "offres 150-299/303";
      }
      return page;
    };
    await expect(collect()).rejects.toMatchObject({ coverage: { check: "page-total-changed", expected: 301, observed: 303 } });
    expect(retries).toBe(2);
  });
  it("retains validated publication-day observations when provider page totals grow, with incomplete coverage only", async () => {
    const input = Array.from({ length: 301 }, (_, index) => row(`ID${index}`, index));
    const window = { from: "2026-01-01T00:00:00Z", to: "2026-01-02T00:00:00Z", endExclusive: true as const };
    const { collect, transport, details, searches } = fixture(input, ["MISSING"], undefined, "incremental", window);
    const search = transport.search!;
    transport.search = async (parameters, signal) => {
      const page = await search(parameters, signal);
      if (parameters.range === "150-299") page.contentRange = "offres 150-299/303";
      if (parameters.range === "300-300") { page.contentRange = "offres 300-300/303"; page.status = 206; }
      return page;
    };
    const events = await collect();
    expect(events.filter(event => event.kind === "observation")).toHaveLength(301);
    expect(events.at(-1)).toMatchObject({ kind: "manifest", manifest: { scope: "incremental", complete: false,
      observedCount: 301, proposedCheckpoint: null, completedPartitions: [] } });
    expect(events.at(-1)).not.toHaveProperty("manifest.coverage");
    expect(events.at(-1)).not.toHaveProperty("manifest.reconciliation");
    expect(details).toEqual([]);
    expect(searches).toHaveLength(3);
  });
  it("keeps the first validated day observation when an overlapping page changes the same identity", async () => {
    const input = Array.from({ length: 301 }, (_, index) => row(`ID${index}`, index));
    const window = { from: "2026-01-01T00:00:00Z", to: "2026-01-02T00:00:00Z", endExclusive: true as const };
    const { collect, transport, details } = fixture(input, ["MISSING"], undefined, "incremental", window);
    const search = transport.search!;
    transport.search = async (parameters, signal) => {
      const page = await search(parameters, signal);
      if (parameters.range === "150-299") page.body = { resultats: [{ ...input[0], intitule: "Changed later" }, ...input.slice(151,300)] };
      return page;
    };
    const events = await collect();
    const observations = events.flatMap(event => event.kind === "observation" ? [event.observation] : []);
    expect(observations).toHaveLength(300);
    expect(observations.filter(value => value.sourceListingId === "ID0")).toEqual([
      expect.objectContaining({ kind: "listing", values: expect.objectContaining({ title: "Job ID0" }) }),
    ]);
    expect(events.at(-1)).toMatchObject({ kind: "manifest", manifest: { complete: false, proposedCheckpoint: null, completedPartitions: [] } });
    expect(details).toEqual([]);
  });
  it("marks a day incomplete when a parent sample changes before its leaf is observed", async () => {
    const input = Array.from({ length: 3201 }, (_, index) => row(`ID${index}`, index));
    const window = { from: "2026-01-01T00:00:00Z", to: "2026-01-02T00:00:00Z", endExclusive: true as const };
    const { collect, transport } = fixture(input, [], undefined, "incremental", window);
    const search = transport.search!; let calls = 0;
    transport.search = async (parameters, signal) => {
      const page = await search(parameters, signal);
      if (++calls > 1 && page.body && typeof page.body === "object" && "resultats" in page.body) {
        const values = page.body.resultats;
        if (Array.isArray(values)) page.body = { resultats: values.map(value => value.id === "ID0" ? { ...value, intitule: "Changed before observation" } : value) };
      }
      return page;
    };
    const events = await collect();
    expect(events.filter(event => event.kind === "observation")).toHaveLength(3201);
    expect(events.at(-1)).toMatchObject({ kind: "manifest", manifest: { complete: false, proposedCheckpoint: null, completedPartitions: [] } });
  });
});

describe("observations with one-record count differences", () => {
  it("advances past a full page of unidentified rows using the advertised range", async () => {
    const input = Array.from({ length: 151 }, (_, index) => row(`ID${index}`, index));
    const { collect, transport, searches } = fixture(input);
    const search = transport.search!;
    transport.search = async (parameters, signal) => {
      const page = await search(parameters, signal);
      if (!parameters.range) page.body = { resultats: input.slice(0, 150).map((record, index) => ({ ...record, id: `unsafe ${index}` })) };
      return page;
    };
    const events = await collect();
    expect(events.filter(event => event.kind === "observation" && event.observation.kind === "rejected")).toHaveLength(150);
    expect(events.filter(event => event.kind === "observation" && event.observation.kind === "listing")).toHaveLength(1);
    expect(searches.filter(parameters => parameters.range === "150-150")).toHaveLength(1);
    expect(events.at(-1)).toMatchObject({ kind: "manifest", manifest: { complete: false, observedCount: 151 } });
  });
  it.each([
    ["missing identity", { intitule: "PRIVATE_REJECTED_BODY" }, null],
    ["unsafe identity", { ...row("https://private.invalid/?token=PRIVATE_TOKEN"), description: "PRIVATE_REJECTED_BODY" }, null],
    ["oversized identity", row("X".repeat(513)), null],
    ["invalid row", null, null],
    ["missing title", { ...row("ID150"), intitule: "", description: "PRIVATE_REJECTED_BODY" }, "ID150"],
  ])("quarantines a later %s without losing valid observations", async (_kind, invalid, identity) => {
    const input = Array.from({ length: 151 }, (_, index) => row(`ID${index}`, index));
    const { collect, transport, details } = fixture(input, ["PREVIOUS"]);
    const search = transport.search!;
    transport.search = async (parameters, signal) => {
      const page = await search(parameters, signal);
      if (parameters.range === "150-150") page.body = { resultats: [invalid] };
      return page;
    };
    const events = await collect();
    expect(events.filter(event => event.kind === "observation" && event.observation.kind === "listing")).toHaveLength(150);
    expect(events.filter(event => event.kind === "observation" && event.observation.kind === "rejected")).toEqual([
      { kind: "observation", observation: { kind: "rejected", sourceListingId: identity,
        code: identity === null ? "invalid-record" : "missing-required-field" } },
    ]);
    expect(events.at(-1)).toMatchObject({ kind: "manifest", manifest: {
      complete: false, observedCount: 151, completedPartitions: [], proposedCheckpoint: null,
    } });
    expect(JSON.stringify(events)).not.toMatch(/PRIVATE_REJECTED_BODY|PRIVATE_TOKEN|private\.invalid/);
    expect(details).toEqual([]);
  });
  it.each([-3, 3])("retains observed partition records when aggregate count differs by %s", async difference => {
    const input = Array.from({ length: 3201 }, (_, index) => row(`ID${index}`, index));
    const partitionRows = difference < 0 ? input.slice(0, difference)
      : [...input, ...Array.from({ length: difference }, (_, index) => row(`EXTRA${index}`, 3201 + index))];
    const { collect, transport, details } = fixture(input, ["PREVIOUS"]);
    const search = transport.search!;
    transport.search = async (parameters, signal) => {
      if (!parameters.minCreationDate || (parameters.minCreationDate === "0001-01-01T00:00:00Z" && parameters.maxCreationDate === "9999-12-31T23:59:59Z"))
        return search(parameters, signal);
      return makePage(partitionRows.filter(record => Date.parse(record.dateCreation) >= Date.parse(parameters.minCreationDate!) &&
        Date.parse(record.dateCreation) <= Date.parse(parameters.maxCreationDate!)), parameters.range);
    };
    const events = await collect();
    const ids = events.flatMap(event => event.kind === "observation" && event.observation.kind === "listing" ? [event.observation.sourceListingId] : []);
    expect(ids.sort()).toEqual(partitionRows.map(record => record.id).sort());
    const terminal = events.at(-1);
    expect(terminal).toMatchObject({ kind: "manifest", manifest: { complete: false, observedCount: partitionRows.length,
      completedPartitions: [], proposedCheckpoint: null } });
    if (terminal?.kind !== "manifest") throw new Error("EXPECTED_MANIFEST");
    expect(terminal.manifest.coverage).toBeUndefined();
    expect(terminal.manifest.reconciliation).toBeUndefined();
    expect(details).toEqual([]);
  });
  it("rejects changed present samples despite an aggregate deficit of three", async () => {
    const input = Array.from({ length: 451 }, (_, index) => row(`ID${index}`, index));
    const { collect, transport } = fixture(input);
    const search = transport.search!;
    transport.search = async (parameters, signal) => {
      const page = await search(parameters, signal);
      if (parameters.minCreationDate && !parameters.range)
        page.body = { resultats: [{ ...input[0], intitule: "Changed sample" }, ...input.slice(1, 150)] };
      if (parameters.range) {
        const [first, last] = parameters.range.split("-").map(Number);
        page.body = { resultats: input.slice(first, last) };
      }
      return page;
    };
    await expect(collect()).rejects.toMatchObject({ coverage: { check: "record-changed" } });
  });
  it.each([
    ["bounded root", -1], ["bounded root", 1], ["later page", -1], ["later page", 1],
  ] as const)("retains valid rows from %s with difference %s as partial", async (target, difference) => {
    const input = Array.from({ length: 301 }, (_, index) => row(`ID${index}`, index));
    const { collect, transport, searches, details } = fixture(input, ["PREVIOUS"]);
    const search = transport.search!;
    let anomalousCalls = 0;
    transport.search = async (parameters, signal) => {
      const page = await search(parameters, signal);
      if (target === "bounded root" ? !!parameters.minCreationDate && !parameters.range : parameters.range === "150-299") {
        anomalousCalls++;
        const first = target === "later page" ? 150 : 0;
        page.body = { resultats: input.slice(first, first + 150 + difference) };
      }
      return page;
    };
    const events = await collect();
    const observed = events.flatMap(event => event.kind === "observation" && event.observation.kind === "listing" ? [event.observation.sourceListingId] : []);
    const missing = target === "later page" ? "ID299" : "ID149";
    expect(observed.sort()).toEqual(input.filter(record => difference > 0 || record.id !== missing).map(record => record.id).sort());
    expect(new Set(observed).size).toBe(observed.length);
    const terminal = events.at(-1);
    expect(terminal).toMatchObject({ kind: "manifest", manifest: { complete: false, proposedCheckpoint: null, completedPartitions: [], observedCount: difference < 0 ? 300 : 301 } });
    if (terminal?.kind !== "manifest") throw new Error("EXPECTED_MANIFEST");
    expect(terminal.manifest.coverage).toBeUndefined();
    expect(terminal.manifest.reconciliation).toBeUndefined();
    expect(anomalousCalls).toBe(3);
    expect(searches.filter(parameters => !parameters.minCreationDate)).toHaveLength(1);
    expect(searches.some(parameters => parameters.range === "300-300")).toBe(true);
    expect(details).toEqual([]);
  });
  it.each([1, -1])("retains observed listings when persistent root counts differ by %s", async difference => {
    const input = [row("A"), row("B")];
    const { collect, transport, details } = fixture(input, ["PREVIOUS"]);
    const search = transport.search!;
    transport.search = async (parameters, signal) => !parameters.minCreationDate
      ? makePage(difference > 0 ? [...input, row("UNBOUNDED")] : input.slice(0, 1)) : search(parameters, signal);
    const events = await collect();
    expect(events.filter(event => event.kind === "observation")).toHaveLength(2);
    expect(events.at(-1)).toMatchObject({ kind: "manifest", manifest: { complete: false, proposedCheckpoint: null } });
    expect(details).toEqual([]);
  });
  it("marks a one-record count difference first discovered in walk two as partial", async () => {
    const { collect, transport } = fixture([row("A"), row("B")]);
    const search = transport.search!;
    let roots = 0;
    transport.search = async (parameters, signal) => !parameters.minCreationDate && ++roots > 1 ? makePage([row("A")]) : search(parameters, signal);
    const events = await collect();
    expect(events.filter(event => event.kind === "observation")).toHaveLength(2);
    expect(events.at(-1)).toMatchObject({ kind: "manifest", manifest: { complete: false, proposedCheckpoint: null } });
  });
  it("rejects conflicting present samples after a root count discrepancy", async () => {
    const { collect, transport } = fixture([row("A"), row("B")]);
    const search = transport.search!;
    transport.search = async (parameters, signal) => !parameters.minCreationDate
      ? makePage([{ ...row("A"), intitule: "Conflicting sample" }]) : search(parameters, signal);
    await expect(collect()).rejects.toMatchObject({ coverage: { check: "record-changed" } });
  });
  it.each([false, true])("checks shared content when complete traversal counts differ by one (changed=%s)", async changed => {
    const input = [row("A"), row("B")];
    const { collect, transport } = fixture(input);
    const search = transport.search!;
    let roots = 0;
    transport.search = async (parameters, signal) => {
      if (!parameters.minCreationDate && ++roots === 2) {
        if (changed) input[0] = { ...input[0], intitule: "Changed between walks" };
        input.push(row("C"));
      }
      return search(parameters, signal);
    };
    if (changed) await expect(collect()).rejects.toMatchObject({ coverage: { check: "record-changed" } });
    else expect((await collect()).at(-1)).toMatchObject({ kind: "manifest", manifest: { complete: false, observedCount: 2 } });
  });
  it("quarantines invalid extra rows even when the length difference is one", async () => {
    const { collect, transport } = fixture([row("A")]);
    transport.search = async () => ({ status: 200, contentRange: "offres 0-0/1", body: { resultats: [row("A"), row("invalid id")] } });
    const events = await collect();
    expect(events.filter(event => event.kind === "observation")).toHaveLength(2);
    expect(events).toContainEqual({ kind: "observation", observation: { kind: "rejected", sourceListingId: null, code: "invalid-record" } });
    expect(events.at(-1)).toMatchObject({ kind: "manifest", manifest: { complete: false, observedCount: 2 } });
    expect(JSON.stringify(events)).not.toContain("invalid id");
  });
  it("keeps a large partition omission incomplete after a one-row page discrepancy", async () => {
    const input = Array.from({ length: 3201 }, (_, index) => row(`ID${index}`, index));
    const { collect, transport } = fixture(input);
    const search = transport.search!;
    transport.search = async (parameters, signal) => {
      if (!parameters.minCreationDate) return search(parameters, signal);
      if (parameters.minCreationDate === "0001-01-01T00:00:00Z" && parameters.maxCreationDate === "9999-12-31T23:59:59Z") {
        const page = await search(parameters, signal);
        page.body = { resultats: input.slice(0, 149) };
        return page;
      }
      return makePage([]);
    };
    expect((await collect()).at(-1)).toMatchObject({ kind: "manifest", manifest: {
      complete: false, observedCount: 0, completedPartitions: [], proposedCheckpoint: null,
    } });
  });
});

describe("safe coverage check diagnostics", () => {
  it("classifies page-length without retaining Source payload", async () => {
    const test = fixture([row("PRIVATEID")]);
    test.transport.search = async () => ({
      status: 200,
      contentRange: "offres 0-2/3",
      body: {
        resultats: [
          {
            ...row("PRIVATEID"),
            intitule: "Private Source title",
            description: "Private body",
          },
        ],
      },
    });
    let failure: unknown;
    try {
      await test.collect();
    } catch (error) {
      failure = error;
    }
    expect(failure).toMatchObject({
      reason: "coverage-incomplete",
      message: "FRANCE_TRAVAIL_INCOMPLETE_COLLECTION",
      coverage: { check: "page-length", expected: 3, observed: 1 },
    });
    expect(JSON.stringify(failure)).not.toMatch(
      /PRIVATEID|Private Source title|Private body|resultats/,
    );
  });
  it("classifies unfiltered versus date-bound count mismatch", async () => {
    const test = fixture([row("A"), row("B")]);
    const search = test.transport.search!;
    test.transport.search = async (parameters, signal) =>
      parameters.minCreationDate ? makePage([]) : search(parameters, signal);
    await expect(test.collect()).rejects.toMatchObject({
      coverage: { check: "date-filter-count", expected: 2, observed: 0 },
    });
  });
  it("reports incomplete categorical membership without a coverage proof", async () => {
    const test = fixture(
      Array.from({ length: 3151 }, (_, index) =>
        row(`ID${index}`, 0, "1", "UNKNOWN"),
      ),
    );
    const terminal = (await test.collect()).at(-1);
    expect(terminal).toMatchObject({ kind: "manifest", manifest: { complete: false, observedCount: 0 } });
    if (terminal?.kind !== "manifest") throw new Error("EXPECTED_MANIFEST");
    expect(terminal.manifest.coverage).toBeUndefined();
  });
  it("classifies changed overlapping record content", async () => {
    const test = fixture(
      Array.from({ length: 3201 }, (_, index) => row(`ID${index}`, index)),
    );
    const search = test.transport.search!;
    test.transport.search = async (parameters, signal) => {
      const page = await search(parameters, signal);
      if (
        parameters.minCreationDate &&
        parameters.minCreationDate !== "0001-01-01T00:00:00Z" &&
        page.body
      ) {
        const body = page.body as { resultats: ReturnType<typeof row>[] };
        body.resultats = body.resultats.map((record) => ({
          ...record,
          intitule: "Private changed title",
        }));
      }
      return page;
    };
    await expect(test.collect()).rejects.toMatchObject({
      coverage: { check: "record-changed" },
    });
  });
  it.each(["identity", "content"])(
    "classifies equal-count %s difference between full traversals",
    async (change) => {
      const input = Array.from({ length: 301 }, (_, index) =>
        row(`PRIVATEID${index}`, index),
      );
      const test = fixture(input),
        search = test.transport.search!;
      let roots = 0;
      test.transport.search = async (parameters, signal) => {
        if (!parameters.minCreationDate && ++roots === 2)
          input[250] = {
            ...input[250],
            ...(change === "identity"
              ? { id: "PRIVATEreplacement" }
              : { intitule: "Private changed title" }),
          };
        return search(parameters, signal);
      };
      await expect(test.collect()).rejects.toMatchObject({
        coverage: { check: "traversals-differ", expected: 301, observed: 301 },
      });
    },
  );
  it("omits unsafe unbounded counts and classifies range geometry", async () => {
    const test = fixture([]);
    test.transport.search = async () => ({
      status: 200,
      contentRange: "offres 0-0/999999999999999999999",
      body: { resultats: [row("PRIVATEID")] },
    });
    await expect(test.collect()).rejects.toMatchObject({
      coverage: { check: "page-range" },
    });
  });
});
