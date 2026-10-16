import { AdapterFailure } from "./adapter.js";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFranceTravailTransport, franceTravailCredentialsFromEnv,
  FRANCE_TRAVAIL_SEARCH_URL, FRANCE_TRAVAIL_TOKEN_URL } from "./france-travail-transport.js";

vi.mock("node:timers/promises", () => ({ setTimeout: vi.fn(async () => undefined) }));
const CLIENT_ID = "fake-client-id";
const SECRET = "fake-client-secret";
const TOKEN = "fake-access-token";
const credentials = () => ({ clientId: CLIENT_ID, clientSecret: SECRET });
const tokenResponse = (token = TOKEN, expires = 3600): Response => Response.json({
  access_token: token, token_type: "Bearer", expires_in: expires,
});
const searchResponse = (): Response => Response.json({ resultats: [{ id: "123", intitule: "Test" }] }, {
  headers: { "content-range": "offres 0-0/1" },
});
function setup(responses: Response[]) {
  const authorize = vi.fn(async () => {});
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    const response = responses.shift();
    if (!response) throw new Error(`unexpected network ${SECRET}`);
    return response;
  });
  const transport = createFranceTravailTransport({ authorize, credentials, fetch });
  return { authorize, fetch, transport };
}

afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

it("uses fixed exhaustive search, detail and reference routes with one cached token", async () => {
  const { transport, fetch, authorize } = setup([tokenResponse(), searchResponse(), Response.json({ id: "123AB" }),
    new Response(null, { status: 204 }), Response.json([{ code: "A1234", libelle: "Test" }])]);
  await transport.search({ minCreationDate: "2026-01-01T00:00:00Z", maxCreationDate: "2026-01-02T00:00:00Z",
    origineOffre: "1", codeROME: "A1234", typeContrat: "CDI" });
  const url = new URL(String(fetch.mock.calls[1][0]));
  expect(url.searchParams.get("range")).toBe("0-149");
  expect(url.searchParams.get("sort")).toBe("1");
  expect(url.searchParams.get("codeROME")).toBe("A1234");
  expect(await transport.detail("123AB")).toEqual({ status: 200, contentRange: null, body: { id: "123AB" } });
  expect(await transport.detail("456AB")).toEqual({ status: 204, contentRange: null });
  expect(await transport.references("metiers")).toEqual([{ code: "A1234", libelle: "Test" }]);
  expect(fetch.mock.calls[2][0]).toBe("https://api.francetravail.io/partenaire/offresdemploi/v2/offres/123AB");
  expect(fetch.mock.calls[4][0]).toBe("https://api.francetravail.io/partenaire/offresdemploi/v2/referentiel/metiers");
  expect(authorize).toHaveBeenCalledTimes(5);
});

it("uses validated exhaustive pagination range without accepting arbitrary query values", async () => {
  const {transport,fetch} = setup([tokenResponse(),searchResponse()]);
  await transport.search({range:"3000-3149",typeContrat:"CDI"});
  const url = new URL(String(fetch.mock.calls[1][0]));
  expect(url.searchParams.get("range")).toBe("3000-3149");
  expect([...url.searchParams.keys()].sort()).toEqual(["range","sort","typeContrat"]);
});

it.each(["0-150","3001-3149","3000-3150","150-149","-1-149","0-149&token=secret"])("rejects exhaustive range %s before authentication", async range => {
  const {transport,fetch} = setup([]);
  await expect(async () => transport.search({range})).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_RANGE");
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  { minCreationDate: "2026-01-01T00:00:00Z" },
  { minCreationDate: "2026-02-30T00:00:00Z", maxCreationDate: "2026-03-01T00:00:00Z" },
  { minCreationDate: "2026-01-02T00:00:00Z", maxCreationDate: "2026-01-01T00:00:00Z" },
  { minCreationDate: "2026-01-01T00:00Z", maxCreationDate: "2026-01-02T00:00:00Z" },
  { codeROME: "A1234?secret" }, { typeContrat: "CDI,CDD" }, { origineOffre: "3" }, { endpoint: "https://secret" },
])("rejects unsupported exhaustive search before fetching", async (parameters) => {
  const { transport, fetch } = setup([]);
  await expect(async () => transport.search(parameters as never)).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_RANGE");
  expect(fetch).not.toHaveBeenCalled();
});

