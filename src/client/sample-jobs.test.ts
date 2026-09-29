import { describe, expect, it } from "vitest";
import { sampleJobs } from "./sample-jobs.js";

describe("bundled synthetic jobs", () => {
  it("provides distinct city-center positions and no live listing metadata", () => {
    expect(sampleJobs.length).toBeGreaterThanOrEqual(3);
    expect(new Set(sampleJobs.map((job) => job.id)).size).toBe(sampleJobs.length);
    expect(new Set(sampleJobs.map((job) => `${job.longitude},${job.latitude}`)).size)
      .toBe(sampleJobs.length);
    for (const job of sampleJobs) {
      expect(job.longitude).toBeGreaterThan(-6);
      expect(job.longitude).toBeLessThan(12);
      expect(job.latitude).toBeGreaterThan(41);
      expect(job.latitude).toBeLessThan(52);
      expect(Object.keys(job)).not.toContain("applicationUrl");
      expect(Object.keys(job)).not.toContain("expiresAt");
    }
  });
});
