import { expect, it } from "vitest";
import { PreparedSpool, assertPreparedBudget, PREPARED_BYTE_LIMIT, PREPARED_RECORD_LIMIT } from "./prepared-spool.js";

it("bounds prepared storage without overflowing arithmetic", () => {
  expect(() => assertPreparedBudget(PREPARED_RECORD_LIMIT, PREPARED_BYTE_LIMIT)).not.toThrow();
  expect(() => assertPreparedBudget(PREPARED_RECORD_LIMIT + 1, 0)).toThrow("observation limit");
  expect(() => assertPreparedBudget(1, PREPARED_BYTE_LIMIT + 1)).toThrow("prepared byte limit");
  expect(() => assertPreparedBudget(1, Number.NaN)).toThrow("prepared byte limit");
});

it("replays prepared rows with bounded streaming reads and removes its private file", async () => {
  const spool = await PreparedSpool.create();
  try {
    for (let i = 0; i < 100; i++) await spool.append({ kind: "deleted", sourceListingId: `row-${i}` });
    let count = 0;
    for await (const row of spool.rows()) expect(row.sourceListingId).toBe(`row-${count++}`);
    expect(count).toBe(100);
  } finally { await spool.dispose(); }
  await expect(async () => { for await (const _row of spool.rows()) { /* removed */ } }).rejects.toThrow();
});
