import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";

describe("local sample map configuration", () => {
  it("starts with no database or Source credentials configured", () => {
    expect(loadConfig({})).toMatchObject({
      APP_HOST: "127.0.0.1",
      DATABASE_URL: "postgres://localhost:5432/mappy_job",
    });
  });

  it("still accepts an explicit database connection", () => {
    expect(loadConfig({ DATABASE_URL: "postgres://localhost/custom" }).DATABASE_URL)
      .toBe("postgres://localhost/custom");
  });
});
