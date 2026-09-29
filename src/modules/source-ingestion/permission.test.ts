import { describe, expect, it } from "vitest";
import { deterministicSourcesFixture } from "../../test/fixtures/sources.js";
import { assertSourcePermission, evaluateSourcePermission, isValidSourceRegistryEntry,
  type SourceRegistryEntry } from "./permission.js";

const entry = (): SourceRegistryEntry => {
  const fixture = deterministicSourcesFixture[0];
  if (!fixture) throw new Error("Missing Source fixture");
  return { ...fixture, terms_version: "fixture-terms-v1" };
};

describe("Source permission", () => {
  it("requires owner acceptance of exactly the configured version", () => {
    expect(evaluateSourcePermission(entry(), undefined)).toBe("missing-acceptance");
    expect(evaluateSourcePermission(entry(), " ")).toBe("missing-acceptance");
    expect(evaluateSourcePermission(entry(), "fixture-terms-v0")).toBe("terms-mismatch");
    expect(evaluateSourcePermission(entry(), "fixture-terms-v1")).toBe("permitted");
    expect(() => assertSourcePermission(entry(), "fixture-terms-v1")).not.toThrow();
  });

  it("cannot accept seeded placeholder terms, even when environment matches", () => {
    for (const fixture of deterministicSourcesFixture) {
      expect(isValidSourceRegistryEntry(fixture)).toBe(true);
      expect(evaluateSourcePermission(fixture, fixture.terms_version)).toBe("unresolved-terms");
      expect(() => assertSourcePermission(fixture, fixture.terms_version)).toThrow("unresolved-terms");
    }
  });

  it("blocks paused and revoked Sources regardless of accepted version", () => {
    for (const permission_status of ["paused", "revoked"]) {
      expect(evaluateSourcePermission({ ...entry(), permission_status }, "fixture-terms-v1"))
        .toBe("not-approved");
    }
  });

  it("requires minimum registry fields and the allowed Source operation", () => {
    for (const field of ["display_name", "permission_status", "terms_version", "cadence",
      "retention_policy", "attribution", "allowed_operations", "permitted_domains"] as const) {
      expect(evaluateSourcePermission({ ...entry(), [field]: " " }, "fixture-terms-v1"))
        .toBe("invalid-registry");
    }
    expect(evaluateSourcePermission({ ...entry(), allowed_operations: "local display" }, "fixture-terms-v1"))
      .toBe("invalid-registry");
  });

  it("rejects unsafe, missing, or unrelated domain declarations", () => {
    for (const permitted_domains of ["evil.example", "https://api.francetravail.io",
      "api.francetravail.io:443", "api.francetravail.io, *.example.org",
      "api.francetravail.io, user:secret@example.org", "api.francetravail.io, "]) {
      expect(evaluateSourcePermission({ ...entry(), permitted_domains }, "fixture-terms-v1"))
        .toBe("invalid-registry");
    }
  });

  it("does not approve unknown Sources or prototype property names", () => {
    for (const source_key of ["unknown", "toString", "__proto__"]) {
      expect(evaluateSourcePermission({ ...entry(), source_key }, "fixture-terms-v1"))
        .toBe("invalid-registry");
    }
  });

  it("keeps rejected values out of permission errors", () => {
    expect(() => assertSourcePermission({ ...entry(), attribution: "" }, "secret-value"))
      .toThrow(/^Source ingestion denied: invalid-registry$/);
  });
});