it("refreshes detail401 and does not treat detail404 as missing", async () => {
  const { transport, authorize } = setup([tokenResponse(), new Response(null, { status: 401 }), tokenResponse("new-token"),
    new Response(null, { status: 404 })]);
  await expect(transport.detail("123AB")).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_HTTP");
  expect(authorize).toHaveBeenCalledTimes(4);
});

it("rejects unsafe IDs and unsupported reference kinds before network access", async () => {
  const { transport, fetch } = setup([]);
  await expect(async () => transport.detail("id?secret=token")).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_RANGE");
  await expect(transport.references("../offres" as never)).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_RANGE");
  expect(fetch).not.toHaveBeenCalled();
});

it("bounds reference arrays and rejects non-array response", async () => {
  const { transport } = setup([tokenResponse(), Response.json({ secret: "hidden" })]);
  await expect(transport.references("typesContrats")).rejects.toThrow(/^FRANCE_TRAVAIL_TRANSPORT_RESPONSE$/);
});

describe("France Travail backend transport", () => {
  it("uses fixed endpoints/form scope, manual redirects, cached memory-only token and per-request approval", async () => {
    const { transport, fetch, authorize } = setup([tokenResponse(), searchResponse(), searchResponse()]);
    const page = await transport("0-149");
    await transport("3000-3149");
    expect(page).toEqual({ status: 200, contentRange: "offres 0-0/1", body: { resultats: [{ id: "123", intitule: "Test" }] } });
    expect(authorize).toHaveBeenCalledTimes(3);
    const [tokenUrl, tokenInit] = fetch.mock.calls[0]!;
    expect(tokenUrl).toBe(FRANCE_TRAVAIL_TOKEN_URL);
    expect(tokenInit).toMatchObject({ method: "POST", redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded" } });
    expect(new URLSearchParams(String(tokenInit?.body))).toEqual(new URLSearchParams({
      grant_type: "client_credentials", client_id: CLIENT_ID, client_secret: SECRET,
      scope: "api_offresdemploiv2 o2dsoffre",
    }));
    expect(fetch.mock.calls[1]).toEqual([`${FRANCE_TRAVAIL_SEARCH_URL}?range=0-149`, expect.objectContaining({
      method: "GET", redirect: "manual", headers: { authorization: `Bearer ${TOKEN}`, accept: "application/json" },
      signal: expect.any(AbortSignal),
    })]);
    expect(fetch.mock.calls[2]![0]).toBe(`${FRANCE_TRAVAIL_SEARCH_URL}?range=3000-3149`);
    expect(authorize.mock.invocationCallOrder[0]).toBeLessThan(fetch.mock.invocationCallOrder[0]!);
    expect(authorize.mock.invocationCallOrder[1]).toBeLessThan(fetch.mock.invocationCallOrder[1]!);
  });

  it("ignores runtime endpoint overrides; credential authority stays fixed", async () => {
    const { fetch } = setup([tokenResponse(), searchResponse()]);
    // Extra runtime properties must not become credential-routing configuration.
    const options = { authorize: async () => {}, credentials, fetch,
      tokenUrl: "https://evil.example/token", searchUrl: "https://evil.example/search" };
    await createFranceTravailTransport(options)("0-149");
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "https://entreprise.francetravail.fr/connexion/oauth2/access_token?realm=/partenaire",
      "https://api.francetravail.io/partenaire/offresdemploi/v2/offres/search?range=0-149",
    ]);
  });

  it.each(["0-150", "3001-3149", "3000-3150", "1-0", "-1-0", "01-2", "0-1&secret=x", "0-999999999999999999999"]) (
    "rejects invalid range %s before auth or credentials", async (range) => {
      const authorize = vi.fn(async () => {});
      const creds = vi.fn(credentials);
      const fetch = vi.fn<typeof globalThis.fetch>();
      await expect(createFranceTravailTransport({ authorize, credentials: creds, fetch })(range))
        .rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_RANGE");
      expect(authorize).not.toHaveBeenCalled();
      expect(creds).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
    });

  it("denies auth before reading credentials or network; sanitizes gate exceptions", async () => {
    const authorize = vi.fn(async () => { throw new Error(SECRET); });
    const creds = vi.fn(credentials);
    const fetch = vi.fn<typeof globalThis.fetch>();
    await expect(createFranceTravailTransport({ authorize, credentials: creds, fetch })("0-149"))
      .rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_AUTHORIZATION");
    expect(creds).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("blocks revocation between token and search", async () => {
    const { transport, fetch, authorize } = setup([tokenResponse(), searchResponse()]);
    authorize.mockResolvedValueOnce().mockRejectedValueOnce(new Error(SECRET));
    await expect(transport("0-149")).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_AUTHORIZATION");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("blocks cached-token next page after revocation", async () => {
    const { transport, fetch, authorize } = setup([tokenResponse(), searchResponse()]);
    await transport("0-149");
    authorize.mockRejectedValueOnce(new Error(SECRET));
    await expect(transport("150-299")).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_AUTHORIZATION");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each(["", "bad\nsecret"])("rejects missing/invalid runtime credentials without request", async (clientSecret) => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    await expect(createFranceTravailTransport({ authorize: async () => {},
      credentials: () => ({ clientId: CLIENT_ID, clientSecret }), fetch })("0-149"))
      .rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_CREDENTIALS");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reads environment credentials only through runtime provider", () => {
    const env = { FRANCE_TRAVAIL_CLIENT_ID: CLIENT_ID, FRANCE_TRAVAIL_CLIENT_SECRET: SECRET };
    expect(franceTravailCredentialsFromEnv(env)).toEqual(credentials());
    expect(franceTravailCredentialsFromEnv({})).toEqual({ clientId: "", clientSecret: "" });
  });

  it("sanitizes token auth failure without exposing body, token, secret, or cause", async () => {
    const { transport } = setup([new Response(`${SECRET} ${TOKEN}`, { status: 400 })]);
    const error = await transport("0-149").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect(String(error)).toBe("Error: FRANCE_TRAVAIL_TRANSPORT_AUTHENTICATION");
    expect(JSON.stringify(error)).not.toContain(SECRET);
    expect(error).not.toHaveProperty("cause");
  });

  it.each([tokenResponse("bad\nheader"), tokenResponse(TOKEN, 0), tokenResponse(TOKEN, 86401),
    Response.json({ access_token: TOKEN, token_type: "Basic", expires_in: 3600 })])(
    "rejects malformed token contract", async (response) => {
      const { transport, fetch } = setup([response]);
      await expect(transport("0-149")).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_AUTHENTICATION");
      expect(fetch).toHaveBeenCalledTimes(1);
    });

  it("refreshes expired token before another search", async () => {
    vi.useFakeTimers();
    const { transport, fetch } = setup([tokenResponse(TOKEN, 1), searchResponse(), tokenResponse("new-token"), searchResponse()]);
    await transport("0-149");
    vi.setSystemTime(Date.now() + 1001);
    await transport("0-149");
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(fetch.mock.calls[3]![1]?.headers).toMatchObject({ authorization: "Bearer new-token" });
  });

  it("refreshes once on 401 and reruns approved idempotent GET", async () => {
    const { transport, fetch, authorize } = setup([tokenResponse(), new Response(SECRET, { status: 401 }),
      tokenResponse("new-token"), searchResponse()]);
    await transport("0-149");
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(authorize).toHaveBeenCalledTimes(4);
    expect(fetch.mock.calls[2]![0]).toBe(FRANCE_TRAVAIL_TOKEN_URL);
    expect(fetch.mock.calls[3]![1]?.headers).toMatchObject({ authorization: "Bearer new-token" });
  });

  it("never loops on repeated 401", async () => {
    const { transport, fetch } = setup([tokenResponse(), new Response(SECRET, { status: 401 }),
      tokenResponse(), new Response(SECRET, { status: 401 })]);
    await expect(transport("0-149")).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_AUTHENTICATION");
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("does not refresh after revocation on 401", async () => {
    const { transport, fetch, authorize } = setup([tokenResponse(), new Response(SECRET, { status: 401 })]);
    authorize.mockResolvedValueOnce().mockResolvedValueOnce().mockRejectedValueOnce(new Error(SECRET));
    await expect(transport("0-149")).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_AUTHORIZATION");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([429, 500, 503])("bounds retries for status %s with short Retry-After", async (status) => {
    const responses = Array.from({ length: 3 }, () => new Response(SECRET, { status, headers: { "retry-after": "2" } }));
    const { transport, fetch, authorize } = setup([tokenResponse(), ...responses]);
    await expect(transport("0-149")).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_HTTP");
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(authorize).toHaveBeenCalledTimes(4);
    expect(delay).toHaveBeenCalledTimes(2);
    expect(delay).toHaveBeenNthCalledWith(1, 2000, undefined, { signal: undefined });
  });

  it("does not retry before oversized HTTP-date provider minimum", async () => {
    const { transport, fetch, authorize } = setup([new Response(SECRET, { status: 503,
      headers: { "retry-after": "Thu, 01 Oct 2099 12:00:00 GMT" } })]);
    await expect(transport("0-149")).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_HTTP");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(authorize).toHaveBeenCalledTimes(1);
    expect(delay).not.toHaveBeenCalled();
    expect(transport.drainDiagnostics?.()).toEqual([{code:"rate-limit",attempt:1,retryAfterUnsupported:true}]);
  });

  it("uses bounded backoff for malformed Retry-After", async () => {
    const { transport } = setup([tokenResponse(), new Response(SECRET, { status: 429,
      headers: { "retry-after": SECRET } }), searchResponse()]);
    await transport("0-149");
    expect(delay).toHaveBeenCalledWith(250, undefined, { signal: undefined });
  });

  it("checks revocation again before retry", async () => {
    const { transport, fetch, authorize } = setup([tokenResponse(), new Response(SECRET, { status: 429 })]);
    authorize.mockResolvedValueOnce().mockResolvedValueOnce().mockRejectedValueOnce(new Error(SECRET));
    await expect(transport("0-149")).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_AUTHORIZATION");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each(["token", "search"])("rejects redirects from %s without following", async (endpoint) => {
    const redirected = new Response(SECRET, { status: 302, headers: { location: `https://evil.example/${SECRET}` } });
    const { transport, fetch } = setup(endpoint === "token" ? [redirected] : [tokenResponse(), redirected]);
    await expect(transport("0-149")).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_REDIRECT");
    expect(fetch).toHaveBeenCalledTimes(endpoint === "token" ? 1 : 2);
    for (const [, init] of fetch.mock.calls) expect(init?.redirect).toBe("manual");
  });

  it("rejects unexpectedly followed response", async () => {
    const response = tokenResponse();
    Object.defineProperty(response, "redirected", { value: true });
    const { transport } = setup([response]);
    await expect(transport("0-149")).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_REDIRECT");
  });

  it("sanitizes exhausted network exceptions after bounded request retries", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => { throw new Error(`${CLIENT_ID} ${SECRET} ${TOKEN}`); });
    await expect(createFranceTravailTransport({ authorize: async () => {}, credentials, fetch })("0-149"))
      .rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_NETWORK");
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(vi.mocked(delay).mock.calls.map(([milliseconds])=>milliseconds)).toEqual([250,500]);
  });

  it.each(["token", "search"])("bounds declared body bytes for %s", async (endpoint) => {
    const response = new Response(SECRET, { headers: { "content-length": "999999999" } });
    const { transport } = setup(endpoint === "token" ? [response] : [tokenResponse(), response]);
    await expect(transport("0-149")).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_BODY");
  });

  it.each(["token", "search"])("bounds streamed body bytes without content-length for %s", async (endpoint) => {
    const size = endpoint === "token" ? 16385 : 8 * 1024 * 1024 + 1;
    const response = new Response(new ReadableStream({ start(controller) {
      controller.enqueue(new Uint8Array(size)); controller.close();
    } }));
    const { transport } = setup(endpoint === "token" ? [response] : [tokenResponse(), response]);
    await expect(transport("0-149")).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_BODY");
  });

  it("sanitizes malformed JSON", async () => {
    const { transport } = setup([tokenResponse(), new Response(SECRET)]);
    await expect(transport("0-149")).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_BODY");
  });

  it("preserves bounded 204 response for adapter validation", async () => {
    const { transport } = setup([tokenResponse(), new Response(null, { status: 204, headers: { "content-range": "*/0" } })]);
    await expect(transport("0-149")).resolves.toEqual({ status: 204, contentRange: "*/0" });
  });

  it.each(["fetch", "body", "authorize"])("times out stalled %s and aborts transport", async (phase) => {
    vi.useFakeTimers();
    const authorize = vi.fn(async () => {});
    if (phase === "authorize") authorize.mockImplementation(() => new Promise<void>(() => {}));
    const response = new Response(new ReadableStream<Uint8Array>({ start() {} }));
    const fetch = vi.fn<typeof globalThis.fetch>(() => phase === "fetch"
      ? new Promise<Response>(() => {}) : Promise.resolve(response));
    const transport = createFranceTravailTransport({ authorize, credentials, fetch, timeoutMs: 20, retryLimit: 0 });
    const assertion = expect(transport("0-149")).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_TIMEOUT");
    await vi.advanceTimersByTimeAsync(21);
    await assertion;
    if (phase !== "authorize") expect(fetch.mock.calls[0]![1]?.signal?.aborted).toBe(true);
    else expect(fetch).not.toHaveBeenCalled();
  });

  it("does not start late HTTP after authorization times out", async () => {
    vi.useFakeTimers();
    let release: () => void = () => {};
    const authorize = () => new Promise<void>((resolve) => { release = resolve; });
    const fetch = vi.fn<typeof globalThis.fetch>();
    const assertion = expect(createFranceTravailTransport({ authorize, credentials, fetch, timeoutMs: 10, retryLimit: 0 })("0-149"))
      .rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_TIMEOUT");
    await vi.advanceTimersByTimeAsync(11);
    await assertion;
    release();
    await Promise.resolve();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(["fetch", "body"])("cancels stalled %s without waiting for timeout or leaking reason", async (phase) => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const cancel = vi.fn();
    let started: () => void = () => {};
    const ready = new Promise<void>((resolve) => { started = resolve; });
    const response = new Response(new ReadableStream<Uint8Array>({
      start() {}, cancel,
    }));
    const fetch = vi.fn<typeof globalThis.fetch>(() => {
      started();
      if (phase === "fetch") return new Promise<Response>(() => {});
      return Promise.resolve(response);
    });
    const transport = createFranceTravailTransport({ authorize: async () => {}, credentials, fetch });
    const assertion = expect(transport("0-149", controller.signal))
      .rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_CANCELLED");
    await ready;
    await vi.advanceTimersByTimeAsync(0);
    if (phase === "body") expect(response.body?.locked).toBe(true);
    controller.abort(new Error(SECRET));
    await assertion;
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]![1]?.signal?.aborted).toBe(true);
    if (phase === "body") expect(cancel).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cancels before credentials/auth and sanitizes abort reason", async () => {
    const controller = new AbortController();
    controller.abort(new Error(SECRET));
    const { transport, fetch, authorize } = setup([]);
    await expect(transport("0-149", controller.signal)).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_CANCELLED");
    expect(fetch).not.toHaveBeenCalled();
    expect(authorize).not.toHaveBeenCalled();
  });
});

