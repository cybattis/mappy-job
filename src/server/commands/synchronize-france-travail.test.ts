import { afterEach, describe, expect, it, vi } from "vitest";
import { createDatabase } from "../database.js";
import * as operationsModule from "../../modules/local-operations/france-travail-operations.js";
import { runSynchronizeFranceTravailCommand } from "./synchronize-france-travail.js";

afterEach(() => vi.restoreAllMocks());
describe("manual France Travail synchronization command", () => {
  it.each([[], ["--scheduled"], ["--manual", "extra"], ["--manual", "--run-id", "https://private.example/?token=secret"],
    ["--manual", "--run-id", ""], ["--manual", "--run-id", "one", "extra"]])("requires explicit manual mode and safe run identity %j", async (...args) => {
    const database = createDatabase("postgres://localhost/unused");
    try {
      const run = vi.spyOn(operationsModule, "createFranceTravailOperations");
      await expect(runSynchronizeFranceTravailCommand(args, { database })).rejects.toThrow("FRANCE_TRAVAIL_MANUAL_FLAG_REQUIRED");
      expect(run).not.toHaveBeenCalled();
    } finally { await database.destroy(); }
  });
  it("prints a committed partial report without treating limited coverage as a command failure", async () => {
    const database = createDatabase("postgres://localhost/unused");
    try {
      const operations = operationsModule.createFranceTravailOperations({ database });
      vi.spyOn(operations, "runNow").mockResolvedValue({ runId: "manual-one", mode: "manual", scope: "incremental",
        startedAt: "2026-10-05T00:00:00.000Z", completedAt: "2026-10-05T00:00:01.000Z", baseCheckpoint: null,
        checkpoint: "2026-10-05T00:00:00.000Z", attempts: 1, retries: 0, rateLimits: 0, retryAfterSeconds: null,
        coverage: null, partitions: { expected: 1, completed: 0 }, complete: false, committed: true, status: "incomplete",
        counts: { fetched: 1, accepted: 1, quarantined: 0, updated: 1, withdrawn: 0 }, ingestionRunId: null });
      vi.spyOn(operationsModule, "createFranceTravailOperations").mockReturnValue(operations);
      const result = await runSynchronizeFranceTravailCommand(["--manual", "--run-id", "manual-one"], { database });
      expect(result).toContain('"runKey":"manual-one"');
      expect(result).toContain('"complete":false');
      expect(operations.runNow).toHaveBeenCalledWith({runId:"manual-one",mode:"manual",scope:"incremental"});
      expect(result).toContain('"fetched":1');
      expect(result).not.toContain("credentials");
    } finally { await database.destroy(); }
  });
  it("sanitizes driver and provider errors without retaining causes", async () => {
    const database = createDatabase("postgres://localhost/unused");
    try {
      const operations = operationsModule.createFranceTravailOperations({ database });
      vi.spyOn(operations, "runNow").mockRejectedValue(new Error("password=private-token upstream raw-body"));
      vi.spyOn(operationsModule, "createFranceTravailOperations").mockReturnValue(operations);
      const result = await runSynchronizeFranceTravailCommand(["--manual"], { database }).catch((error: unknown) => error);
      expect(String(result)).toBe("Error: FRANCE_TRAVAIL_SYNCHRONIZATION_FAILED");
      expect(result).not.toHaveProperty("cause");
    } finally { await database.destroy(); }
  });
});
