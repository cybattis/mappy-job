import { afterEach, describe, expect, it, vi } from "vitest";
import { createDatabase } from "../database.js";
import * as synchronization from "../../modules/source-ingestion/synchronize-france-travail.js";
import { runSynchronizeFranceTravailCommand } from "./synchronize-france-travail.js";

afterEach(() => vi.restoreAllMocks());
describe("manual France Travail synchronization command", () => {
  it.each([[], ["--scheduled"], ["--manual", "extra"], ["--manual", "--run-id", "https://private.example/?token=secret"],
    ["--manual", "--run-id", ""], ["--manual", "--run-id", "one", "extra"]])("requires explicit manual mode and safe run identity %j", async (...args) => {
    const database = createDatabase("postgres://localhost/unused");
    try {
      const run = vi.spyOn(synchronization, "synchronizeFranceTravail");
      await expect(runSynchronizeFranceTravailCommand(args, { database })).rejects.toThrow("FRANCE_TRAVAIL_MANUAL_FLAG_REQUIRED");
      expect(run).not.toHaveBeenCalled();
    } finally { await database.destroy(); }
  });
  it("prints only the committed sanitized report and retains its replay key", async () => {
    const database = createDatabase("postgres://localhost/unused");
    try {
      vi.spyOn(synchronization, "synchronizeFranceTravail").mockResolvedValue({ runId: "00000000-0000-0000-0000-000000000001",
        status: "completed", complete: true, replayed: false, checkpoint: "2026-10-04T00:00:00.000Z", revision: 1,
        counts: { fetched: 1, accepted: 1, quarantined: 0, updated: 1, withdrawn: 0 } });
      const result = await runSynchronizeFranceTravailCommand(["--manual", "--run-id", "manual-one"], { database });
      expect(result).toContain('"runKey":"manual-one"');
      expect(result).toContain('"complete":true');
      expect(result).toContain('"fetched":1');
      expect(result).not.toContain("credentials");
    } finally { await database.destroy(); }
  });
  it("sanitizes driver and provider errors without retaining causes", async () => {
    const database = createDatabase("postgres://localhost/unused");
    try {
      vi.spyOn(synchronization, "synchronizeFranceTravail").mockRejectedValue(new Error("password=private-token upstream raw-body"));
      const result = await runSynchronizeFranceTravailCommand(["--manual"], { database }).catch((error: unknown) => error);
      expect(String(result)).toBe("Error: FRANCE_TRAVAIL_SYNCHRONIZATION_FAILED");
      expect(result).not.toHaveProperty("cause");
    } finally { await database.destroy(); }
  });
});