it("disables nested HTTP retries while reporting bounded rate-limit evidence", async () => {
  const diagnostics: import("./adapter.js").Diagnostic[] = [];
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(null,{status:429,headers:{"retry-after":"999"}}));
  const transport = createFranceTravailTransport({authorize:async()=>{},credentials,fetch,retryLimit:0,onDiagnostic:diagnostic=>diagnostics.push(diagnostic)});
  await expect(transport("0-149")).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_HTTP");
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(diagnostics).toEqual([{code:"rate-limit",attempt:1,retryAfterSeconds:999}]);
  expect(transport.drainDiagnostics?.()).toEqual(diagnostics);
  expect(transport.drainDiagnostics?.()).toEqual([]);
  expect(delay).not.toHaveBeenCalled();
});
it("reports each actual HTTP retry without upstream response content", async () => {
  const {transport} = setup([new Response(null,{status:500}),new Response(null,{status:429,headers:{"retry-after":"0.5"}}),tokenResponse(),searchResponse()]);
  await transport("0-149");
  expect(transport.drainDiagnostics?.()).toEqual([
    {code:"retry",attempt:1,retryAfterSeconds:0.25},
    {code:"rate-limit",attempt:2,retryAfterSeconds:0.5},
    {code:"retry",attempt:2,retryAfterSeconds:0.5},
  ]);
});
it("sanitizes diagnostic callback failure", async () => {
  const transport = createFranceTravailTransport({authorize:async()=>{},credentials,fetch:async()=>new Response(null,{status:429}),onDiagnostic:()=>{throw new Error(SECRET);}});
  await expect(transport("0-149")).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_CONFIGURATION");
});

