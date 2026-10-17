// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LocalChangesPanel } from "./LocalChangesPanel.js";
import { AboutData } from "./AboutData.js";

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
it("shows the private reason and scope and reverses a hidden listing without claiming availability", async () => {
  const item = {
    id: "override-1",
    sourceKey: "france-travail",
    sourceListingId: "123",
    kind: "hide",
    correction: null,
    reason: "My private choice",
    createdAt: "2026-10-17T10:00:00Z",
    clearedAt: null,
  };
  let reversed = false;
  const fetch = vi.fn(async (_url: string, options?: RequestInit) => {
    if (options?.method === "POST") reversed = true;
    const current = {
      ...item,
      clearedAt: reversed ? "2026-10-17T11:00:00Z" : null,
    };
    return {
      ok: true,
      json: async () =>
        options?.method === "POST"
          ? current
          : { items: [current], nextCursor: null },
    };
  });
  vi.stubGlobal("fetch", fetch);
  await act(async () => root.render(<LocalChangesPanel />));
  expect(element.textContent).toContain("My private choice");
  expect(element.textContent).toContain("Origin: private owner");
  expect(element.textContent).toContain(
    "Source permission, freshness and application checks",
  );
  await act(async () =>
    element.querySelector<HTMLButtonElement>("button")?.click(),
  );
  expect(fetch).toHaveBeenCalledWith(
    "/api/local-changes/override-1/reverse",
    expect.objectContaining({
      method: "POST",
      body: "{}",
      headers: { "Content-Type": "application/json" },
    }),
  );
  expect(element.textContent).toContain("Reversed 2026-10-17T11:00:00Z");
  expect(element.querySelector("button")).toBeNull();
});
it("explains Source limits, ranking, transformations, retention and private correction scope", async () => {
  await act(async () => root.render(<AboutData />));
  for (const text of [
    "France Travail",
    "La bonne alternance",
    "Ranking and grouping",
    "Transformations and location",
    "24 hours",
    "36 hours",
    "90 days",
    "private catalog only",
  ])
    expect(element.textContent).toContain(text);
  for (const link of element.querySelectorAll("a")) {
    expect(link.rel).toBe("noopener noreferrer");
    expect(link.target).toBe("_blank");
  }
});
