import { describe, expect, it, vi } from "vitest";
import { checkDestination, type DestinationDependencies, type DestinationRule, type HeadRequest } from "./check-destination.js";

const rule: DestinationRule = { hostname: "jobs.example", path: /^\/jobs\/[a-z0-9]+$/, query: { src: /^[a-z]+$/ } };
const url = "https://jobs.example/jobs/alpha";
const setup = (addresses: readonly string[] = ["8.8.8.8"], status = 200) => {
  const resolve = vi.fn(async () => addresses);
  const head = vi.fn(async (_request: HeadRequest) => ({ status }));
  return { resolve, head };
};

describe("checkDestination", () => {
  it("passes chosen public address, hostname and manual redirect contract to HEAD", async () => {
    const deps = setup(["8.8.8.8", "1.1.1.1"]);
    expect(await checkDestination(`${url}?src=board`, rule, deps)).toEqual({ status: "valid", code: "ok" });
    expect(deps.resolve).toHaveBeenCalledWith("jobs.example");
    expect(deps.head).toHaveBeenCalledWith(expect.objectContaining({
      address: "8.8.8.8", hostname: "jobs.example", redirect: "manual",
      url: expect.objectContaining({ pathname: "/jobs/alpha" }),
    }));
  });

  it.each([
    "http://jobs.example/jobs/alpha", "https://user@jobs.example/jobs/alpha",
    "https://jobs.example:443/jobs/alpha", `${url}#fragment`,
    "https://8.8.8.8/jobs/alpha", "https://jobs.example/other/alpha",
    `${url}?other=x`, `${url}?src=a&src=b`, `${url}?src=board%0A`,
    "https://jobs.example/jobs/%2e%2e/alpha",
    "https://jobs.example/jobs/alpha%2fsecret", "https://jobs.example\\@evil.test/jobs/alpha",
  ])("rejects unsafe URL without network access: %s", async (candidate) => {
    const deps = setup();
    expect(await checkDestination(candidate, rule, deps)).toEqual({ status: "invalid", code: "unsafe-url" });
    expect(deps.resolve).not.toHaveBeenCalled();
    expect(deps.head).not.toHaveBeenCalled();
  });

  it.each([[], ["127.0.0.1"], ["8.8.8.8", "10.0.0.1"], ["8.8.8.8", "::ffff:127.0.0.1"],
    ["::1"], ["fc00::1"], ["2001:db8::1"], ["192.0.2.1"], ["192.88.99.1"],
    ["198.51.100.1"], ["203.0.113.1"], ["bogus"]].map((addresses) => [addresses]))("rejects untrusted DNS set %j", async (addresses) => {
    const deps = setup(addresses);
    expect(await checkDestination(url, rule, deps)).toEqual({ status: "invalid", code: "unsafe-dns" });
    expect(deps.head).not.toHaveBeenCalled();
  });

  it("allows public IPv6 without treating it as private", async () => {
    const deps = setup(["2001:4860:4860::8888"]);
    expect(await checkDestination(url, rule, deps)).toEqual({ status: "valid", code: "ok" });
  });

  it.each([[204, "valid", "ok"], [404, "invalid", "not-found"], [410, "invalid", "gone"],
    [429, "retry", "rate-limited"], [503, "retry", "server-error"]] as const)(
    "classifies HEAD status %i", async (status, state, code) => {
      expect(await checkDestination(url, rule, setup(undefined, status))).toEqual({ status: state, code });
    },
  );

  it("retries thrown DNS and transport failures (including timeout)", async () => {
    const deps: DestinationDependencies = { resolve: async () => ["8.8.8.8"], head: async () => { throw new Error("timeout"); } };
    expect(await checkDestination(url, rule, deps)).toEqual({ status: "retry", code: "transport-error" });
    expect(await checkDestination(url, rule, { ...deps, resolve: async () => { throw new Error("DNS timeout"); } }))
      .toEqual({ status: "retry", code: "transport-error" });
  });

  it("re-resolves each approved redirect, stops loops and rejects cross-policy redirects", async () => {
    const deps = setup();
    deps.head.mockImplementationOnce(async () => ({ status: 302, location: "/jobs/beta" }));
    expect(await checkDestination(url, rule, deps)).toEqual({ status: "valid", code: "ok" });
    expect(deps.resolve).toHaveBeenCalledTimes(2);
    const loop = setup();
    loop.head.mockImplementation(async () => ({ status: 302, location: url }));
    expect(await checkDestination(url, rule, loop)).toEqual({ status: "invalid", code: "redirect-policy" });
    expect(loop.head).toHaveBeenCalledTimes(1);
    const cross = setup();
    cross.head.mockImplementation(async () => ({ status: 302, location: "https://evil.test/jobs/beta" }));
    expect(await checkDestination(url, rule, cross)).toEqual({ status: "invalid", code: "redirect-policy" });
    expect(cross.head).toHaveBeenCalledTimes(1);
    const malformed = setup();
    malformed.head.mockImplementationOnce(async () => ({ status: 302, location: "http://[" }));
    expect(await checkDestination(url, rule, malformed)).toEqual({ status: "invalid", code: "redirect-policy" });
  });

  it("stops after three redirects", async () => {
    const deps = setup();
    deps.head.mockImplementation(async ({ url: target }) => ({ status: 302, location: `${target.pathname}a` }));
    expect(await checkDestination(url, rule, deps)).toEqual({ status: "invalid", code: "redirect-limit" });
    expect(deps.head).toHaveBeenCalledTimes(4);
  });
});
