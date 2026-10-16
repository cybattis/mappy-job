import { describe, expect, it, vi } from "vitest";
import type { SourceRegistryEntry } from "../../modules/source-ingestion/permission.js";
import { collectFranceTravail, runCollectFranceTravailCommand } from "./collect-france-travail.js";

const approved: SourceRegistryEntry = {
  source_key: "france-travail", display_name: "France Travail", permission_status: "approved",
  terms_version: "placeholder", allowed_operations: "authenticated API ingestion",
  permitted_domains: "api.francetravail.io", cadence: "manual",
  retention_policy: "normalized fields only", attribution: "France Travail",
};
const env = { FRANCE_TRAVAIL_CLIENT_ID: "fake-client-id", FRANCE_TRAVAIL_CLIENT_SECRET: "fake-client-secret" };
const token = (): Response => Response.json({ access_token: "fake-token", token_type: "Bearer", expires_in: 3600 });
const listing = (): Response => Response.json({ resultats: [{
  id: "RAW_ID_MUST_NOT_ESCAPE", intitule: "RAW_TITLE_MUST_NOT_ESCAPE", description: "fake-client-secret fake-token",
}] }, { headers: { "content-range": "offres 0-0/1" } });
const fakeFetch = (responses: Response[]) => vi.fn<typeof globalThis.fetch>(async () => {
  const response = responses.shift();
  if (!response) throw new Error("fake-client-secret");
  return response;
});

describe("explicit manual France Travail collection", () => {
  it("returns only counts/flags, never raw listing values, credentials, token or full sync claim", async () => {
    const fetch = fakeFetch([token(), listing()]);
    const readRegistry = vi.fn(async () => approved);
    const output = await runCollectFranceTravailCommand(["--manual"], { readRegistry, env, fetch });
    expect(output).toBe('FRANCE_TRAVAIL_COLLECTION: {"source":"france-travail","mode":"manual","status":"incomplete","complete":false,"observed":1,"listings":1,"rejected":0,"retrievalFailures":0,"boundedPartitionCovered":true,"canonicalMutation":false}');
    for (const secret of ["RAW_ID_MUST_NOT_ESCAPE", "RAW_TITLE_MUST_NOT_ESCAPE", "fake-client-id", "fake-client-secret", "fake-token"]) {
      expect(output).not.toContain(secret);
    }
    expect(readRegistry).toHaveBeenCalledTimes(2);
  });

  it.each([{ args: [] }, { args: ["--scheduled"] }, { args: ["--manual", "--full"] }, { args: ["--manual", "--manual"] }])(
    "requires only explicit --manual args $args before registry or network", async ({ args }) => {
      const readRegistry = vi.fn(async () => approved);
      const fetch = fakeFetch([]);
      await expect(runCollectFranceTravailCommand(args, { readRegistry, env, fetch }))
        .rejects.toThrow("FRANCE_TRAVAIL_MANUAL_FLAG_REQUIRED");
      expect(readRegistry).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
    });

  it.each([undefined, { ...approved, permission_status: "revoked" }, { ...approved, permission_status: "paused" },
    { ...approved, source_key: "la-bonne-alternance" }, { ...approved, permitted_domains: "evil.example" },
    { ...approved, allowed_operations: "scrape" }])("blocks missing/revoked/invalid registry without token auth", async (entry) => {
    const fetch = fakeFetch([]);
    await expect(runCollectFranceTravailCommand(["--manual"], { readRegistry: async () => entry, env, fetch }))
      .rejects.toThrow("FRANCE_TRAVAIL_COLLECTION_FAILED");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rereads registry and blocks revocation after authentication", async () => {
    let entry = approved;
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      entry = { ...approved, permission_status: "revoked" };
      return token();
    });
    await expect(collectFranceTravail({ readRegistry: async () => entry, env, fetch }))
      .rejects.toThrow("FRANCE_TRAVAIL_COLLECTION_FAILED");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("reports adapter rejection only as safe counts", async () => {
    const fetch = fakeFetch([token(), Response.json({ resultats: [{ id: "RAW_ID", intitule: null }] }, {
      headers: { "content-range": "offres 0-0/1" },
    })]);
    const result = await collectFranceTravail({ readRegistry: async () => approved, env, fetch });
    expect(result).toMatchObject({ observed: 1, listings: 0, rejected: 1, complete: false, boundedPartitionCovered: false });
    expect(JSON.stringify(result)).not.toContain("RAW_ID");
  });

  it("no runtime credentials means no network; sanitized command failure", async () => {
    const fetch = fakeFetch([]);
    await expect(runCollectFranceTravailCommand(["--manual"], { readRegistry: async () => approved, env: {}, fetch }))
      .rejects.toThrow("FRANCE_TRAVAIL_COLLECTION_FAILED");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("sanitizes registry exceptions as command failure", async () => {
    const fetch = fakeFetch([]);
    const error = await runCollectFranceTravailCommand(["--manual"], {
      readRegistry: async () => { throw new Error("fake-client-secret"); }, env, fetch,
    }).catch((caught: unknown) => caught);
    expect(String(error)).toBe("Error: FRANCE_TRAVAIL_COLLECTION_FAILED");
    expect(error).not.toHaveProperty("cause");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("fails rather than reporting success after a later page retrieval failure", async () => {
    const rows = Array.from({ length: 150 }, (_, id) => ({ id: String(id), intitule: "RAW_TITLE" }));
    const fetch = fakeFetch([token(), Response.json({ resultats: rows }, {
      status: 206, headers: { "content-range": "offres 0-149/151" },
    })]);
    const error = await runCollectFranceTravailCommand(["--manual"], {
      readRegistry: async () => approved, env, fetch,
    }).catch((caught: unknown) => caught);
    expect(String(error)).toBe("Error: FRANCE_TRAVAIL_COLLECTION_FAILED");
    expect(error).not.toHaveProperty("cause");
    expect(fetch).toHaveBeenCalledTimes(5);
    expect(fetch.mock.calls.slice(2).map(([url]) => new URL(String(url)).searchParams.get("range")))
      .toEqual(["150-150", "150-150", "150-150"]);
    expect(fetch.mock.calls.filter(([url]) => String(url).includes("/access_token"))).toHaveLength(1);
  });

  it("sanitizes cancellation exception reason", async () => {
    const controller = new AbortController();
    controller.abort(new Error("fake-client-secret"));
    const fetch = fakeFetch([]);
    await expect(collectFranceTravail({ readRegistry: async () => approved, env, fetch, signal: controller.signal }))
      .rejects.toThrow("FRANCE_TRAVAIL_COLLECTION_FAILED");
    expect(fetch).not.toHaveBeenCalled();
  });
});
