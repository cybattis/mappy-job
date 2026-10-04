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
  it("ignores missing, blank and mismatched optional acceptance", () => {
    for (const accepted of [undefined, " ", "fixture-terms-v0", "fixture-terms-v1"]) {
      expect(evaluateSourcePermission(entry(), accepted)).toBe("permitted");
      expect(() => assertSourcePermission(entry(), accepted)).not.toThrow();
    }
    expect(evaluateSourcePermission(entry())).toBe("permitted");
  });

  it("treats placeholder terms as informational on approved registry entries", () => {
    for (const fixture of deterministicSourcesFixture) {
      for (const terms_version of [fixture.terms_version, "pending", "unknown", "unversioned"]) {
        expect(evaluateSourcePermission({ ...fixture, terms_version })).toBe("permitted");
      }
    }
  });

  it("blocks paused and revoked Sources regardless of accepted version", () => {
    for (const permission_status of ["paused", "revoked"]) {
      expect(evaluateSourcePermission({ ...entry(), permission_status }, "fixture-terms-v1"))
        .toBe("not-approved");
    }
  });

  it("keeps each approved Source data domain and ingestion operation mandatory", () => {
    for (const fixture of deterministicSourcesFixture) {
      expect(evaluateSourcePermission(fixture)).toBe("permitted");
      expect(evaluateSourcePermission({ ...fixture, permitted_domains: "other.example.org" }))
        .toBe("invalid-registry");
      expect(evaluateSourcePermission({ ...fixture, allowed_operations: "local display, application linking" }))
        .toBe("invalid-registry");
      for (const permission_status of ["paused", "revoked"]) {
        expect(evaluateSourcePermission({ ...fixture, permission_status }))
          .toBe("not-approved");
      }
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
