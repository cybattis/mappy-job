import { describe, expect, it } from "vitest";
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
