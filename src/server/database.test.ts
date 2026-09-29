import { expect, it, vi } from "vitest";

const { createPool, end } = vi.hoisted(() => ({ createPool: vi.fn(), end: vi.fn(async () => {}) }));
vi.mock("pg", () => ({
  default: {
    Pool: class {
      constructor(options: unknown) { createPool(options); }
      end = end;
      on() { return this; }
    },
  },
}));

import { createDatabase } from "./database.js";

it("bounds interactive database connections and queries", async () => {
  const db = createDatabase("postgres://localhost/test");
  expect(createPool).toHaveBeenLastCalledWith({
    connectionString: "postgres://localhost/test", max: 10,
    connectionTimeoutMillis: 3000, statement_timeout: 5000, query_timeout: 6000,
  });
  await db.destroy();
});

it("preserves the connection bound without short query deadlines for maintenance", async () => {
  const db = createDatabase("postgres://localhost/test", { purpose: "maintenance" });
  expect(createPool).toHaveBeenLastCalledWith({
    connectionString: "postgres://localhost/test", max: 10, connectionTimeoutMillis: 3000,
  });
  await db.destroy();
});
