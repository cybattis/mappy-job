// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import type { SearchCard, SearchResponse } from "../modules/search/types.js";
const state = vi.hoisted(() => ({
  handlers: {} as Record<string, () => void>,
  markers: [] as HTMLElement[],
  centers: [] as unknown[],
  styles: [] as unknown[],
  options: [] as Record<string, unknown>[],
  bounds: [] as [number, number][][],
  center: { lat: 48.8566, lng: 2.3522 },
  fail: false,
}));
vi.mock("maplibre-gl", () => ({
  Map: class {
    constructor(options: Record<string, unknown>) {
      state.options.push(options);
      if (state.fail) throw new Error("No WebGL");
    }
    addControl() {}
    on(event: string, callback: () => void) {
      state.handlers[event] = callback;
    }
    remove() {}
    resize() {}
    getCenter() {
      return state.center;
    }
    getZoom() {
      return 7;
    }
    project(point: [number, number]) {
      return { x: point[0] * 100, y: point[1] * 100 };
    }
    easeTo(value: unknown) {
      state.centers.push(value);
    }
    jumpTo(value: unknown) {
      state.centers.push(value);
    }
    setMaxBounds(value: [number, number][]) {
      state.bounds.push(value);
    }
    setStyle(value: unknown) {
      state.styles.push(value);
    }
  },
  Marker: class {
    element: HTMLElement;
    constructor(options: { element: HTMLElement }) {
      this.element = options.element;
      state.markers.push(this.element);
    }
    setLngLat() {
      return this;
    }
    addTo() {
      return this;
    }
    getElement() {
      return this.element;
    }
    remove() {
      const index = state.markers.indexOf(this.element);
      if (index >= 0) state.markers.splice(index, 1);
    }
  },
  NavigationControl: class {},
}));
import { RealSearchPanel } from "./RealSearchPanel.js";
import { clusterCards, fanOffset } from "./map-clusters.js";
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
let element: HTMLDivElement, root: Root;
const card = (id = "one", longitude = 2.3522): SearchCard => ({
  id,
  listingId: `listing-${id}`,
  title: `Engineer ${id}`,
  employerName: "Company",
  publishedAt: "2026-01-01T00:00:00Z",
  updatedAt: null,
  source: { key: "france-travail", name: "France Travail" },
  memberCount: 2,
  sourceCount: 2,
  qualifyingMemberCount: 1,
  destinationCheckedAt: new Date().toISOString(),
  location: {
    label: "Paris",
    precision: "commune",
    latitude: 48.8566,
    longitude,
    distanceMeters: 900,
  },
  rankingReasons: ["All terms in title or occupation", "Commune approximation"],
});
const response = (items = [card()]): SearchResponse => ({
  queryFingerprint: "hash",
  cutoff: new Date().toISOString(),
  projectionVersion: "search-v1",
  sort: "best-match",
  anchor: null,
  sections: {
    local: { items, total: items.length, nextCursor: null },
    remote: { items: [], total: 0, nextCursor: null },
    broad: { items: [], total: 0, nextCursor: null },
  },
  suggestions: [],
});
const sourceDetail = (id: string) => ({
  id,
  listings: [
    {
      id: `listing-${id}`,
      title: `Engineer ${id}`,
      description: "Original Source text",
      employerName: "Company",
      lifecycle: "available",
      source: {
        key: "france-travail",
        name: "France Travail",
        attribution: "France Travail attribution",
        termsVersion: "terms-v1",
        license: null,
      },
      upstreamPublisher: { name: "Publisher", listingId: "up-1" },
      publishedAt: null,
      updatedAt: null,
      lastObservedAt: new Date().toISOString(),
      destinationCheckedAt: new Date().toISOString(),
      transformationVersion: "prepare-v2",
      normalizationMetadata: {},
      normalized: {
        workLocationMode: "on-site",
        contractCode: "CDI",
        occupationCodes: ["M1805"],
      },
      location: {
        label: "Paris",
        precision: "commune",
        latitude: 48.8566,
        longitude: 2.3522,
      },
      applicationDestination: {
        url: "https://candidat.francetravail.fr/offres/recherche/detail/ONE",
        domain: "candidat.francetravail.fr",
      },
    },
  ],
});
function mockApi(searchResult: SearchResponse = response()) {
  return vi.fn(async (url: string, options?: RequestInit) => ({
    ok: true,
    json: async () => {
      if (url === "/api/search/categories")
        return [{ code: "M18", label: "Informatique", parentCode: "M" }];
      if (url === "/api/geography/status") return { pending: 2, failed: 1 };
      if (url.startsWith("/api/geography/anchors"))
        return [
          {
            communeCode: "75056",
            postalCode: "75001",
            name: "Paris",
            latitude: 48.8566,
            longitude: 2.3522,
          },
          {
            communeCode: "75056",
            postalCode: "75002",
            name: "Paris",
            latitude: 48.8566,
            longitude: 2.3522,
          },
        ];
      if (url.startsWith("/api/opportunities/"))
        return sourceDetail(url.split("/").at(-1)!);
      if (url.startsWith("/api/possible-duplicates"))
        return { items: [], nextCursor: null };
      return searchResult;
    },
  }));
}
async function input(selector: string, value: string) {
  const node = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    selector,
  )!;
  const prototype =
    node instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(node, value);
    node.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function click(text: string) {
  const button = [
    ...document.querySelectorAll<HTMLButtonElement>("button"),
  ].find((button) => button.textContent === text)!;
  expect(button).toBeTruthy();
  await act(async () => {
    button.focus();
    button.click();
  });
}
async function search() {
  await input(".search-bar input", "engineer");
  await act(async () =>
    element
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
}
beforeEach(() => {
  state.options = [];
  state.bounds = [];
  state.handlers = {};
  state.markers = [];
  state.centers = [];
  state.styles = [];
  state.fail = false;
  state.center = { lat: 48.8566, lng: 2.3522 };
  element = document.createElement("div");
  document.body.append(element);
  root = createRoot(element);
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
    callback();
    return 1;
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  element.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
it("requires explicit search and renders Source/check ages, precise grouping and ranking facts", async () => {
  const fetch = mockApi();
  vi.stubGlobal("fetch", fetch);
  await act(async () => root.render(<RealSearchPanel />));
  expect(fetch.mock.calls.some(([url]) => url === "/api/search")).toBe(false);
  expect(element.textContent).not.toContain("pending ·");
  expect(fetch.mock.calls.some(([url]) => url === "/api/geography/status")).toBe(false);
  await search();
  expect(element.textContent).toContain(
    "2 listings · 2 Sources · 1 qualifying",
  );
  expect(element.textContent).toContain("commune (approximate)");
  expect(element.textContent).toContain("Last checked");
  expect(
    fetch.mock.calls.find(([url]) => url === "/api/search")?.[1],
  ).toMatchObject({
    method: "POST",
    credentials: "same-origin",
    headers: { 'content-type': 'application/json' },
  });
});
it("synchronizes marker/list focus and applies panning only through explicit Search this area with retained radius", async () => {
  const fetch = mockApi(response([card("one"), card("two", 4.5)]));
  vi.stubGlobal("fetch", fetch);
  await act(async () => root.render(<RealSearchPanel />));
  await search();
  await act(async () => state.markers[1].click());
  expect(
    element.querySelectorAll(".search-card")[1].getAttribute("aria-pressed"),
  ).toBe("true");
  expect(document.activeElement).toBe(
    element.querySelectorAll(".search-card")[1],
  );
  await act(async () =>
    element.querySelector<HTMLButtonElement>(".search-card")!.click(),
  );
  expect(state.centers).toHaveLength(1);
  const before = fetch.mock.calls.filter(
    ([url]) => url === "/api/search",
  ).length;
  state.center = { lat: -20.8, lng: 55.4 };
  await act(async () => state.handlers.moveend());
  await act(async () => state.handlers.moveend());
  expect(
    fetch.mock.calls.filter(([url]) => url === "/api/search"),
  ).toHaveLength(before);
  await click("Search this area · 10 km");
  const body = JSON.parse(
    fetch.mock.calls.filter(([url]) => url === "/api/search").at(-1)![1]!
      .body as string,
  );
  expect(body.anchor).toEqual({
    kind: "map",
    latitude: -20.8,
    longitude: 55.4,
  });
  expect(body.radiusKm).toBe(10);
});
it("uses draft facets, explicit Apply, clear and removable chips with trapped keyboard focus", async () => {
  const fetch = mockApi();
  vi.stubGlobal("fetch", fetch);
  await act(async () => root.render(<RealSearchPanel />));
  await click("Filters (0)");
  const dialog = document.querySelector("[role=dialog]")!;
  const permanent = [...dialog.querySelectorAll("label")]
    .find((label) => label.textContent === "Permanent")!
    .querySelector<HTMLInputElement>("input")!;
  await act(async () => permanent.click());
  expect(fetch.mock.calls.some(([url]) => url === "/api/search")).toBe(false);
  const first = dialog.querySelector<HTMLButtonElement>("button")!,
    last = [...dialog.querySelectorAll<HTMLButtonElement>("button")].at(-1)!;
  last.focus();
  await act(async () =>
    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Tab",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  expect(document.activeElement).toBe(first);
  await click("Apply filters");
  expect(document.querySelector("[role=dialog]")).toBeNull();
  expect(document.activeElement?.textContent).toBe("Filters (1)");
  await search();
  expect(
    JSON.parse(
      fetch.mock.calls.find(([url]) => url === "/api/search")![1]!
        .body as string,
    ).contracts,
  ).toEqual(["permanent"]);
  await act(async () =>
    element
      .querySelector<HTMLButtonElement>(
        '[aria-label="Remove contracts permanent"]',
      )!
      .click(),
  );
  expect(element.textContent).toContain("Edits are not applied");
  await click("Filters (0)");
  await act(async () =>
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    ),
  );
  expect(document.querySelector("[role=dialog]")).toBeNull();
});
it("offers ambiguous commune/postal pairs, commits only chosen pair and sends selected radius", async () => {
  vi.useFakeTimers();
  const fetch = mockApi();
  vi.stubGlobal("fetch", fetch);
  await act(async () => root.render(<RealSearchPanel />));
  await input(".anchor-field input", "7500");
  await act(async () => vi.advanceTimersByTimeAsync(250));
  expect(element.querySelectorAll(".anchor-options button")).toHaveLength(2);
  await click("Paris · 75002 · INSEE 75056");
  const radius =
    element.querySelectorAll<HTMLSelectElement>(".search-bar select")[0];
  await act(async () => {
    radius.value = "25";
    radius.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await search();
  const body = JSON.parse(
    fetch.mock.calls.find(([url]) => url === "/api/search")![1]!.body as string,
  );
  expect(body.anchor).toEqual({
    kind: "commune",
    communeCode: "75056",
    postalCode: "75002",
  });
  expect(body.radiusKm).toBe(25);
});
it("loads independent remote section cursor and reveals broad claims explicitly without mixing initial map results", async () => {
  const page = response();
  page.sections.remote = { items: [], total: 3, nextCursor: "remote-start" };
  page.sections.broad = {
    items: [
      {
        ...card("broad"),
        location: { ...card().location!, precision: "department" },
      },
    ],
    total: 1,
    nextCursor: null,
  };
  const fetch = mockApi(page);
  vi.stubGlobal("fetch", fetch);
  await act(async () => root.render(<RealSearchPanel />));
  await search();
  expect(element.querySelector(".result-broad .search-card")).toBeNull();
  expect(state.markers).toHaveLength(1);
  await click("Load 50 more remote opportunities");
  expect(
    JSON.parse(
      fetch.mock.calls.filter(([url]) => url === "/api/search").at(-1)![1]!
        .body as string,
    ),
  ).toMatchObject({ section: "remote", cursor: "remote-start", limit: 50 });
  await click("Reveal broad results");
  expect(element.querySelector(".result-broad .search-card")).not.toBeNull();
  const reveal = element.querySelector<HTMLInputElement>(
    ".result-broad input[type=checkbox]",
  )!;
  await act(async () => reveal.click());
  expect(state.markers.length).toBeGreaterThan(0);
});
it("keeps coordinates unchanged in screen clusters and coincident fan-out", () => {
  const cards = [card("a"), card("b"), card("c", 2.6)],
    before = JSON.stringify(cards);
  const clusters = clusterCards(cards, (coordinate) => ({
    x: coordinate[0] * 100,
    y: coordinate[1] * 100,
  }));
  expect(clusters).toHaveLength(1);
  expect(clusters[0].cards).toHaveLength(3);
  const coincident = clusterCards(cards.slice(0, 2), () => ({
    x: 10,
    y: 10,
  }))[0];
  expect(coincident.coincident).toBe(true);
  expect(fanOffset(0, 2)).not.toEqual(fanOffset(1, 2));
  expect(JSON.stringify(cards)).toBe(before);
});
it("retains usable search/list/detail on map errors and changes tiles only after manual fallback", async () => {
  const fetch = mockApi();
  vi.stubGlobal("fetch", fetch);
  await act(async () => root.render(<RealSearchPanel />));
  await search();
  await act(async () => state.handlers.error());
  expect(state.styles).toHaveLength(0);
  expect(element.textContent).toContain("Map unavailable");
  await click("Use OpenStreetMap Standard fallback");
  expect(JSON.stringify(state.styles[0])).toContain(
    "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  );
  expect(element.textContent).toContain("OpenStreetMap contributors");
  await click("Review Sources and apply");
  expect(document.querySelector(".catalog-apply")).not.toBeNull();
  expect(document.body.textContent).toContain("Published by Publisher");
});
it("requires review reason, posts exact pair decision then refreshes search and queue", async () => {
  const pair = {
    leftListingId: "left",
    rightListingId: "right",
    leftOpportunityId: "l",
    rightOpportunityId: "r",
    left: {
      title: "Left",
      employerName: "Employer",
      sourceKey: "france-travail",
    },
    right: {
      title: "Right",
      employerName: "Employer",
      sourceKey: "la-bonne-alternance",
    },
    reasons: ["Similar title only"],
  };
  const base = mockApi(),
    fetch = vi.fn(async (url: string, options?: RequestInit) =>
      url.startsWith("/api/possible-duplicates") && !url.endsWith("/review")
        ? { ok: true, json: async () => ({ items: [pair], nextCursor: null }) }
        : base(url, options),
    );
  vi.stubGlobal("fetch", fetch);
  await act(async () => root.render(<RealSearchPanel />));
  await search();
  await click("Review possible duplicates");
  const merge = [
    ...document.querySelectorAll<HTMLButtonElement>("button"),
  ].find((button) => button.textContent === "Merge this pair")!;
  expect(merge.disabled).toBe(true);
  await input("textarea", "Confirmed same underlying job");
  await click("Merge this pair");
  const body = JSON.parse(
    fetch.mock.calls.find(
      ([url]) => url === "/api/possible-duplicates/review",
    )![1]!.body as string,
  );
  expect(body).toEqual({
    leftListingId: "left",
    rightListingId: "right",
    action: "merge",
    reason: "Confirmed same underlying job",
  });
  expect(
    fetch.mock.calls.filter(([url]) => url === "/api/search"),
  ).toHaveLength(2);
});
it("removes Apply immediately on trusted-detail refresh or revocation and retries same card", async () => {
  const base = mockApi();
  let revoked = false;
  const fetch = vi.fn(async (url: string, options?: RequestInit) =>
    url.startsWith("/api/opportunities/") && revoked
      ? { ok: false, status: 404, json: async () => ({}) }
      : base(url, options),
  );
  vi.stubGlobal("fetch", fetch);
  await act(async () => root.render(<RealSearchPanel />));
  await search();
  await click("Review Sources and apply");
  expect(document.querySelector(".catalog-apply")).not.toBeNull();
  revoked = true;
  await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  expect(document.querySelector(".catalog-apply")).toBeNull();
  expect(document.body.textContent).toContain("404");
  await click("Close");
  revoked = false;
  await click("Review Sources and apply");
  expect(document.querySelector(".catalog-apply")).not.toBeNull();
});
it("defaults narrow layout to list and preserves selected card when switching views", async () => {
  const fetch = mockApi();
  vi.stubGlobal("fetch", fetch);
  await act(async () => root.render(<RealSearchPanel />));
  await search();
  expect(element.querySelector(".mobile-view-list")).not.toBeNull();
  await click("Map");
  expect(element.querySelector(".mobile-view-map")).not.toBeNull();
  await act(async () => state.markers[0].click());
  expect(element.querySelector(".mobile-view-list")).not.toBeNull();
  expect(element.querySelector(".selected-result")).not.toBeNull();
});

it("spaces 52 coincident marker buttons at least 44 pixels apart within a compact grid", () => {
  const offsets = Array.from({ length: 52 }, (_, index) =>
    fanOffset(index, 52),
  );
  for (let left = 0; left < offsets.length; left++) {
    for (let right = left + 1; right < offsets.length; right++) {
      expect(
        Math.hypot(
          offsets[left][0] - offsets[right][0],
          offsets[left][1] - offsets[right][1],
        ),
      ).toBeGreaterThanOrEqual(44);
    }
  }
  const xs = offsets.map(([x]) => x),
    ys = offsets.map(([, y]) => y);
  expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(350);
  expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(350);
});

it("constrains the initial map to mainland France and Corsica without wrapped worlds", async () => {
  vi.stubGlobal("fetch", mockApi());
  await act(async () => root.render(<RealSearchPanel />));
  expect(state.options[0].renderWorldCopies).toBe(false);
  expect(state.options[0].minZoom).toBeGreaterThanOrEqual(5);
  expect(state.options[0].maxBounds).toEqual([[-5.6, 41.2], [10, 51.6]]);
});
it.each([
  { name: "Corsica", longitude: 8.74, latitude: 41.92 },
  { name: "Guadeloupe", longitude: -61.53, latitude: 16.24 },
  { name: "Martinique", longitude: -61.07, latitude: 14.61 },
  { name: "French Guiana", longitude: -52.33, latitude: 4.94 },
  { name: "Réunion", longitude: 55.45, latitude: -20.88 },
  { name: "Mayotte", longitude: 45.23, latitude: -12.78 },
])("keeps $name reachable with bounded navigation and no automatic search", async ({ longitude, latitude }) => {
  const item = card();
  item.location = { ...item.location!, longitude, latitude };
  const fetch = mockApi(response([item]));
  vi.stubGlobal("fetch", fetch);
  await act(async () => root.render(<RealSearchPanel />));
  await search();
  await act(async () => element.querySelector<HTMLButtonElement>(".search-card")!.click());
  const [[west, south], [east, north]] = state.bounds.at(-1)!;
  expect(longitude).toBeGreaterThanOrEqual(west);
  expect(longitude).toBeLessThanOrEqual(east);
  expect(latitude).toBeGreaterThanOrEqual(south);
  expect(latitude).toBeLessThanOrEqual(north);
  expect(east - west).toBeLessThan(16);
  expect(north - south).toBeLessThan(11);
  expect(state.centers.at(-1)).toMatchObject({ center: [longitude, latitude] });
  expect(fetch.mock.calls.filter(([url]) => url === "/api/search")).toHaveLength(1);
});
