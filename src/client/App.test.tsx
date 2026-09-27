// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";

// @ts-ignore
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import { App } from "./App.js";

describe("App client component", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    document.body.removeChild(container);
    vi.restoreAllMocks();
  });

  it("renders system readiness checks after fetching /api/readiness", async () => {
    const mockData = {
      overall: "ready",
      checkedAt: "2026-09-27T12:00:00.000Z",
      checks: [
        { name: "database", status: "ready", message: "Database connected" },
        { name: "schema", status: "ready", message: "Schema version 1" },
      ],
    };

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      json: async () => mockData,
    } as Response);

    await act(async () => {
      const root = createRoot(container);
      root.render(<App />);
    });

    expect(container.textContent).toContain("France Job Map");
    expect(container.textContent).toContain("[Ready]");
    expect(container.textContent).toContain("Database connected");
    expect(container.textContent).toContain("Schema version 1");
  });

  it("renders degraded badge when status is degraded", async () => {
    const mockData = {
      overall: "degraded",
      checkedAt: "2026-09-27T12:00:00.000Z",
      checks: [
        { name: "credentials", status: "degraded", message: "Missing credentials: France Travail" },
      ],
    };

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      json: async () => mockData,
    } as Response);

    await act(async () => {
      const root = createRoot(container);
      root.render(<App />);
    });

    expect(container.textContent).toContain("[Degraded]");
    expect(container.textContent).toContain("Missing credentials: France Travail");
  });
});
