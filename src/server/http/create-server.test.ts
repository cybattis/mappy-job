import { describe, expect, it, vi } from "vitest";
import * as path from "node:path";
import * as fs from "node:fs/promises";
import * as os from "node:os";

import { createServer } from "./create-server.js";

const readiness = {
  overall: "ready" as const,
  checkedAt: "2026-01-01T00:00:00.000Z",
  checks: [
    { name: "database", status: "ready" as const, message: "Connected" },
  ],
};

describe("HTTP shell", () => {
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
