import { readFranceTravailCredentials } from "./france-travail-credentials.js";
import { setTimeout as delay } from "node:timers/promises";
import { AdapterFailure, type AdapterFailureDetails, type Diagnostic } from "./adapter.js";
import type { FranceTravailPage, FranceTravailSearch, FranceTravailTransport } from "./france-travail-adapter.js";

// Fixed credential authority, trusted separately from registry-approved data API hosts.
// Neither endpoint is caller-configurable; approval still gates every HTTP attempt.
export const FRANCE_TRAVAIL_TOKEN_URL = "https://entreprise.francetravail.fr/connexion/oauth2/access_token?realm=/partenaire";
const DATA_API_URL = "https://api.francetravail.io/partenaire/offresdemploi/v2";
export const FRANCE_TRAVAIL_SEARCH_URL = `${DATA_API_URL}/offres/search`;
const SCOPE = "api_offresdemploiv2 o2dsoffre";
const MAX_RETRY_DELAY_MS = 2_000;
const TOKEN_BODY_LIMIT = 16_384;
const SEARCH_BODY_LIMIT = 8 * 1024 * 1024;

export type FranceTravailTransportOptions = {
  // Must read current approval/operation/domain policy, not a captured registry snapshot.
  authorize: () => Promise<void>;
  credentials: () => { clientId: string; clientSecret: string };
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  retryLimit?: 0 | 2;
  onDiagnostic?: (diagnostic: Diagnostic) => void;
  onActivity?: () => Promise<void>;
};

type FailureCode = "authorization" | "credentials" | "range" | "timeout" | "cancelled" |
  "network" | "redirect" | "body" | "response" | "authentication" | "http" | "configuration";
class TransportFailure extends AdapterFailure {
  constructor(code: FailureCode, httpStatus?: number) {
    const reason: AdapterFailureDetails["reason"] = code === "range" ? "request"
      : code === "body" || code === "response" ? "invalid-response"
      : code === "http" && httpStatus === 403 ? "authorization"
      : code === "http" && httpStatus === 400 ? "request"
      : code === "http" && httpStatus === 401 ? "authentication" : code;
    super(reason, httpStatus);
    this.message = `FRANCE_TRAVAIL_TRANSPORT_${code.toUpperCase()}`;
  }
}
const failure = (code: FailureCode, httpStatus?: number): Error => new TransportFailure(code, httpStatus);
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const cancelBody = (response: Response): void => { void response.body?.cancel().catch(() => {}); };

function retryHintSeconds(value: string | null): number | undefined {
  if (!value) return undefined;
  // Oversized hints cannot safely authorize an earlier retry.
  if (value.length > 128) return Infinity;
  if (/^\d+(?:\.\d+)?$/.test(value)) {
    const seconds = Number(value);
    // Numeric overflow still expresses an unsupported provider minimum, not permission to retry.
    return Number.isFinite(seconds) ? seconds : Infinity;
  }
  const milliseconds = Date.parse(value) - Date.now();
  return Number.isFinite(milliseconds) ? Math.max(0, milliseconds / 1_000) : undefined;
}
function retryDelay(value: string | null, attempt: number): number {
  const hint = retryHintSeconds(value);
  return hint !== undefined ? Math.min(MAX_RETRY_DELAY_MS, hint * 1_000)
    : Math.min(MAX_RETRY_DELAY_MS, 250 * 2 ** attempt);
}

