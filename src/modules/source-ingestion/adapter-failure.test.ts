import { describe, expect, it } from "vitest";
import { AdapterFailure } from "./adapter.js";
import { readAdapterFailure } from "./adapter-contract.js";

describe("safe adapter failure boundary", () => {
  it("copies only finite reasons and HTTP status, excluding error text and causes", () => {
    const error = Object.assign(new AdapterFailure("authentication", 401), {
      message: "PRIVATE_PROVIDER_BODY", cause: new Error("PRIVATE_CREDENTIALS"), providerPayload: "PRIVATE_TOKEN",
    });
    expect(readAdapterFailure(error)).toEqual({ reason: "authentication", httpStatus: 401 });
    expect(JSON.stringify(readAdapterFailure(error))).not.toContain("PRIVATE");
  });

  it.each([
    { reason: "PRIVATE_PROVIDER_BODY" }, { httpStatus: "PRIVATE_TOKEN" }, { httpStatus: 999 }, { httpStatus: 401.5 },
  ])("rejects corrupted failure metadata %j", (fields) => {
    expect(readAdapterFailure(Object.assign(new AdapterFailure("http", 503), fields))).toBeUndefined();
  });

  it("never trusts metadata on an unknown exception", () => {
    expect(readAdapterFailure(Object.assign(new Error("PRIVATE_DRIVER_ERROR"), { reason: "authentication", httpStatus: 401 }))).toBeUndefined();
  });

  it("retains a closed coverage check and bounded numbers without copying provider fields", () => {
    const error = Object.assign(new AdapterFailure("coverage-incomplete", undefined,
      { check: "page-length", expected: 150, observed: 149 }), { message: "PRIVATE_PROVIDER_BODY", providerPayload: "PRIVATE_TOKEN" });
    expect(readAdapterFailure(error)).toMatchObject({ reason: "coverage-incomplete",
      coverage: { check: "page-length", expected: 150, observed: 149 } });
    expect(JSON.stringify(readAdapterFailure(error))).not.toContain("PRIVATE");
  });

  it.each([
    { check: "PRIVATE_PROVIDER_BODY" }, { check: "page-length", expected: -1 },
    { check: "page-length", observed: Infinity }, { check: "page-length", observed: 100_000_001 },
    { check: "page-length", observed: 149.5 }, { check: "page-length", payload: "PRIVATE_TOKEN" },
  ])("rejects unsafe coverage metadata %j", (coverage) => {
    const error = Object.assign(new AdapterFailure("coverage-incomplete"), { coverage });
    expect(readAdapterFailure(error)).toBeUndefined();
  });

  it("rejects coverage details attached to a different failure reason", () => {
    expect(readAdapterFailure(new AdapterFailure("http", 503, { check: "page-length" }))).toBeUndefined();
  });
});
