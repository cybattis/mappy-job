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
  });

  it("shows labeled fictional jobs without fetching live listings or checking validity", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    await act(async () => root.render(<App />));
    expect(container.querySelectorAll(".job-list li")).toHaveLength(5);
    expect(container.textContent).toContain("SYNTHETIC DATA");
    expect(container.textContent).toContain("NOT LIVE JOBS");
    expect(container.querySelectorAll(".sample-label")).toHaveLength(5);
    expect(fetchSpy).not.toHaveBeenCalled();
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

  it("keeps job list available when map reports tile failure", async () => {
    await act(async () => root.render(<App />));
    await act(async () => mapState.handlers.error());
    expect(container.textContent).toContain("Map unavailable");
    expect(container.querySelectorAll(".job-list button")).toHaveLength(5);
  });
});
