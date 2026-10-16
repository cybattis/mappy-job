import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";

describe("local sample map configuration", () => {
  it("defaults to four link checks and accepts an explicit limit", () => {
    expect(loadConfig({}).FRANCE_TRAVAIL_LINK_CHECK_CONCURRENCY).toBe(4);
    expect(loadConfig({FRANCE_TRAVAIL_LINK_CHECK_CONCURRENCY:"8"}).FRANCE_TRAVAIL_LINK_CHECK_CONCURRENCY).toBe(8);
  });
  it.each(["0","17","-1","2.5","","Infinity","secret"])("rejects invalid link concurrency %s", value => {
    expect(()=>loadConfig({FRANCE_TRAVAIL_LINK_CHECK_CONCURRENCY:value})).toThrow("Invalid application configuration");
  });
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
