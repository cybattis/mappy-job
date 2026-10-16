// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SourceStatusPanel } from "./SourceStatusPanel.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const healthy = {
  sourceKey: "france-travail", health: "healthy", running: false,
  lastCompleteAt: "2026-10-05T10:00:00.000Z", nextFreshnessDeadline: "2026-10-06T10:00:00.000Z", nextRunAt: "2026-10-05T11:00:00.000Z",
  counts: { available: 3, stale: 0, withdrawn: 1, suppressed: 2 }, lastError: null, lastRun: null,
};
describe("persistent France Travail status", () => {
  let container: HTMLDivElement;
  let root: Root;
  let current: typeof healthy;
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.useFakeTimers();
    current = { ...healthy };
    container = document.createElement("div"); document.body.append(container); root = createRoot(container);
    fetchMock = vi.fn(async () => new Response(JSON.stringify(current), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });
  it("shows a completed publication day separately from nationwide coverage and pending links", async () => {
    fetchMock.mockResolvedValue(Response.json({...healthy,health:'degraded',lastCompleteAt:null,nextFreshnessDeadline:null,
      lastRun:{status:'completed',complete:true,committed:true,creationWindow:{from:'2026-10-14T22:00:00Z',to:'2026-10-15T22:00:00Z',endExclusive:true}}}));
    await act(async()=>root.render(<SourceStatusPanel/>));
    expect(container.textContent).toContain('published yesterday');
    expect(container.textContent).toContain('Europe/Paris');
    expect(container.textContent).toContain('Day collection completed');
    expect(container.textContent).toContain('awaiting an application-link check remain suppressed');
    expect(container.textContent).not.toContain('synchronization failed');
  });
  it("keeps stale and failed evidence visible until recovery and invalidates catalog", async () => {
    const onChange = vi.fn();
    await act(async () => root.render(<SourceStatusPanel onChange={onChange} />));
    expect(container.textContent).toContain("3 available");
    expect(container.textContent).toContain(healthy.nextFreshnessDeadline);
    current = { ...healthy, health: "stale", counts: { ...healthy.counts, available: 0, stale: 3 } };
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Stale listings are excluded");
    expect(container.textContent).toContain("0 available · 3 stale");
    current = { ...current, health: "degraded", lastError: "SOURCE_REQUEST_FAILED" as never };
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("nationwide coverage is incomplete");
    expect(container.textContent).toContain("SOURCE_REQUEST_FAILED");
    current = { ...healthy };
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(onChange).toHaveBeenCalledTimes(3);
  });
  it("keeps controls on the dedicated page while banner polling invalidates stale catalog detail", async () => {
    const onChange = vi.fn();
    await act(async () => root.render(<SourceStatusPanel mode="banner" onChange={onChange} />));
    expect(container.textContent).toBe("");
    current = { ...healthy, health: "stale", counts: { ...healthy.counts, available: 0, stale: 3 } };
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(onChange).toHaveBeenCalledOnce();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Stale listings are excluded");
    expect(container.querySelector("a")?.getAttribute("href")).toBe("#france-travail");
    expect(container.querySelector("button")).toBeNull();
    expect(container.querySelector("dl")).toBeNull();
    const requests = fetchMock.mock.calls.length;
    await act(async () => root.render(<SourceStatusPanel mode="page" onChange={onChange} />));
    expect(container.querySelector("h1")?.textContent).toBe("France Travail Source status");
    expect(container.textContent).toContain("0 available · 3 stale");
    expect(container.querySelector("button")?.textContent).toBe("Run now");
    expect(fetchMock).toHaveBeenCalledTimes(requests);
    await act(async () => root.render(<SourceStatusPanel mode="hidden" onChange={onChange} />));
    expect(container.textContent).toBe("");
    current = { ...healthy };
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("explains authentication failure without exposing provider response data", async () => {
    current = { ...healthy, health: "degraded", lastError: "FRANCE_TRAVAIL_AUTHENTICATION_FAILED" as never };
    await act(async () => root.render(<SourceStatusPanel />));
    expect(container.textContent).toContain("France Travail rejected authentication");
    expect(container.textContent).toContain("application access to the job-offers API");
    expect(container.textContent).toContain("FRANCE_TRAVAIL_AUTHENTICATION_FAILED");
    expect(container.textContent).not.toContain("PRIVATE_PROVIDER_BODY");
  });

  it("explains the failed coverage check and retains safe numeric evidence in the run report", async () => {
    fetchMock.mockResolvedValue(Response.json({ ...healthy, health: "degraded",
      lastError: "FRANCE_TRAVAIL_COVERAGE_INCOMPLETE", lastRun: {
        runId: "coverage-run", mode: "manual", scope: "complete", startedAt: healthy.lastCompleteAt,
        completedAt: healthy.lastCompleteAt, baseCheckpoint: null, checkpoint: null,
        attempts: 4, retries: 3, rateLimits: 0, retryAfterSeconds: null, coverage: null,
        partitions: { expected: 0, completed: 0 }, complete: false, committed: false,
        status: "failed", counts: { fetched: 0, accepted: 0, quarantined: 0, updated: 0, withdrawn: 0 },
        ingestionRunId: null, failure: { reason: "coverage-incomplete",
          coverage: { check: "page-length", expected: 150, observed: 149 } },
      } }));
    await act(async () => root.render(<SourceStatusPanel />));
    expect(container.textContent).toContain("Coverage check: A search page contained a different number of listings");
    expect(container.querySelector("details")?.textContent).toContain('"expected":150,"observed":149');
    expect(container.textContent).toContain("Previous catalog data is preserved");
  });

  it("explains a committed partial import without claiming fresh or complete coverage", async () => {
    fetchMock.mockResolvedValue(Response.json({ ...healthy, health: "degraded", lastCompleteAt: null,
      nextFreshnessDeadline: null, counts: { available: 149, stale: 0, withdrawn: 0, suppressed: 0 },
      lastError: "FRANCE_TRAVAIL_INCOMPLETE", lastRun: { status: "incomplete", committed: true, complete: false,
        counts: { fetched: 149, accepted: 149, updated: 149, quarantined: 0, withdrawn: 0 } } }));
    await act(async () => root.render(<SourceStatusPanel />));
    expect(container.textContent).toContain("Observed listings were saved with partial coverage");
    expect(container.textContent).toContain("Missing listings were not withdrawn");
    expect(container.textContent).toContain("the last complete reconciliation was not changed");
    expect(container.textContent).toContain("checked application links remain searchable");
    expect(container.textContent).toContain("149 available · 0 stale");
  });

  it("shows live attempt counts and activity, then distinguishes saving from collection", async () => {
    const lastRun = { status: "running", attempts: 3,
      counts: { fetched: 151, accepted: 150, quarantined: 1, updated: 0, withdrawn: 0 },
      progress: { phase: "collecting", updatedAt: "2026-10-15T17:00:00.000Z" } };
    fetchMock.mockResolvedValue(Response.json({ ...healthy, running: true, lastRun }));
    await act(async () => root.render(<SourceStatusPanel />));
    expect(container.textContent).toContain("Collecting and validating listings.");
    expect(container.textContent).toContain("Attempt 3: 151 fetched, 150 accepted, 1 quarantined.");
    expect(container.textContent).toContain("Last activity: 2026-10-15T17:00:00.000Z");
    expect(container.textContent).toContain("Coverage validation can continue without increasing them");
    expect(container.querySelector("button")?.disabled).toBe(true);
    fetchMock.mockResolvedValue(Response.json({ ...healthy, running: true,
      lastRun: { ...lastRun, progress: { ...lastRun.progress, phase: "committing" } } }));
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(container.textContent).toContain("Saving validated listings.");
    expect(container.textContent).not.toContain("Collecting and validating listings.");
  });

  it.each(["unconfigured", "denied"])("disables Run now when %s", async (health) => {
    current = { ...healthy, health };
    await act(async () => root.render(<SourceStatusPanel />));
    expect(container.querySelector("button")?.disabled).toBe(true);
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
  });
  it("allows one manual request and refreshes status after acceptance", async () => {
    let accept!: () => void;
    fetchMock.mockImplementation(async (_url: string, options?: RequestInit) => {
      if (options?.method === "POST") { await new Promise<void>((resolve) => { accept = resolve; }); current = { ...healthy, running: true }; }
      return new Response(JSON.stringify(current), { status: 200 });
    });
    await act(async () => root.render(<SourceStatusPanel />));
    const button = container.querySelector("button")!;
    await act(async () => { button.click(); button.click(); });
    expect(button.disabled).toBe(true);
    expect(fetchMock.mock.calls.filter((call) => call[1]?.method === "POST")).toHaveLength(1);
    const post = fetchMock.mock.calls.find((call) => call[1]?.method === "POST")!;
    expect(post[1]).toMatchObject({ credentials: "same-origin", body: "{}", headers: { "Content-Type": "application/json" } });
    await act(async () => accept());
    expect(container.textContent).toContain("Synchronization running");
    expect(button.disabled).toBe(true);
  });
  it("blocks manual requests until the Source retry deadline", async () => {
    const deadline = new Date(Date.now() + 60_000).toISOString();
    current = { ...healthy, health: "degraded", lastError: "FRANCE_TRAVAIL_RATE_LIMITED" as never, nextRunAt: deadline };
    await act(async () => root.render(<SourceStatusPanel />));
    const button = container.querySelector("button")!;
    expect(button.disabled).toBe(true);
    expect(container.textContent).toContain(`France Travail limits requests until ${deadline}`);
    await act(async () => button.click());
    expect(fetchMock.mock.calls.some(call => call[1]?.method === "POST")).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(button.disabled).toBe(false);
    expect(container.textContent).not.toContain("France Travail limits requests until");
  });
  it("keeps manual requests disabled for an unsupported retry delay", async () => {
    current = { ...healthy, health: "degraded", lastError: "FRANCE_TRAVAIL_RATE_LIMIT_UNSUPPORTED" as never,
      nextRunAt: new Date(Date.now() - 60_000).toISOString() };
    await act(async () => root.render(<SourceStatusPanel />));
    const button = container.querySelector("button")!;
    expect(button.disabled).toBe(true);
    expect(container.textContent).toContain("Synchronization is paused");
    await act(async () => { button.click(); await vi.advanceTimersByTimeAsync(120_000); button.click(); });
    expect(button.disabled).toBe(true);
    expect(fetchMock.mock.calls.some(call => call[1]?.method === "POST")).toBe(false);
  });
  it("never renders upstream response bodies on failed status or manual requests", async () => {
    await act(async () => root.render(<SourceStatusPanel />));
    fetchMock.mockResolvedValue(new Response("SECRET_PROVIDER_PAYLOAD", { status: 500 }));
    await act(async () => container.querySelector("button")!.click());
    expect(container.textContent).toContain("could not be started");
    expect(container.textContent).not.toContain("SECRET_PROVIDER_PAYLOAD");
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(container.textContent).toContain("Freshness cannot be confirmed");
    expect(container.textContent).not.toContain("SECRET_PROVIDER_PAYLOAD");
  });
});
