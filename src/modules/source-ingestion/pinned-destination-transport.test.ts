import { EventEmitter } from "node:events";
import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPinnedDestinationDependencies } from "./pinned-destination-transport.js";

vi.mock("node:dns/promises", () => ({ lookup: vi.fn() }));
vi.mock("node:https", () => ({ request: vi.fn() }));
const target = () => ({ url: new URL("https://jobs.example.org/apply/one"), hostname: "jobs.example.org",
  address: "93.184.216.34", redirect: "manual" as const });
let connection: EventEmitter & { end: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn> };
beforeEach(() => {
  vi.clearAllMocks();
  connection = Object.assign(new EventEmitter(), { end: vi.fn(), destroy: vi.fn() });
  vi.mocked(request).mockReturnValue(connection as never);
});
afterEach(() => vi.useRealTimers());

it("resolves all candidates once and pins HTTPS without another DNS lookup or credential headers", async () => {
  vi.mocked(lookup).mockResolvedValue([{ address: "93.184.216.34", family: 4 }, { address: "93.184.216.35", family: 4 }] as never);
  const dependencies = createPinnedDestinationDependencies();
  expect(await dependencies.resolve("jobs.example.org")).toEqual(["93.184.216.34", "93.184.216.35"]);
  expect(lookup).toHaveBeenCalledWith("jobs.example.org", { all: true, verbatim: true });
  const pending = dependencies.head(target());
  const [options, response] = vi.mocked(request).mock.calls[0] as unknown as [Record<string, any>, (value: any) => void];
  expect(options).toMatchObject({ method: "HEAD", port: 443, path: "/apply/one", agent: false,
    servername: "jobs.example.org", rejectUnauthorized: true, family: 4, autoSelectFamily: false,
    headers: { Host: "jobs.example.org" }, maxHeaderSize: 8_192 });
  const callback = vi.fn();
  options.lookup("jobs.example.org", {}, callback);
  expect(callback).toHaveBeenCalledWith(null, "93.184.216.34", 4);
  expect(lookup).toHaveBeenCalledTimes(1);
  response({ statusCode: 302, headers: { location: "/apply/two" }, destroy: vi.fn() });
  expect(await pending).toEqual({ status: 302, location: "/apply/two" });
  expect(request).toHaveBeenCalledTimes(1);
  expect(connection.destroy).toHaveBeenCalled();
});

it.each(["https://bad.example.org\nsecret", "x".repeat(2_049), "/apply\\secret"])("drops malformed redirect header", async (location) => {
  const pending = createPinnedDestinationDependencies().head(target());
  const response = vi.mocked(request).mock.calls[0][1] as unknown as (value: any) => void;
  response({ statusCode: 302, headers: { location }, destroy: vi.fn() });
  expect(await pending).toEqual({ status: 302 });
});

it.each(["address", "hostname", "protocol", "credentials", "port"])("rejects invalid %s before connecting", async (field) => {
  const input = target();
  if (field === "address") input.address = "not-an-ip";
  if (field === "hostname") input.hostname = "other.example.org";
  if (field === "protocol") input.url.protocol = "http:";
  if (field === "credentials") input.url.username = "secret";
  if (field === "port") input.url.port = "444";
  await expect(createPinnedDestinationDependencies().head(input)).rejects.toThrow("Destination transport failed");
  expect(request).not.toHaveBeenCalled();
});

it("bounds stalled DNS and HTTPS requests at five seconds", async () => {
  vi.useFakeTimers();
  vi.mocked(lookup).mockImplementation(() => new Promise(() => {}) as never);
  const dependencies = createPinnedDestinationDependencies();
  const dns = expect(dependencies.resolve("jobs.example.org")).rejects.toThrow("Destination transport failed");
  const head = expect(dependencies.head(target())).rejects.toThrow("Destination transport failed");
  await vi.advanceTimersByTimeAsync(5_000);
  await Promise.all([dns, head]);
  expect(connection.destroy).toHaveBeenCalledTimes(1);
});

it("cancels HTTPS and rejects already aborted calls without network access", async () => {
  const controller = new AbortController();
  const dependencies = createPinnedDestinationDependencies({ signal: controller.signal });
  const pending = expect(dependencies.head(target())).rejects.toThrow("Destination transport failed");
  controller.abort("secret");
  await pending;
  expect(connection.destroy).toHaveBeenCalledTimes(1);
  vi.clearAllMocks();
  await expect(dependencies.head(target())).rejects.toThrow("Destination transport failed");
  await expect(dependencies.resolve("jobs.example.org")).rejects.toThrow("Destination transport failed");
  expect(request).not.toHaveBeenCalled();
  expect(lookup).not.toHaveBeenCalled();
});

it("sanitizes socket errors without retrying", async () => {
  const pending = expect(createPinnedDestinationDependencies().head(target())).rejects.toThrow(/^Destination transport failed$/);
  connection.emit("error", new Error("token=secret"));
  await pending;
  expect(request).toHaveBeenCalledTimes(1);
});
