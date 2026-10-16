import { EventEmitter } from "node:events";
import { lookup } from "node:dns/promises";
import { Agent, request } from "node:https";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPinnedDestinationDependencies } from "./pinned-destination-transport.js";

vi.mock("node:dns/promises", () => ({ lookup: vi.fn() }));
vi.mock("node:https", async (original) => ({ ...await original<typeof import("node:https")>(), request: vi.fn() }));
const target = () => ({ url: new URL("https://jobs.example.org/apply/one"), hostname: "jobs.example.org",
  address: "93.184.216.34", redirect: "manual" as const });
const reply = (statusCode: number, headers: Record<string,string> = {}) => {
  const response = Object.assign(new EventEmitter(), {statusCode,headers,resume:vi.fn(()=>response.emit("end"))});
  return response;
};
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
  expect(options).toMatchObject({ method: "HEAD", port: 443, path: "/apply/one", pinnedAddress:"93.184.216.34",
    servername: "jobs.example.org", rejectUnauthorized: true, family: 4, autoSelectFamily: false,
    headers: { Host: "jobs.example.org" }, maxHeaderSize: 8_192 });
  const callback = vi.fn();
  options.lookup("jobs.example.org", {}, callback);
  expect(callback).toHaveBeenCalledWith(null, "93.184.216.34", 4);
  expect(lookup).toHaveBeenCalledTimes(1);
  response(reply(302,{location:"/apply/two"}));
  expect(await pending).toEqual({ status: 302, location: "/apply/two" });
  expect(request).toHaveBeenCalledTimes(1);
  expect(connection.destroy).not.toHaveBeenCalled();
  expect(options.agent).toBeInstanceOf(Agent);
  dependencies.close();
  await expect(dependencies.head(target())).rejects.toThrow();
});

it.each(["https://bad.example.org\nsecret", "x".repeat(2_049), "/apply\\secret"])("drops malformed redirect header", async (location) => {
  const pending = createPinnedDestinationDependencies().head(target());
  const response = vi.mocked(request).mock.calls[0][1] as unknown as (value: any) => void;
  response(reply(302,{location}));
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

it("shares a bounded keep-alive pool only across the same HTTPS host and pinned address", async()=>{
  const dependencies = createPinnedDestinationDependencies({concurrency:8});
  const first = dependencies.head(target());
  const [options,respond] = vi.mocked(request).mock.calls[0] as unknown as [Record<string,any>,(response:any)=>void];
  respond(reply(200)); await first;
  const agent = options.agent as Agent;
  expect(agent.options.keepAlive).toBe(true);
  expect(agent.maxSockets).toBe(8); expect(agent.maxTotalSockets).toBe(8); expect(agent.maxFreeSockets).toBe(8);
  const second = dependencies.head(target());
  const [next,respondNext] = vi.mocked(request).mock.calls[1] as unknown as [Record<string,any>,(response:any)=>void];
  expect(next.agent).toBe(agent);
  expect(agent.getName(options)).toBe(agent.getName(next));
  const otherAddress: Record<string,any> = {...options,pinnedAddress:"93.184.216.35"};
  expect(agent.getName(otherAddress)).not.toBe(agent.getName(options));
  expect(agent.getName({...options,hostname:"other.example.org",host:"other.example.org",servername:"other.example.org"})).not.toBe(agent.getName(options));
  respondNext(reply(200)); await second;
  const destroy = vi.spyOn(agent,"destroy"); dependencies.close(); expect(destroy).toHaveBeenCalled();
});

it("honors a short per-host 429 delay before another HEAD",async()=>{
  const dependencies = createPinnedDestinationDependencies();
  const first = dependencies.head(target());
  const respond = vi.mocked(request).mock.calls[0][1] as unknown as (response:any)=>void;
  respond(reply(429,{"retry-after":"1"})); expect(await first).toEqual({status:429});
  const second = dependencies.head(target());
  expect(request).toHaveBeenCalledTimes(1);
  await vi.waitFor(()=>expect(request).toHaveBeenCalledTimes(2),{timeout:2_000});
  const respondNext = vi.mocked(request).mock.calls[1][1] as unknown as (response:any)=>void;
  respondNext(reply(200)); expect(await second).toEqual({status:200}); dependencies.close();
});

it.each(["60","9".repeat(129)])("defers long or unsupported 429 hints without more requests",async retryAfter=>{
  const dependencies = createPinnedDestinationDependencies();
  const first = dependencies.head(target());
  const respond = vi.mocked(request).mock.calls[0][1] as unknown as (response:any)=>void;
  respond(reply(429,{"retry-after":retryAfter})); await first;
  expect(await dependencies.head(target())).toEqual({status:429}); expect(request).toHaveBeenCalledTimes(1);
  dependencies.close(); await expect(dependencies.head(target())).rejects.toThrow("Destination transport failed");
});

it("destroys failed responses rather than reusing their sockets",async()=>{
  const dependencies = createPinnedDestinationDependencies();
  const pending = expect(dependencies.head(target())).rejects.toThrow(/^Destination transport failed$/);
  const response = reply(200); response.resume.mockImplementation(()=>response.emit("error",new Error("secret")));
  const respond = vi.mocked(request).mock.calls[0][1] as unknown as (response:any)=>void;
  respond(response); await pending; expect(connection.destroy).toHaveBeenCalledExactlyOnceWith(); dependencies.close();
});

it("sanitizes cancellation while waiting for a destination cooldown",async()=>{
  const controller=new AbortController();
  const dependencies=createPinnedDestinationDependencies({signal:controller.signal});
  const first=dependencies.head(target());
  const respond=vi.mocked(request).mock.calls[0][1] as unknown as (response:any)=>void;
  respond(reply(429,{"retry-after":"1"}));await first;
  const waiting=expect(dependencies.head(target())).rejects.toThrow(/^Destination transport failed$/);
  controller.abort("secret");await waiting;expect(request).toHaveBeenCalledTimes(1);dependencies.close();
});
