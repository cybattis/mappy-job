import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  construct: vi.fn(), connect: vi.fn(), query: vi.fn(), end: vi.fn(),
}));
vi.mock("pg", () => ({ default: { Client: class {
  constructor(options: unknown) { mocks.construct(options); }
  connect = mocks.connect;
  query = mocks.query;
  end = mocks.end;
} } }));

import { probeDatabase } from "./probe-database.js";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.connect.mockResolvedValue(undefined);
  mocks.query.mockResolvedValue({ rows: [{ value: 1 }] });
  mocks.end.mockResolvedValue(undefined);
});

it("uses bounded backend connection settings and closes a successful probe", async () => {
  expect(await probeDatabase("postgres://owner:secret@localhost/db")).toBe(true);
  expect(mocks.construct).toHaveBeenCalledWith({
    connectionString: "postgres://owner:secret@localhost/db",
    connectionTimeoutMillis: 1000, statement_timeout: 1000, query_timeout: 1000,
  });
  expect(mocks.query).toHaveBeenCalledWith("select 1");
  expect(mocks.end).toHaveBeenCalledOnce();
});

it("returns only failure status and closes after connection failure", async () => {
  mocks.connect.mockRejectedValue(new Error("password=secret connect failed"));
  expect(await probeDatabase("postgres://owner:secret@localhost/db")).toBe(false);
  expect(mocks.query).not.toHaveBeenCalled();
  expect(mocks.end).toHaveBeenCalledOnce();
});

it("closes failed queries without propagating raw diagnostics", async () => {
  mocks.query.mockRejectedValue(new Error("password=secret query failed"));
  mocks.end.mockRejectedValue(new Error("password=secret close failed"));
  expect(await probeDatabase("postgres://owner:secret@localhost/db")).toBe(false);
  expect(mocks.end).toHaveBeenCalledOnce();
});
