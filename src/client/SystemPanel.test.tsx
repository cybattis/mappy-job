// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SystemPanel } from "./SystemPanel.js";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
let element: HTMLDivElement, root: Root;
beforeEach(() => {
  element = document.createElement("div");
  document.body.append(element);
  root = createRoot(element);
});
afterEach(async () => {
  await act(async () => root.unmount());
  element.remove();
  vi.unstubAllGlobals();
});
const status = {
  running: false,
  sources: [
    {
      sourceKey: "france-travail",
      health: "degraded",
      running: false,
      lastCompleteAt: null,
      nextFreshnessDeadline: null,
      nextRunAt: null,
      counts: { available: 2, stale: 0, withdrawn: 0, suppressed: 1 },
      lastError: "FRANCE_TRAVAIL_INCOMPLETE",
      lastRun: null,
    },
  ],
  registry: [
    {
      sourceKey: "france-travail",
      permission: "approved",
      termsVersion: "informational",
      operations: "authenticated API ingestion",
      domains: "api.francetravail.io",
      cadence: "daily",
    },
  ],
  disk: {
    databaseBytes: 100,
    backupBytes: 100,
    logBytes: 100,
    dataBytes: 300,
    warning: false,
  },
  destinationCooldowns: [],
  backups: [
    { name: "backup-2026-valid.dump", restoredAt: "2026-10-17T10:00:00Z" },
  ],
  backupWarning: null,
};
it("renders a usable warning when System status is unavailable or malformed", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => [] })),
  );
  await act(async () => root.render(<SystemPanel mode="banner" />));
  expect(element.textContent).toContain("System status unavailable");
  expect(element.querySelector("a")?.getAttribute("href")).toBe("#system");
});
it("shows factual Source state and requires exact snapshot confirmation before enabling restore", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => status })),
  );
  await act(async () => root.render(<SystemPanel mode="page" />));
  expect(element.textContent).toContain("2 available");
  expect(element.textContent).toContain("FRANCE_TRAVAIL_INCOMPLETE");
  expect(element.textContent).toContain("informational");
  const restore = [...element.querySelectorAll("button")].find(
    (button) => button.textContent === "Restore backup",
  )!;
  expect(restore.disabled).toBe(true);
  const select = element.querySelector<HTMLSelectElement>("form select")!;
  await act(async () => {
    select.value = "backup-2026-valid.dump";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const input = element.querySelector<HTMLInputElement>("form input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, "RESTORE backup-2026-valid.dump");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(restore.disabled).toBe(false);
  expect(element.textContent).toContain(
    "replaces all Source data and private owner changes",
  );
});
it("uses the local JSON action endpoint for dry run and reports a failed Source run honestly", async () => {
  const fetch = vi.fn(async (_url: string, options?: RequestInit) => ({
    ok: true,
    json: async () =>
      options?.method === "POST" ? { status: "failed" } : status,
  }));
  vi.stubGlobal("fetch", fetch);
  await act(async () => root.render(<SystemPanel mode="page" />));
  await act(async () =>
    [...element.querySelectorAll("button")]
      .find((button) => button.textContent === "Dry run")!
      .click(),
  );
  expect(fetch).toHaveBeenCalledWith(
    "/api/system/actions",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ action: "dry-run", sourceKey: "france-travail" }),
      headers: { "Content-Type": "application/json" },
    }),
  );
  expect(element.textContent).toContain("Source run failed");
});
