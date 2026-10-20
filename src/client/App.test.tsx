// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("./RealSearchPanel.js", () => ({
  RealSearchPanel: () => <main><h1>Job catalog</h1><p>Search stored listings</p></main>,
}));
vi.mock("./SourceStatusPanel.js", () => ({
  SourceStatusPanel: ({ mode }: { mode: string }) => mode === "page" ? (
    <main><h1>France Travail Source status</h1><button>Run now</button></main>
  ) : mode === "banner" ? <aside>Source warning</aside> : null,
}));
vi.mock("./SystemPanel.js", () => ({
  SystemPanel: ({ mode }: { mode: string }) => mode === "page" ? (
    <main><h1>System status</h1><p>Detailed Source health</p></main>
  ) : <a className="catalog-status-pill" href="#system">Status · Needs attention</a>,
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { App } from "./App.js";

describe("application pages", () => {
  let container: HTMLDivElement;
  let root: Root;
  const navigate = async (name: string) => {
    const button = [...container.querySelectorAll<HTMLButtonElement>(".source-nav button")]
      .find((button) => button.textContent === name)!;
    await act(async () => button.click());
    expect(button.getAttribute("aria-pressed")).toBe("true");
  };
  beforeEach(() => {
    window.history.replaceState(null, "", "/");
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    window.history.replaceState(null, "", "/");
  });

  it("opens Job catalog by default with one compact status link and no demo pages", async () => {
    await act(async () => root.render(<App />));
    expect(container.querySelector("h1")?.textContent).toBe("Job catalog");
    expect(container.querySelectorAll("main")).toHaveLength(1);
    expect(container.textContent).not.toMatch(/Sample atlas|Offline fixture preview|Source warning|Detailed Source health/);
    expect(container.querySelectorAll(".catalog-status-pill")).toHaveLength(1);
    expect(container.querySelector(".catalog-status-pill")?.getAttribute("href")).toBe("#system");
  });

  it.each(["#sample", "#fixture", "#unknown"])("opens catalog for removed or unknown URL %s", async (hash) => {
    window.history.replaceState(null, "", hash);
    await act(async () => root.render(<App />));
    expect(container.querySelector("h1")?.textContent).toBe("Job catalog");
    expect(container.textContent).not.toMatch(/SYNTHETIC DATA|Offline fixture preview/);
  });

  it("keeps synchronization on its own page and restores URL navigation", async () => {
    await act(async () => root.render(<App />));
    await navigate("France Travail synchronization");
    expect(window.location.hash).toBe("#france-travail");
    expect(container.querySelector("h1")?.textContent).toBe("France Travail Source status");
    expect(container.querySelectorAll("main")).toHaveLength(1);
    await navigate("Job catalog");
    expect(window.location.hash).toBe("#catalog");
    expect(container.textContent).not.toContain("Run now");
    await act(async () => {
      window.history.replaceState(null, "", "#france-travail");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(container.textContent).toContain("Run now");
  });

  it("opens status details from the badge URL and leaves operational detail off the catalog", async () => {
    await act(async () => root.render(<App />));
    const href = container.querySelector(".catalog-status-pill")!.getAttribute("href")!;
    await act(async () => {
      window.history.replaceState(null, "", href);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(container.querySelector("h1")?.textContent).toBe("System status");
    expect(container.textContent).toContain("Detailed Source health");
    expect(container.querySelector(".catalog-status-pill")).toBeNull();
    await navigate("Job catalog");
    expect(container.textContent).not.toContain("Detailed Source health");
  });

  it("loads synchronization directly without rendering the catalog", async () => {
    window.history.replaceState(null, "", "#france-travail");
    await act(async () => root.render(<App />));
    expect(container.querySelector("h1")?.textContent).toBe("France Travail Source status");
    expect(container.textContent).not.toContain("Search stored listings");
  });
});
