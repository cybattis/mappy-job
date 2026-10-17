import { describe, expect, it, vi } from "vitest";
import * as path from "node:path";
import * as fs from "node:fs/promises";
import * as os from "node:os";

import { createServer } from "./create-server.js";
import type { FranceTravailStatus, OperationReport } from "../../modules/local-operations/france-travail-operations.js";

const readiness = {
  overall: "ready" as const,
  checkedAt: "2026-01-01T00:00:00.000Z",
  checks: [
    { name: "database", status: "ready" as const, message: "Connected" },
  ],
};

describe("HTTP shell", () => {
  it("requires same-origin local JSON for Source runs and sanitizes operational errors", async () => {
    const status: FranceTravailStatus = { sourceKey: "france-travail", health: "stale", running: false,
      lastCompleteAt: null, nextFreshnessDeadline: null, nextRunAt: null,
      counts: { available: 0, stale: 1, withdrawn: 0, suppressed: 0 }, lastError: null, lastRun: null };
    const report: OperationReport = { runId: "local-one", mode: "manual", scope: "complete", startedAt: "2026-10-05T00:00:00Z",
      completedAt: "2026-10-05T00:00:01Z", baseCheckpoint: null, checkpoint: "2026-10-05T00:00:00Z", attempts: 1,
      retries: 0, rateLimits: 0, retryAfterSeconds: null, coverage: null, partitions: { expected: 1, completed: 1 },
      complete: true, committed: true, status: "completed", counts: { fetched: 1, accepted: 1, updated: 1, quarantined: 0, withdrawn: 0 }, ingestionRunId: null };
    const operations = { status: vi.fn(async () => status), runNow: vi.fn(async () => report) };
    const origin = "http://127.0.0.1:3080";
    const app = await createServer({ allowedOrigins: [origin] }, async () => readiness, undefined, undefined, operations);
    const headers = { host: "127.0.0.1:3080", origin, "content-type": "application/json" };
    try {
      expect((await app.inject({ url: "/api/sources/france-travail/status", headers })).json()).toEqual(status);
      for (const bad of [{ host: "remote.example", origin }, { host: headers.host, origin: "https://remote.example" },
        { host: headers.host }, { ...headers, origin: "http://localhost:3080" }]) {
        expect((await app.inject({ method: "POST", url: "/api/sources/france-travail/run-now", headers: bad, payload: {} })).statusCode).toBe(403);
      }
      expect(operations.runNow).not.toHaveBeenCalled();
      expect((await app.inject({ method: "POST", url: "/api/sources/france-travail/run-now", headers,
        payload: { runId: "https://private.example/?token=secret" } })).statusCode).toBe(400);
      const result = await app.inject({ method: "POST", url: "/api/sources/france-travail/run-now", headers,
        payload: { runId: "local-one", scope: "complete" } });
      expect(result.json()).toEqual(report);
      expect(operations.runNow).toHaveBeenCalledWith({ runId: "local-one", scope: "complete", mode: "manual" });
      operations.runNow.mockRejectedValue(new Error("Source busy"));
      expect((await app.inject({ method: "POST", url: "/api/sources/france-travail/run-now", headers, payload: {} })).statusCode).toBe(409);
      operations.runNow.mockRejectedValue(new Error("private-token raw-provider-body"));
      const failure = await app.inject({ method: "POST", url: "/api/sources/france-travail/run-now", headers, payload: {} });
      expect(failure.statusCode).toBe(503);
      expect(failure.json()).toEqual({ error: "Source synchronization unavailable" });
      operations.status.mockRejectedValue(new Error("private-token raw-provider-body"));
      expect((await app.inject({ url: "/api/sources/france-travail/status", headers })).json()).toEqual({ error: "Local service unavailable" });
    } finally { await app.close(); }
  });

  it("returns browser-visible readiness on local requests", async () => {
    const app = await createServer({ allowedOrigins: ["http://127.0.0.1:3080"] }, async () => readiness);

    const response = await app.inject({
      method: "GET",
      url: "/api/readiness",
      headers: { host: "127.0.0.1:3080", origin: "http://127.0.0.1:3080" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(readiness);
    await app.close();
  });

  it.each([
    { headers: { host: "mappy-job.example" }, reason: "non-local Host" },
    {
      headers: { host: "127.0.0.1:3080", origin: "https://evil.example" },
      reason: "non-local Origin",
    },
  ])("rejects $reason", async ({ headers }) => {
    const app = await createServer({ allowedOrigins: ["http://127.0.0.1:3080"] }, async () => readiness);

    const response = await app.inject({ method: "GET", url: "/api/readiness", headers });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ error: "Local access only" });
    await app.close();
  });

  it("routes catalog pagination and detail only for local callers", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const catalog = {
      applicationDestination: vi.fn(async()=>null),
      list: vi.fn(async () => ({ items: [{ id, title: "Engineer", employerName: null, publishedAt: null }], nextCursor: null })),
      detail: vi.fn(async () => ({ id, listings: [] })),
    };
    const app = await createServer({ allowedOrigins: ["http://127.0.0.1:3080"] }, async () => readiness, catalog);
    const headers = { host: "127.0.0.1:3080", origin: "http://127.0.0.1:3080" };
    const cards = await app.inject({ url: "/api/opportunities?limit=2", headers });
    expect(cards.json().items[0].title).toBe("Engineer");
    expect(cards.headers["cache-control"]).toBe("no-store");
    expect(catalog.list).toHaveBeenCalledWith({ limit: 2, cursor: undefined });
    const detail = await app.inject({ url: `/api/opportunities/${id}`, headers });
    expect(detail.json().id).toBe(id);
    expect(detail.headers["cache-control"]).toBe("no-store");
    expect((await app.inject({ url: "/api/opportunities?limit=999", headers })).statusCode).toBe(400);
    expect((await app.inject({ url: "/api/opportunities?limit=0", headers })).statusCode).toBe(400);
    expect((await app.inject({ url: "/api/opportunities", headers: { host: "remote.example" } })).statusCode).toBe(403);
    expect((await app.inject({ url: `/api/opportunities/${id}`, headers: {
      host: "127.0.0.1:3080", origin: "https://remote.example" } })).statusCode).toBe(403);
    expect(catalog.detail).toHaveBeenCalledTimes(1);
    await app.close();
  });

  it("serves separate synthetic preview only to local callers", async () => {
    const fixturePreview = { list: vi.fn(async () => ({ items: [{ id: "fixture-1", title: "Synthetic post",
      source: { key: "fixture" as const, name: "Offline fixture", attribution: "Synthetic fixture" },
      employerName: null, location: null, publishedAt: null }] })) };
    const app = await createServer({ allowedOrigins: ["http://127.0.0.1:3080"] },
      async () => readiness, undefined, fixturePreview);
    const headers = { host: "127.0.0.1:3080", origin: "http://127.0.0.1:3080" };
    const previewResponse = await app.inject({ url: "/api/fixture-preview", headers });
    expect(previewResponse.json().items[0].title).toBe("Synthetic post");
    expect(previewResponse.headers["cache-control"]).toBe("no-store");
    expect((await app.inject({ url: "/api/fixture-preview", headers: { host: "remote.example" } })).statusCode).toBe(403);
    expect((await app.inject({ url: "/api/fixture-preview", headers: {
      host: "127.0.0.1:3080", origin: "https://remote.example" } })).statusCode).toBe(403);
    expect(fixturePreview.list).toHaveBeenCalledTimes(1);
    await app.close();
  });

  it("serves static client assets when staticRoot is provided", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "static-test-"));
    try {
      await fs.writeFile(path.join(tmpDir, "index.html"), "<html><body>Static OK</body></html>");

      const app = await createServer(
        { allowedOrigins: ["http://127.0.0.1:3080"], staticRoot: tmpDir },
        async () => readiness
      );

      const response = await app.inject({
        method: "GET",
        url: "/",
        headers: { host: "127.0.0.1:3080" },
      });

      expect(response.statusCode).toBe(200);
      expect(response.body).toContain("Static OK");
      await app.close();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