async function readJson(response: Response, limit: number, signal: AbortSignal): Promise<unknown> {
  const length = response.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > limit)) {
    cancelBody(response);
    throw failure("body", response.status);
  }
  if (!response.body) throw failure("body", response.status);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const cancel = (): void => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw failure("body", response.status);
      chunks.push(value);
    }
    signal.throwIfAborted();
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    cancel();
    throw failure("body", response.status);
  } finally {
    signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

export function createFranceTravailTransport(options: FranceTravailTransportOptions): FranceTravailTransport &
  Required<Pick<FranceTravailTransport, "search" | "detail" | "references">> {
  const fetcher = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 10_000) throw failure("configuration");
  const retryLimit = options.retryLimit ?? 2;
  if (retryLimit !== 0 && retryLimit !== 2) throw failure("configuration");
  const diagnostics: Diagnostic[] = [];
  const emit = (diagnostic: Diagnostic): void => {
    if (diagnostics.length >= 1024) throw failure("configuration");
    diagnostics.push(diagnostic);
    try { options.onDiagnostic?.({ ...diagnostic }); } catch { throw failure("configuration"); }
  };
  const drainDiagnostics = (): Diagnostic[] => diagnostics.splice(0);
  let token: { value: string; expiresAt: number } | null = null;

  async function request<T>(url: string, init: () => RequestInit, limit: number,
    decode: (response: Response, signal: AbortSignal, limit: number) => Promise<T>,
    outerSignal?: AbortSignal): Promise<T> {
    for (let attempt = 0; attempt <= retryLimit; attempt++) {
      const controller = new AbortController();
      let timedOut = false;
      const abort = (): void => controller.abort();
      outerSignal?.addEventListener("abort", abort, { once: true });
      if (outerSignal?.aborted) abort();
      const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
      let response: Response | undefined;
      let retryMs: number | undefined;
      let rejectAbort: () => void = () => {};
      const aborted = new Promise<never>((_, reject) => {
        rejectAbort = () => reject(failure(timedOut ? "timeout" : "cancelled"));
        controller.signal.addEventListener("abort", rejectAbort, { once: true });
        if (controller.signal.aborted) rejectAbort();
      });
      try {
        const work = async (): Promise<T | undefined> => {
          controller.signal.throwIfAborted();
          try { await options.authorize(); } catch { throw failure("authorization"); }
          controller.signal.throwIfAborted();
          const config = init();
          try {
            response = await fetcher(url, { ...config, redirect: "manual", signal: controller.signal });
          } catch { throw failure("network"); }
          if (controller.signal.aborted) { cancelBody(response); controller.signal.throwIfAborted(); }
          if (response.redirected || (response.url !== "" && response.url !== url) ||
            (response.status >= 300 && response.status < 400)) {
            cancelBody(response);
            throw failure("redirect", response.status);
          }
          if (response.status === 429 || (response.status >= 500 && response.status <= 599)) {
            retryMs = retryDelay(response.headers.get("retry-after"), attempt);
            cancelBody(response);
            const hint = retryHintSeconds(response.headers.get("retry-after"));
            if (response.status === 429 || hint !== undefined) {
              emit({ code: "rate-limit", attempt: attempt + 1,
                ...(hint !== undefined && hint > 86_400 ? { retryAfterUnsupported: true as const }
                  : { retryAfterSeconds: hint ?? retryMs / 1_000 }) });
              if (hint !== undefined && hint > MAX_RETRY_DELAY_MS / 1_000) throw failure("http", response.status);
            }
            if (attempt === retryLimit) throw failure("http", response.status);
            return undefined;
          }
          return decode(response, controller.signal, limit);
        };
        const result = await Promise.race([work(), aborted]);
        if (retryMs === undefined) return result as T;
      } catch (error) {
        if (timedOut) throw failure("timeout");
        if (outerSignal?.aborted) throw failure("cancelled");
        // Only our allowlisted codes escape, never upstream messages, headers or causes.
        if (error instanceof TransportFailure) throw error;
        throw failure("response", response?.status);
      } finally {
        clearTimeout(timer);
        controller.signal.removeEventListener("abort", rejectAbort);
        outerSignal?.removeEventListener("abort", abort);
      }
      emit({ code: "retry", attempt: attempt + 1, retryAfterSeconds: retryMs! / 1_000 });
      try { await delay(retryMs, undefined, { signal: outerSignal }); }
      catch { throw failure("cancelled"); }
    }
    throw failure("http");
  }

  async function authenticate(signal?: AbortSignal): Promise<void> {
    token = null;
    token = await request(FRANCE_TRAVAIL_TOKEN_URL, () => {
      let credentials: ReturnType<FranceTravailTransportOptions["credentials"]>;
      try { credentials = options.credentials(); } catch { throw failure("credentials"); }
      if (![credentials.clientId, credentials.clientSecret].every((value) =>
        typeof value === "string" && value.trim().length > 0 && value.length <= 4_096 &&
        !/[\u0000-\u001f\u007f]/.test(value))) throw failure("credentials");
      return { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
        body: new URLSearchParams({ grant_type: "client_credentials", client_id: credentials.clientId,
          client_secret: credentials.clientSecret, scope: SCOPE }).toString() };
    }, TOKEN_BODY_LIMIT, async (response, requestSignal, limit) => {
      if (response.status !== 200) { cancelBody(response); throw failure("authentication", response.status); }
      const body = await readJson(response, limit, requestSignal);
      if (!object(body) || typeof body.access_token !== "string" ||
        !/^[A-Za-z0-9._~+\/-]+=*$/.test(body.access_token) || body.access_token.length > 8_192 ||
        typeof body.token_type !== "string" || body.token_type.toLowerCase() !== "bearer" ||
        typeof body.expires_in !== "number" || !Number.isFinite(body.expires_in) ||
        body.expires_in <= 0 || body.expires_in > 86_400) throw failure("authentication", response.status);
      return { value: body.access_token, expiresAt: Date.now() + body.expires_in * 1_000 };
    }, signal);
  }

  async function dataRequest(url: string, signal: AbortSignal | undefined,
    decode: (response: Response, signal: AbortSignal, limit: number) => Promise<FranceTravailPage>): Promise<FranceTravailPage> {
    try {
      if (!token || token.expiresAt <= Date.now()) await authenticate(signal);
      for (let refresh = 0; refresh <= 1; refresh++) {
        const page = await request(url, () => {
          if (!token) throw failure("authentication");
          return { method: "GET", headers: { authorization: `Bearer ${token.value}`, accept: "application/json" } };
        }, SEARCH_BODY_LIMIT, async (response, requestSignal, limit) => {
          if (response.status === 401) { cancelBody(response); return { status: 401, contentRange: null }; }
          return decode(response, requestSignal, limit);
        }, signal);
        if (page.status !== 401) {
          await options.onActivity?.();
          return page;
        }
        token = null;
        if (refresh === 1) throw failure("authentication", 401);
        await authenticate(signal);
      }
      throw failure("authentication");
    } catch (error) {
      token = null;
      throw error;
    }
  }
  const searchPage = async (response: Response, signal: AbortSignal, limit: number): Promise<FranceTravailPage> => {
    if (![200, 206, 204].includes(response.status)) { cancelBody(response); throw failure("http", response.status); }
    const contentRange = response.headers.get("content-range");
    if (contentRange !== null && contentRange.length > 100) { cancelBody(response); throw failure("response", response?.status); }
    if (response.status === 204) { cancelBody(response); return { status: 204, contentRange }; }
    return { status: response.status, contentRange, body: await readJson(response, limit, signal) };
  };
  const validRange = (range: unknown): boolean => {
    if (typeof range !== "string") return false;
  const match = /^(0|[1-9]\d*)-(0|[1-9]\d*)$/.exec(range);
    const start = Number(match?.[1]);
    const end = Number(match?.[2]);
    if (!match || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
      start > 3000 || end > 3149 || end < start || end - start + 1 > 150) return false;
    return true;
  };
  const transport = async (range: string, signal?: AbortSignal): Promise<FranceTravailPage> => {
    if (!validRange(range)) throw failure("range");
    return dataRequest(`${FRANCE_TRAVAIL_SEARCH_URL}?range=${range}`, signal, searchPage);
  };
  const search = (parameters: FranceTravailSearch, signal?: AbortSignal): Promise<FranceTravailPage> => {
    if (!object(parameters)) throw failure("range");
    const allowed = new Set(["minCreationDate", "maxCreationDate", "origineOffre", "codeROME", "typeContrat", "range"]);
    const dates = [parameters.minCreationDate, parameters.maxCreationDate];
    const validDate = (value: string): boolean => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value) &&
      Number(value.slice(0, 4)) > 0 && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value.replace("Z", ".000Z");
    if (Object.keys(parameters).some((key) => !allowed.has(key)) ||
      (parameters.range !== undefined && !validRange(parameters.range)) ||
      (dates.some((value) => value !== undefined) && (!dates.every((value) => typeof value === "string" && validDate(value)) || dates[0]! > dates[1]!)) ||
      (parameters.origineOffre !== undefined && !["1", "2"].includes(parameters.origineOffre)) ||
      (parameters.codeROME !== undefined && (typeof parameters.codeROME !== "string" || !/^[A-Z]\d{4}$/.test(parameters.codeROME))) ||
      (parameters.typeContrat !== undefined && (typeof parameters.typeContrat !== "string" || !/^[A-Z0-9]{1,8}$/.test(parameters.typeContrat)))) throw failure("range");
    const query = new URLSearchParams({ range: "0-149", sort: "1" });
    for (const [key, value] of Object.entries(parameters)) if (value !== undefined) query.set(key, value);
    return dataRequest(`${FRANCE_TRAVAIL_SEARCH_URL}?${query}`, signal, searchPage);
  };
  const detail = (id: string, signal?: AbortSignal): Promise<FranceTravailPage> => {
    if (typeof id !== "string" || !/^[A-Za-z0-9]{1,128}$/.test(id)) throw failure("range");
    return dataRequest(`${DATA_API_URL}/offres/${id}`, signal, async (response, requestSignal, limit) => {
      if (response.status === 204) { cancelBody(response); return { status: 204, contentRange: null }; }
      if (response.status !== 200) { cancelBody(response); throw failure("http", response.status); }
      return { status: 200, contentRange: null, body: await readJson(response, limit, requestSignal) };
    });
  };
  const references = async (kind: "metiers" | "typesContrats", signal?: AbortSignal): Promise<unknown> => {
    if (!["metiers", "typesContrats"].includes(kind)) throw failure("range");
    const page = await dataRequest(`${DATA_API_URL}/referentiel/${kind}`, signal,
      async (response, requestSignal, limit) => {
        if (response.status !== 200) { cancelBody(response); throw failure("http", response.status); }
        const body = await readJson(response, limit, requestSignal);
        if (!Array.isArray(body) || body.length > 10_000) throw failure("response", response?.status);
        return { status: 200, contentRange: null, body };
      });
    return page.body;
  };
  return Object.assign(transport, { search, detail, references, drainDiagnostics });
}

export function franceTravailCredentialsFromEnv(env: NodeJS.ProcessEnv = process.env): { clientId: string; clientSecret: string } {
  return readFranceTravailCredentials(env);
}