it.each(["86400", "86401", "999999", "9".repeat(128), "9".repeat(129)])("preserves or flags scheduler provider minimum %s", async hint => {
  const transport = createFranceTravailTransport({authorize:async()=>{},credentials,retryLimit:0,
    fetch:async()=>new Response(null,{status:429,headers:{"retry-after":hint}})});
  await expect(transport("0-149")).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_HTTP");
  expect(transport.drainDiagnostics?.()).toEqual([{code:"rate-limit",attempt:1,
    ...(hint === "86400" ? {retryAfterSeconds:86400} : {retryAfterUnsupported:true})}]);
  expect(delay).not.toHaveBeenCalled();
});

it("preserves scheduler HTTP-date Retry-After without waiting", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
  const transport = createFranceTravailTransport({authorize:async()=>{},credentials,retryLimit:0,
    fetch:async()=>new Response(null,{status:429,headers:{"retry-after":"Thu, 01 Jan 2026 00:16:39 GMT"}})});
  await expect(transport("0-149")).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_HTTP");
  expect(transport.drainDiagnostics?.()).toEqual([{code:"rate-limit",attempt:1,retryAfterSeconds:999}]);
  expect(delay).not.toHaveBeenCalled();
});

it("default transport defers long provider rate-limit minimum without early HTTP retry", async () => {
  const {transport,fetch} = setup([new Response(null,{status:429,headers:{"retry-after":"999"}})]);
  await expect(transport("0-149")).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_HTTP");
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(delay).not.toHaveBeenCalled();
  expect(transport.drainDiagnostics?.()).toEqual([{code:"rate-limit",attempt:1,retryAfterSeconds:999}]);
});

