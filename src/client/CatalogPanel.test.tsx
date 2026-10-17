// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CatalogPanel } from "./CatalogPanel.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const listing = {
  id: "listing-1", title: "Original title", description: "Original <script>body</script>", employerName: "Original employer",
  source: { key: "france-travail", name: "France Travail", attribution: "Required attribution", termsVersion: "terms-1",
    license: { label: "Open license", url: "https://example.org/license" } },
  upstreamPublisher: { name: "Original publisher", listingId: "publisher-42" }, lifecycle: "available",
  publishedAt: "2026-01-01T12:00:00Z" as string | null, lastObservedAt: "2026-01-02T12:00:00Z", destinationCheckedAt: "2026-01-03T12:00:00Z",
  transformationVersion: "normalization-v2", normalizationMetadata: { "location.precision": { status: "inferred", transformation: "commune centroid" } },
  location: { label: "Lyon", precision: "commune" } as { label: string; precision: string } | null, applicationDestination: { url: "https://jobs.example.org/apply", domain: "jobs.example.org" },
};

describe("catalog listing provenance", () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => { container = document.createElement("div"); document.body.append(container); root = createRoot(container); });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  async function show(listings: unknown[] = [listing]) {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: true, json: async () => url.endsWith("/opportunity-1")
      ? { id: "opportunity-1", listings }
      : { items: [{ id: "opportunity-1", title: "Original title", employerName: "Original employer", publishedAt: null }], nextCursor: null } })));
    await act(async () => root.render(<CatalogPanel />));
    await act(async () => container.querySelector<HTMLButtonElement>(".job-list button")?.click());
  }

  it("renders original fields and separate Source provenance, dates, precision, disclosures, license, and permitted link", async () => {
    await show([listing, { ...listing, id: "listing-2", title: "Second Source title", source: { ...listing.source, key: "la-bonne-alternance", name: "La bonne alternance" } }]);
    const articles = container.querySelectorAll("article");
    expect(articles).toHaveLength(2);
    const text = articles[0].textContent;
    for (const value of ["Original title", "Original <script>body</script>", "Original employer", "available", "France Travail (france-travail)",
      "Original publisher", "publisher-42", "commune", "normalization-v2", "inferred", "commune centroid", "Required attribution", "terms-1"]) expect(text).toContain(value);
    expect(articles[0].querySelectorAll("time")).toHaveLength(3);
    expect([...articles[0].querySelectorAll("time")].map(node => node.dateTime)).toEqual([
      "2026-01-01T12:00:00.000Z", "2026-01-02T12:00:00.000Z", "2026-01-03T12:00:00.000Z",
    ]);
    expect(container.querySelector("script")).toBeNull();
    for (const link of articles[0].querySelectorAll<HTMLAnchorElement>('a[target="_blank"]')) { expect(link.target).toBe("_blank"); expect(link.rel).toBe("noopener noreferrer"); }
    expect(articles[0].querySelector("a")?.href).toBe("https://example.org/license");
    expect(articles[0].querySelector<HTMLAnchorElement>(".catalog-apply")?.getAttribute("href")).toBe(`/api/listings/${listing.id}/apply`);
  });

  it("renders update date, curated originals, omissions, and maintained Source logo safely", async () => {
    await show([{ ...listing, updatedAt: "2026-01-04T12:00:00Z", details: {
      territory: "france", territoryEvidence: "commune",
      sections: [{ key: "salary", values: ["<script>salary</script>", "Original salary"] }],
      omitted: ["contacts", "external-images", "external-links", "unknown-fields"],
    } }]);
    const article = container.querySelector("article")!;
    expect(article.textContent).toContain("2026-01-04T12:00:00.000Z");
    expect(article.textContent).toContain("<script>salary</script>");
    expect(article.textContent).toContain("Contact details, External images, External links, Unsupported Source fields");
    expect(article.querySelector("script")).toBeNull();
    expect(article.querySelector("img")?.alt).toBe("France Travail logo");
    expect(article.querySelector(".catalog-apply")?.textContent).toContain("Apply on jobs.example.org");
  });

  it("labels fixture and simulated destination without presenting it as live verification", async () => {
    await show([{ ...listing, source: { ...listing.source, key: "fixture", name: "Offline fixture", license: null } }]);
    expect(container.querySelector("article")?.textContent).toContain("Synthetic fixture");
    expect(container.querySelector("article")?.textContent).toContain("Simulated destination check");
    expect(container.querySelector("article")?.textContent).toContain("Synthetic fixture; no upstream license");
    expect(container.querySelector(".catalog-apply")?.textContent).toContain("Open synthetic fixture destination");
    expect(container.querySelector(".catalog-apply")?.textContent).not.toContain("Apply at");
    expect(container.querySelector("header")?.textContent).not.toContain("verified destinations only");
  });

  it("uses explicit unknown values for absent dates and location", async () => {
    await show([{ ...listing, publishedAt: null, location: null }]);
    const fields = [...container.querySelectorAll("dt")];
    expect(fields.find(node => node.textContent === "Publication date")?.nextElementSibling?.textContent).toBe("Unknown");
    expect(fields.find(node => node.textContent === "Location Precision")?.nextElementSibling?.textContent).toBe("Unknown");
  });

  it("submits a reasoned private correction while keeping Source facts visible",async()=>{
    await show();const form=container.querySelector<HTMLFormElement>("article form")!;
    const areas=form.querySelectorAll("textarea");
    await act(async()=>{
      const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!;
      setter.call(areas[0],"My private title");areas[0].dispatchEvent(new Event("input",{bubbles:true}));
      setter.call(areas[1],"Private display preference");areas[1].dispatchEvent(new Event("input",{bubbles:true}));
    });
    await act(async()=>form.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true})));
    expect(vi.mocked(fetch)).toHaveBeenCalledWith("/api/local-changes",expect.objectContaining({method:"POST",body:JSON.stringify({listingId:"listing-1",kind:"correct",reason:"Private display preference",correction:{field:"title",value:"My private title"}})}));
    expect(container.querySelector("article h2")?.textContent).toBe("Original title");
    expect(container.textContent).toContain("Private change saved");
  });

  it("keeps loading status until response arrives and reports errors without destination links", async () => {
    let reject!: (error: Error) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise((_resolve, rejection) => { reject = rejection; })));
    await act(async () => root.render(<CatalogPanel />));
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Loading catalog");
    await act(async () => reject(new Error("Catalog unavailable")));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Catalog unavailable");
    expect(container.querySelector(".catalog-apply")).toBeNull();
  });
});
