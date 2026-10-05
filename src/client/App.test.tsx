// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const mapState = vi.hoisted(() => ({
  elements: [] as HTMLElement[],
  handlers: {} as Record<string, () => void>,
  centers: [] as [number, number][],
  failInit: false,
}));

vi.mock("./SourceStatusPanel.js", () => ({ SourceStatusPanel: ({ mode }: { mode: string }) => mode === "page"
  ? <main aria-label="France Travail Source status"><h1>France Travail Source status</h1><button type="button">Run now</button></main>
  : mode === "banner" ? <aside aria-label="France Travail Source warning">Source warning</aside> : null }));

vi.mock("maplibre-gl", () => ({
  Map: class {
    constructor() { if (mapState.failInit) throw new Error("WebGL unavailable"); }
    addControl() {}
    on(event: string, handler: () => void) { mapState.handlers[event] = handler; }
    remove() {}
    resize() {}
    getZoom() { return 5; }
    easeTo(options: { center: [number, number] }) { mapState.centers.push(options.center); }
    jumpTo(options: { center: [number, number] }) { mapState.centers.push(options.center); }
  },
  Marker: class {
    element: HTMLElement;
    constructor(options: { element: HTMLElement }) { this.element = options.element; mapState.elements.push(this.element); }
    setLngLat() { return this; }
    addTo() { return this; }
    getElement() { return this.element; }
    remove() {}
  },
  NavigationControl: class {},
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { App } from "./App.js";

describe("sample map MVP", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.history.replaceState(null, "", "/");
    mapState.elements = [];
    mapState.handlers = {};
    mapState.centers = [];
    mapState.failInit = false;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", "/");
  });

  it("shows labeled fictional jobs without fetching live listings or checking validity", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    await act(async () => root.render(<App />));
    expect(container.querySelectorAll(".job-list li")).toHaveLength(5);
    expect(container.textContent).toContain("SYNTHETIC DATA");
    expect(container.textContent).toContain("NOT LIVE JOBS");
    expect(container.querySelector('[aria-label="France Travail Source status"]')).toBeNull();
    expect(container.textContent).not.toContain("Run now");
    expect(container.querySelectorAll(".sample-label")).toHaveLength(5);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("opens synchronization on its own page and restores navigation from the URL", async () => {
    await act(async () => root.render(<App />));
    const source = container.querySelectorAll<HTMLButtonElement>(".source-nav button")[3];
    await act(async () => source.click());
    expect(window.location.hash).toBe("#france-travail");
    expect(source.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector('[aria-label="France Travail Source status"]')).not.toBeNull();
    expect(container.textContent).toContain("Run now");
    expect(container.querySelector(".job-list")).toBeNull();
    await act(async () => container.querySelectorAll<HTMLButtonElement>(".source-nav button")[0].click());
    expect(window.location.hash).toBe("");
    expect(container.textContent).not.toContain("Run now");
    await act(async () => {
      window.history.replaceState(null, "", "#france-travail");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(container.querySelector('[aria-label="France Travail Source status"]')).not.toBeNull();
    await act(async () => {
      window.history.replaceState(null, "", "#sample");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(container.querySelector('[aria-label="France Travail Source status"]')).toBeNull();
    expect(container.querySelector(".job-list")).not.toBeNull();
  });

  it("loads the dedicated synchronization page directly", async () => {
    window.history.replaceState(null, "", "#france-travail");
    await act(async () => root.render(<App />));
    expect(container.querySelector("h1")?.textContent).toBe("France Travail Source status");
    expect(container.querySelectorAll("main")).toHaveLength(1);
    expect(container.querySelector(".map-canvas")).toBeNull();
  });

  it("synchronizes list selection and marker selection", async () => {
    await act(async () => root.render(<App />));
    const cards = container.querySelectorAll<HTMLButtonElement>(".job-list button");
    await act(async () => cards[2].click());
    expect(cards[2].getAttribute("aria-pressed")).toBe("true");
    expect(mapState.centers).toContainEqual([4.8357, 45.764]);
    expect(mapState.elements[2].classList.contains("selected")).toBe(true);
    await act(async () => mapState.elements[1].click());
    expect(cards[1].getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(cards[1]);
  });

  it("switches between list and map without losing selection", async () => {
    await act(async () => root.render(<App />));
    const [list, map] = container.querySelectorAll<HTMLButtonElement>(".mobile-switch button");
    await act(async () => map.click());
    expect(map.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector(".jobs-panel")?.classList.contains("mobile-hidden")).toBe(true);
    await act(async () => list.click());
    expect(list.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector(".job-list button")?.getAttribute("aria-pressed")).toBe("true");
  });

  it("returns to selected card after marker activation in narrow view", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    vi.stubGlobal("requestAnimationFrame", () => 1);
    await act(async () => root.render(<App />));
    const map = container.querySelectorAll<HTMLButtonElement>(".mobile-switch button")[1];
    await act(async () => map.click());
    await act(async () => mapState.elements[3].click());
    expect(container.querySelector(".jobs-panel")?.classList.contains("mobile-hidden")).toBe(false);
    expect(container.querySelectorAll(".job-list button")[3].getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps sample list usable when WebGL initialization fails", async () => {
    mapState.failInit = true;
    await act(async () => root.render(<App />));
    expect(container.textContent).toContain("Map unavailable");
    expect(container.querySelectorAll(".job-list button")).toHaveLength(5);
  });

  it("opens verified catalog only on demand and shows checked destination provenance", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const fetchMock = vi.fn(async (input: string) => ({ ok: true, json: async () => input.includes(`/${id}`)
      ? { id, listings: [{ id, title: "Technician", description: "Approved listing", employerName: "Workshop",
        source: { key: "fixture", name: "Fixture Source", attribution: "Fixture attribution", termsVersion: "fixture-only-v1" },
        upstreamPublisher: { name: "Publisher", listingId: "source-1" },
        publishedAt: null, lastObservedAt: "2026-01-01T00:00:00Z", destinationCheckedAt: "2026-01-01T00:00:00Z",
        location: { label: "Lyon", precision: "commune" },
        applicationDestination: { url: "https://jobs.example.org/apply", domain: "jobs.example.org" } }] }
      : { items: [{ id, title: "Technician", employerName: "Workshop", publishedAt: null }], nextCursor: null } }));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => root.render(<App />));
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => container.querySelectorAll<HTMLButtonElement>(".source-nav button")[1].click());
    expect(container.querySelector('[aria-label="France Travail Source status"]')).toBeNull();
    expect(container.querySelector('[aria-label="France Travail Source warning"]')).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledWith("/api/opportunities?limit=20", expect.objectContaining({ credentials: "same-origin" }));
    const job = container.querySelector<HTMLButtonElement>(".job-list button");
    expect(job?.textContent).toContain("Technician");
    await act(async () => job?.click());
    const link = container.querySelector<HTMLAnchorElement>(".catalog-apply");
    expect(link?.href).toBe("https://jobs.example.org/apply");
    expect(link?.rel).toBe("noopener noreferrer");
    expect(container.textContent).toContain("Published by Publisher");
    expect(container.textContent).toContain("Source terms version: fixture-only-v1");
  });

  it("retries failed detail when same catalog card is clicked again", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    let detailAttempts = 0;
    const fetchMock = vi.fn(async (input: string) => {
      if (input.includes(`/${id}`)) {
        detailAttempts++;
        if (detailAttempts === 1) throw new Error("Temporary detail failure");
        return { ok: true, json: async () => ({ id, listings: [{ id, title: "Technician",
          source: { key: "fixture", name: "Fixture Source", attribution: "Synthetic", termsVersion: "fixture-only-v1" },
          applicationDestination: { url: "https://jobs.example.org/apply", domain: "jobs.example.org" } }] }) };
      }
      return { ok: true, json: async () => ({ items: [{ id, title: "Technician", employerName: null,
        publishedAt: null }], nextCursor: null }) };
    });
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => root.render(<App />));
    await act(async () => container.querySelectorAll<HTMLButtonElement>(".source-nav button")[1].click());
    const card = container.querySelector<HTMLButtonElement>(".job-list button");
    await act(async () => card?.click());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Temporary detail failure");
    await act(async () => card?.click());
    expect(detailAttempts).toBe(2);
    expect(container.querySelector<HTMLAnchorElement>(".catalog-apply")?.href).toBe("https://jobs.example.org/apply");
  });

  it("removes selected Apply link if catalog detail is revoked while view stays open", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    let revoked = false;
    const fetchMock = vi.fn(async (input: string) => input.includes(`/${id}`)
      ? revoked ? { ok: false, status: 404 } : { ok: true, json: async () => ({ id, listings: [{
        id, title: "Technician", source: { key: "france-travail", name: "France Travail",
          attribution: "France Travail", termsVersion: "accepted" },
        applicationDestination: { url: "https://candidat.francetravail.fr/offres/recherche/detail/123",
          domain: "candidat.francetravail.fr" },
      }] }) }
      : { ok: true, json: async () => ({ items: [{ id, title: "Technician", employerName: null,
        publishedAt: null }], nextCursor: null }) });
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => root.render(<App />));
    await act(async () => container.querySelectorAll<HTMLButtonElement>(".source-nav button")[1].click());
    await act(async () => container.querySelector<HTMLButtonElement>(".job-list button")?.click());
    expect(container.querySelector(".catalog-apply")).not.toBeNull();
    revoked = true;
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    expect(container.querySelector(".catalog-apply")).toBeNull();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("404");
  });

  it("keeps sample atlas usable when verified catalog is empty", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ items: [], nextCursor: null }) })));
    await act(async () => root.render(<App />));
    await act(async () => container.querySelectorAll<HTMLButtonElement>(".source-nav button")[1].click());
    expect(container.textContent).toContain("No verified listings available");
    await act(async () => container.querySelectorAll<HTMLButtonElement>(".source-nav button")[0].click());
    expect(container.querySelectorAll(".sample-label")).toHaveLength(5);
  });

  it("loads fixture preview only on demand and never renders Apply or links", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ items: [{
      id: "fixture-1", source: { key: "fixture", name: "Offline fixture", attribution: "Synthetic fixture" },
      title: "Synthetic engineer", employerName: "Test workshop", location: "Lyon",
      publishedAt: "2026-01-01T00:00:00.000Z", applicationDestination: { url: "https://secret.example/apply" },
    }] }) }));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => root.render(<App />));
    expect(fetchMock).not.toHaveBeenCalled();
    const persistentStatus = container.querySelector('[aria-label="France Travail Source status"]');
    await act(async () => container.querySelectorAll<HTMLButtonElement>(".source-nav button")[2].click());
    expect(container.querySelector('[aria-label="France Travail Source status"]')).toBe(persistentStatus);
    expect(fetchMock).toHaveBeenCalledWith("/api/fixture-preview", expect.objectContaining({ credentials: "same-origin" }));
    expect(container.textContent).toContain("Synthetic engineer");
    expect(container.textContent).toContain("Not verified live jobs");
    expect(container.querySelectorAll(".fixture-list a, .fixture-list button, .catalog-apply")).toHaveLength(0);
    expect(container.innerHTML).not.toContain("secret.example");
    await act(async () => container.querySelectorAll<HTMLButtonElement>(".source-nav button")[0].click());
    expect(container.querySelectorAll(".sample-label")).toHaveLength(5);
  });

  it("keeps fixture failure isolated from sample and verified catalog", async () => {
    const fetchMock = vi.fn(async (input: string) => {
      if (input === "/api/fixture-preview") return { ok: false, json: async () => ({}) };
      return { ok: true, json: async () => ({ items: [], nextCursor: null }) };
    });
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => root.render(<App />));
    await act(async () => container.querySelectorAll<HTMLButtonElement>(".source-nav button")[2].click());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Fixture preview unavailable");
    await act(async () => container.querySelectorAll<HTMLButtonElement>(".source-nav button")[1].click());
    expect(fetchMock).toHaveBeenCalledWith("/api/opportunities?limit=20", expect.anything());
    await act(async () => container.querySelectorAll<HTMLButtonElement>(".source-nav button")[0].click());
    expect(container.querySelectorAll(".sample-label")).toHaveLength(5);
  });

  it("keeps catalog failure isolated from the sample atlas", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("Connection unavailable"); }));
    await act(async () => root.render(<App />));
    await act(async () => container.querySelectorAll<HTMLButtonElement>(".source-nav button")[1].click());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Connection unavailable");
    await act(async () => container.querySelectorAll<HTMLButtonElement>(".source-nav button")[0].click());
    expect(container.querySelectorAll(".sample-label")).toHaveLength(5);
  });
});