it.each([0,2] as const)("hands off 503 Retry-After minimum with retry limit %s", async retryLimit => {
  const diagnostics: import("./adapter.js").Diagnostic[] = [];
  const fetch = vi.fn<typeof globalThis.fetch>(async()=>new Response(null,{status:503,headers:{"retry-after":"999"}}));
  const transport = createFranceTravailTransport({authorize:async()=>{},credentials,fetch,retryLimit,onDiagnostic:diagnostic=>diagnostics.push(diagnostic)});
  await expect(transport("0-149")).rejects.toThrow("FRANCE_TRAVAIL_TRANSPORT_HTTP");
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(delay).not.toHaveBeenCalled();
  expect(diagnostics).toEqual([{code:"rate-limit",attempt:1,retryAfterSeconds:999}]);
});

it.each([[400,"request"],[403,"authorization"],[404,"http"],[429,"http"],[503,"http"]] as const)("retains only sanitized API failure evidence for HTTP %s", async (status,reason) => {
  const transport = createFranceTravailTransport({authorize:async()=>{},credentials,retryLimit:0,
    fetch:vi.fn().mockResolvedValueOnce(tokenResponse()).mockResolvedValueOnce(new Response(SECRET,{status}))});
  try { await transport("0-149"); throw new Error("EXPECTED_FAILURE"); } catch(error) {
    expect(error).toBeInstanceOf(AdapterFailure);
    expect(error).toMatchObject({reason,httpStatus:status,message:"FRANCE_TRAVAIL_TRANSPORT_HTTP"});
    expect(JSON.stringify(error)).not.toContain(SECRET);
    expect((error as Error).cause).toBeUndefined();
  }
});
it("retains token denial status and source-neutral authentication reason", async () => {
  const {transport}=setup([new Response(SECRET,{status:401})]);
  await expect(transport("0-149")).rejects.toMatchObject({reason:"authentication",httpStatus:401,message:"FRANCE_TRAVAIL_TRANSPORT_AUTHENTICATION"});
});
it("retains neutral invalid-response and network reasons without guessed HTTP status", async () => {
  const {transport}=setup([tokenResponse(),Response.json({resultats:[]},{headers:{"content-range":"x".repeat(101)}})]);
  await expect(transport("0-149")).rejects.toMatchObject({reason:"invalid-response",httpStatus:200});
  const network=createFranceTravailTransport({authorize:async()=>{},credentials,fetch:async()=>{throw new Error(SECRET);}});
  await expect(network("0-149")).rejects.toMatchObject({reason:"network",httpStatus:undefined});
});

it("retries a timed-out API page in place with the same token and bounded backoff",async()=>{
  vi.useFakeTimers();
  const fetch=vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(tokenResponse())
    .mockImplementationOnce(()=>new Promise<Response>(()=>{}))
    .mockResolvedValueOnce(searchResponse());
  const authorize=vi.fn(async()=>{});
  const transport=createFranceTravailTransport({authorize,credentials,fetch,timeoutMs:20});
  const pending=transport("150-299");
  await vi.advanceTimersByTimeAsync(21);
  expect(await pending).toMatchObject({status:200});
  expect(fetch.mock.calls.map(([url])=>String(url))).toEqual([FRANCE_TRAVAIL_TOKEN_URL,
    `${FRANCE_TRAVAIL_SEARCH_URL}?range=150-299`,`${FRANCE_TRAVAIL_SEARCH_URL}?range=150-299`]);
  expect(fetch.mock.calls[1][1]?.signal?.aborted).toBe(true);
  expect(fetch.mock.calls[2][1]?.signal?.aborted).toBe(false);
  expect(fetch.mock.calls[2][1]?.headers).toEqual(fetch.mock.calls[1][1]?.headers);
  expect(authorize).toHaveBeenCalledTimes(3);
  expect(delay).toHaveBeenCalledExactlyOnceWith(250,undefined,{signal:undefined});
  expect(transport.drainDiagnostics?.()).toEqual([{code:"retry",attempt:1,retryAfterSeconds:0.25}]);
  expect(vi.getTimerCount()).toBe(0);
});

it("exhausts at most three timeout attempts and sanitizes failure without leftover timers",async()=>{
  vi.useFakeTimers();
  const fetch=vi.fn<typeof globalThis.fetch>(()=>new Promise<Response>(()=>{}));
  const transport=createFranceTravailTransport({authorize:async()=>{},credentials,fetch,timeoutMs:20});
  const pending=expect(transport("0-149")).rejects.toMatchObject({reason:"timeout",message:"FRANCE_TRAVAIL_TRANSPORT_TIMEOUT"});
  await vi.advanceTimersByTimeAsync(61);await pending;
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(fetch.mock.calls.every(([,init])=>init?.signal?.aborted)).toBe(true);
  expect(vi.mocked(delay).mock.calls.map(([milliseconds])=>milliseconds)).toEqual([250,500]);
  expect(vi.getTimerCount()).toBe(0);
});

it("allows a slow successful API response beyond ten seconds within the bounded thirty-second deadline",async()=>{
  vi.useFakeTimers();
  const fetch=vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(tokenResponse())
    .mockImplementationOnce(()=>new Promise<Response>(resolve=>setTimeout(()=>resolve(searchResponse()),15_000)));
  const transport=createFranceTravailTransport({authorize:async()=>{},credentials,fetch});
  const pending=transport("0-149");await vi.advanceTimersByTimeAsync(15_001);
  expect(await pending).toMatchObject({status:200});expect(fetch).toHaveBeenCalledTimes(2);
  expect(delay).not.toHaveBeenCalled();expect(vi.getTimerCount()).toBe(0);
});

it("retries a timed-out body only after canceling its stream",async()=>{
  vi.useFakeTimers();const cancel=vi.fn();
  const response=new Response(new ReadableStream<Uint8Array>({start(){},cancel}));
  const fetch=vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(tokenResponse())
    .mockResolvedValueOnce(response).mockResolvedValueOnce(searchResponse());
  const transport=createFranceTravailTransport({authorize:async()=>{},credentials,fetch,timeoutMs:20});
  const pending=transport('0-149');await vi.advanceTimersByTimeAsync(21);
  expect(await pending).toMatchObject({status:200});expect(cancel).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledTimes(3);expect(vi.getTimerCount()).toBe(0);
});

it("rechecks approval before retrying a timed-out request",async()=>{
  vi.useFakeTimers();
  const authorize=vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error(SECRET));
  const fetch=vi.fn<typeof globalThis.fetch>(()=>new Promise<Response>(()=>{}));
  const transport=createFranceTravailTransport({authorize,credentials,fetch,timeoutMs:20});
  const pending=expect(transport('0-149')).rejects.toThrow('FRANCE_TRAVAIL_TRANSPORT_AUTHORIZATION');
  await vi.advanceTimersByTimeAsync(21);await pending;
  expect(authorize).toHaveBeenCalledTimes(2);expect(fetch).toHaveBeenCalledTimes(1);
});

it("cancels timeout backoff without another HTTP request",async()=>{
  vi.useFakeTimers();const controller=new AbortController();
  vi.mocked(delay).mockImplementationOnce(async()=>{controller.abort(SECRET);throw new Error(SECRET)});
  const fetch=vi.fn<typeof globalThis.fetch>(()=>new Promise<Response>(()=>{}));
  const transport=createFranceTravailTransport({authorize:async()=>{},credentials,fetch,timeoutMs:20});
  const pending=expect(transport('0-149',controller.signal)).rejects.toThrow('FRANCE_TRAVAIL_TRANSPORT_CANCELLED');
  await vi.advanceTimersByTimeAsync(21);await pending;expect(fetch).toHaveBeenCalledTimes(1);
});

it("retries a network failure on the same API page without authenticating again",async()=>{
  const authorize=vi.fn(async()=>{});
  const fetch=vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(tokenResponse())
    .mockRejectedValueOnce(new Error(SECRET)).mockResolvedValueOnce(searchResponse());
  const transport=createFranceTravailTransport({authorize,credentials,fetch});
  expect(await transport('150-299')).toMatchObject({status:200});
  expect(fetch.mock.calls.map(([url])=>String(url))).toEqual([FRANCE_TRAVAIL_TOKEN_URL,
    `${FRANCE_TRAVAIL_SEARCH_URL}?range=150-299`,`${FRANCE_TRAVAIL_SEARCH_URL}?range=150-299`]);
  expect(authorize).toHaveBeenCalledTimes(3);
  expect(fetch.mock.calls[1][1]?.headers).toEqual(fetch.mock.calls[2][1]?.headers);
  expect(transport.drainDiagnostics?.()).toEqual([{code:'retry',attempt:1,retryAfterSeconds:0.25}]);
});

it("rechecks approval before a network retry",async()=>{
  const authorize=vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error(SECRET));
  const fetch=vi.fn<typeof globalThis.fetch>().mockRejectedValue(new Error(SECRET));
  const transport=createFranceTravailTransport({authorize,credentials,fetch});
  await expect(transport('0-149')).rejects.toThrow('FRANCE_TRAVAIL_TRANSPORT_AUTHORIZATION');
  expect(authorize).toHaveBeenCalledTimes(2);expect(fetch).toHaveBeenCalledTimes(1);
});

it("honors disabled request retries for a network failure",async()=>{
  const fetch=vi.fn<typeof globalThis.fetch>().mockRejectedValue(new Error(SECRET));
  const transport=createFranceTravailTransport({authorize:async()=>{},credentials,fetch,retryLimit:0});
  await expect(transport('0-149')).rejects.toMatchObject({reason:'network'});
  expect(fetch).toHaveBeenCalledTimes(1);expect(delay).not.toHaveBeenCalled();
});
