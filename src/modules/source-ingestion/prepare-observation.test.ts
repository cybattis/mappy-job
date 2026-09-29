import http from "node:http";
import https from "node:https";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ListingValues, Observation } from "./adapter.js";
import { prepareObservation, type PreparationPolicy } from "./prepare-observation.js";

const policy: PreparationPolicy = {
  permittedApplicationHostnames: ["apply.example.org", "example.org"],
  permittedOriginalHostnames: ["source.example.org", "example.org"],
  applicationUrlRules: [
    { hostname: "apply.example.org", path: /^\/apply\/[0-9]{1,12}$/ },
    { hostname: "example.org", path: /^\/[az]$/, query: { job: /^[0-9]{1,12}$/ } },
  ],
  originalUrlRules: [
    { hostname: "source.example.org", path: /^\/listings\/[0-9]{1,12}$/ },
    { hostname: "example.org", path: /^\/listings\/[0-9]{1,12}$/ },
  ],
};
const values = (): ListingValues => ({
  title: "Developer",
  description: "Approved description",
  employerName: "Example",
  publishedAt: "2026-01-01T12:30:00+02:00",
  updatedAt: null,
  expiresAt: null,
  originalUrl: "https://source.example.org/listings/1",
  applicationUrls: ["https://apply.example.org/apply/1"],
  contractCode: "SOURCE-CONTRACT",
  occupationCodes: ["SOURCE-ROME", "M1805"],
  workLocationMode: "unspecified",
  location: {
    label: "Source place", communeCode: "75101", postalCode: "75001",
    latitude: 48.86, longitude: 2.34, precision: "commune",
  },
  upstreamPublisher: { name: "Publisher", listingId: "upstream-1" },
});
const listing = (): Observation => ({ kind: "listing", sourceListingId: "source-1", values: values() });
const prepared = (input: unknown = listing(), inputPolicy = policy) => {
  const result = prepareObservation(input, inputPolicy);
  if (result.kind !== "listing") throw new Error("Expected prepared listing");
  return result;
};

afterEach(() => vi.restoreAllMocks());

describe("Observation preparation", () => {
  it("whitelists approved fields, strips unknown secrets, and clones every input container", () => {
    const input = {
      ...listing(), runId: "secret-run", checkpoint: "secret-checkpoint", rawPayload: "raw-secret",
      values: {
        ...values(), occupationCodes: [...values().occupationCodes],
        apiKey: "api-secret", raw: { contact: "private-secret" },
        location: { ...values().location, secret: "location-secret" },
        upstreamPublisher: { name: "Publisher", listingId: "upstream-1", password: "publisher-secret" },
      },
    };
    const result = prepared(input);
    expect(result.originals).toEqual(values());
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(result.originals).not.toBe(input.values);
    expect(result.originals.location).not.toBe(input.values.location);
    expect(result.originals.upstreamPublisher).not.toBe(input.values.upstreamPublisher);
    expect(result.originals.applicationUrls).not.toBe(input.values.applicationUrls);
    expect(result.originals.occupationCodes).not.toBe(input.values.occupationCodes);
    input.values.location.latitude = 1;
    input.values.occupationCodes.push("NEW");
    expect(result.originals.location.latitude).toBe(48.86);
    expect(result.originals.occupationCodes).toEqual(["SOURCE-ROME", "M1805"]);
    result.originals.location.longitude = 4;
    result.originals.title = "Output mutation";
    expect(input.values.location.longitude).toBe(2.34);
    expect(input.values.title).toBe("Developer");
  });

  it("hashes canonical stored content deterministically without run, checkpoint, or processing time", () => {
    vi.spyOn(Date, "now").mockReturnValue(1);
    const first = prepared({ ...listing(), runId: "one", checkpoint: "one", observedAt: "2026-01-01" });
    vi.spyOn(Date, "now").mockReturnValue(9_999);
    const second = prepared({ ...listing(), checkpoint: "two", observedAt: "2026-02-01", runId: "two" });
    expect(second).toEqual(first);
    expect(first.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(prepared({ ...listing(), values: { ...values(), title: "Changed" } }).contentHash)
      .not.toBe(first.contentHash);
    expect(prepared({ ...listing(), values: { ...values(), publishedAt: "not-a-date" } }).contentHash)
      .not.toBe(first.contentHash);
    expect(prepared({ ...listing(), values: { ...values(), applicationUrls: [] } }).contentHash)
      .not.toBe(first.contentHash);
  });

  it("retains approved originals and explicit unimplemented contract/ROME mapping metadata", () => {
    const result = prepared();
    expect(result.originals.contractCode).toBe("SOURCE-CONTRACT");
    expect(result.originals.occupationCodes).toEqual(["SOURCE-ROME", "M1805"]);
    expect(result.normalization.contractCode).toEqual({ version: "prepare-v2", status: "known", mapping: "not-implemented" });
    expect(result.normalization.occupationCodes).toEqual({ version: "prepare-v2", status: "known", mapping: "not-implemented" });
    expect(result.normalization.workLocationMode.status).toBe("explicitly_unspecified");
    expect(result.originals).not.toHaveProperty("employerId");
    expect(result.originals.location.precision).toBe("commune");
    expect(result.normalization["location.precision"].status).toBe("known");
  });

  it("accepts absent nullable fields, retaining missing and explicitly unspecified states", () => {
    const result = prepared({ kind: "listing", sourceListingId: "minimal", values: {
      title: "Minimal", workLocationMode: "unspecified", location: { precision: "unknown" },
      applicationUrls: ["https://apply.example.org/apply/2"], contractCode: "",
    } });
    expect(result.originals.description).toBeNull();
    expect(result.originals.upstreamPublisher).toBeNull();
    expect(result.originals.location.latitude).toBeNull();
    expect(result.originals.location.longitude).toBeNull();
    expect(result.originals.location.label).toBeNull();
    expect(result.originals.occupationCodes).toEqual([]);
    expect(result.normalization.description.status).toBe("missing_from_source");
    expect(result.normalization.contractCode.status).toBe("explicitly_unspecified");
    expect(result.normalization["location.precision"].status).toBe("explicitly_unspecified");
    expect(result.normalization.publishedAt).toEqual({ version: "prepare-v2", status: "missing_from_source", value: null, timezone: null });
    expect(result.safety.status).toBe("pending-active-checks");
  });

  it.each([
    ["2026-01-01T12:30:00+02:00", "2026-01-01T10:30:00.000Z", "+02:00"],
    ["2026-01-01T00:00:00-03:30", "2026-01-01T03:30:00.000Z", "-03:30"],
    ["2024-02-29T23:59:59.123Z", "2024-02-29T23:59:59.123Z", "Z"],
    ["2026-01-01T00:00:00.123456Z", "2026-01-01T00:00:00.123Z", "Z"],
  ])("normalizes explicit timezone date %s to UTC without replacing original", (original, utc, timezone) => {
    const result = prepared({ ...listing(), values: { ...values(), publishedAt: original } });
    expect(result.originals.publishedAt).toBe(original);
    expect(result.normalization.publishedAt).toEqual({ version: "prepare-v2", status: "known", value: utc, timezone });
  });

  it.each([
    "not-a-date", "", "2026-01-01", "2026-01-01T00:00:00", "2026-02-30T00:00:00Z",
    "2025-02-29T00:00:00Z", "2026-04-31T00:00:00Z", "2026-00-01T00:00:00Z",
    "2026-13-01T00:00:00Z", "2026-01-00T00:00:00Z", "2026-01-01T24:00:00Z",
    "2026-01-01T00:60:00Z", "2026-01-01T00:00:60Z", "2026-01-01T00:00:00+24:00",
    "2026-01-01T00:00:00+02:60", "01/02/2026", "2026-01-01T00:00:00Z junk",
  ])("keeps invalid or timezone-free date %s parse_failed, never observation time", (original) => {
    const result = prepared({ ...listing(), observedAt: "2026-03-01T00:00:00Z", values: {
      ...values(), publishedAt: original, updatedAt: original, expiresAt: original,
    } });
    for (const field of ["publishedAt", "updatedAt", "expiresAt"]) {
      expect(result.normalization[field]).toEqual({ version: "prepare-v2", status: "parse_failed", value: null, timezone: null, code: "invalid-date" });
    }
    expect(result.originals.publishedAt).toBe(original);
  });

  it("keeps missing dates null, never inventing publication or expiry time", () => {
    const result = prepared({ ...listing(), values: { ...values(), publishedAt: null } });
    for (const field of ["publishedAt", "updatedAt", "expiresAt"]) {
      expect(result.normalization[field].status).toBe("missing_from_source");
      expect(result.normalization[field].value).toBeNull();
    }
  });

  it("keeps safe original URL text apart from canonical destinations and deterministically deduplicates rows", () => {
    const urls = ["https://example.org/z", "HTTPS://APPLY.EXAMPLE.ORG:443/apply/1",
      "https://apply.example.org/apply/1", "https://example.org/z", "https://example.org/a?job=2"];
    const inputValues = {
      ...values(), originalUrl: "HTTPS://SOURCE.EXAMPLE.ORG:443/listings/1", applicationUrls: urls,
    };
    const result = prepared({ ...listing(), values: inputValues });
    expect(result.originals.originalUrl).toBe(inputValues.originalUrl);
    expect(result.destinations.originalUrl).toBe("https://source.example.org/listings/1");
    expect(result.originals.applicationUrls).toEqual([...new Set(urls)].sort());
    expect(result.destinations.applications).toEqual([
      { url: "https://apply.example.org/apply/1", hostname: "apply.example.org", status: "pending-active-checks" },
      { url: "https://example.org/a?job=2", hostname: "example.org", status: "pending-active-checks" },
      { url: "https://example.org/z", hostname: "example.org", status: "pending-active-checks" },
    ]);
    expect(prepared({ ...listing(), values: { ...inputValues, applicationUrls: [...urls].reverse() } }))
      .toEqual(result);
    expect(result.safety).toEqual({ status: "pending-active-checks" });
    expect(JSON.stringify(result)).not.toContain("Available");
  });

  it.each([
    "http://apply.example.org/apply", "ftp://apply.example.org/apply", "/apply/1", "not-a-url", "",
    "https://127.0.0.1/apply", "https://2130706433/apply", "https://0x7f000001/apply",
    "https://[::1]/apply", "https://user:password@apply.example.org/apply",
    "https://user@apply.example.org/apply", "https://@apply.example.org/apply",
    "https://apply.example.org:444/apply", "https://apply.example.org.evil.org/apply",
    "https://evil.org/apply.example.org", "https://evil.org/?next=https://apply.example.org",
    "https://sub.apply.example.org/apply", "https://apply.example.org./apply",
    "https://apply.example.org\\@evil.org/apply", " https://apply.example.org/apply",
    "https://apply.example.org/\napply", "https://apply.example.org/" + "x".repeat(2_048),
    "https://apply.example.org/apply?token=sensitive-token", "https://apply.example.org/apply?access_token=sensitive-token",
    "https://apply.example.org/apply?API_KEY=sensitive-token", "https://apply.example.org/apply?client_secret=sensitive-token",
    "https://apply.example.org/apply?authorization=sensitive-token", "https://apply.example.org/apply?X-Amz-Credential=sensitive-token",
    "https://apply.example.org/apply?sig=sensitive-token", "https://apply.example.org/apply?session_id=sensitive-token",
    "https://apply.example.org/apply?%74oken=sensitive-token", "https://apply.example.org/apply?%2574oken=sensitive-token",
    "https://apply.example.org/apply?token=sensitive-token?unrelated=safe",
    "https://apply.example.org/apply?job=1;password=sensitive-token",
    "https://apply.example.org/apply#access_token=sensitive-token",
    "https://apply.example.org/apply#/route?token=sensitive-token",
    "https://apply.example.org/apply#token%3Dsensitive-token",
    "https://apply.example.org/apply#bearer=sensitive-token",
    "https://apply.example.org/apply/1?auth_key=sensitive-token",
    "https://apply.example.org/apply/1?ticket=ST-sensitive-ticket",
    "https://apply.example.org/apply/1?unknown=sensitive-token",
    "https://apply.example.org/token/sensitive-token",
    "https://apply.example.org/token/sensitive-token/../../apply/1",
    "https://apply.example.org/token/sensitive-token/%2e%2e/%2e%2e/apply/1",
    "https://apply.example.org/apply/1#eyJhbGciOiJIUzI1NiJ9.sensitive-token.signature",
    "https://apply.example.org/apply/1#details", "https://apply.example.org/apply/1#",
    "https://example.org/a?job=sensitive-token", "https://example.org/a?job=1&ticket=ST-sensitive-ticket",
    "https://example.org/a?job=1&job=2", "https://example.org/a?job=1%0A",
  ])("suppresses unsafe URL %s while removing unsafe values from all output", (url) => {
    const result = prepared({ ...listing(), values: { ...values(), applicationUrls: [url] } });
    expect(result.sourceListingId).toBe("source-1");
    expect(result.safety).toEqual({ status: "suppression-needed", code: "unsafe-destination" });
    expect(result.originals.applicationUrls).toEqual([]);
    expect(result.destinations.applications).toEqual([]);
    expect(result.normalization.applicationUrls).toEqual({ version: "prepare-v2", status: "parse_failed", code: "unsafe-destination" });
    if (url !== "") expect(JSON.stringify(result)).not.toContain(url);
    expect(JSON.stringify(result)).not.toContain("sensitive-token");
    expect(JSON.stringify(result)).not.toContain("sensitive-ticket");
    expect(JSON.stringify(result)).not.toContain("user:password");
  });

  it("fails closed when hostnames have no Source-approved structure rules", () => {
    const noRules: PreparationPolicy = {
      permittedApplicationHostnames: policy.permittedApplicationHostnames,
      permittedOriginalHostnames: policy.permittedOriginalHostnames,
    };
    const result = prepared(listing(), noRules);
    expect(result.safety).toEqual({ status: "suppression-needed", code: "unsafe-destination" });
    expect(result.originals.originalUrl).toBeNull();
    expect(result.originals.applicationUrls).toEqual([]);
    expect(result.destinations.applications).toEqual([]);
  });

  it("requires anchored complete path and query matches without mutating policy RegExp state", () => {
    const path = /^\/apply\/[0-9]{1,12}$/g;
    path.lastIndex = 9;
    const explicit = { ...policy, applicationUrlRules: [{ hostname: "apply.example.org", path }] };
    expect(prepared(listing(), explicit).safety.status).toBe("pending-active-checks");
    expect(prepared(listing(), explicit)).toEqual(prepared(listing(), explicit));
    expect(path.lastIndex).toBe(9);
    const unanchored = { ...policy, applicationUrlRules: [{ hostname: "apply.example.org", path: /\/apply\/[0-9]+/ }] };
    expect(prepared(listing(), unanchored).safety).toEqual({ status: "suppression-needed", code: "unsafe-destination" });
  });

  it("redacts embedded unsafe URLs across approved texts, records transformations, and retains ordinary contacts", () => {
    const hostile = "https://example.org/token/sensitive-one";
    const inputValues = {
      ...values(), title: `Developer ${hostile}`, employerName: `Employer ${hostile}`,
      description: "Start (https://apply.example.org/apply/1?access_token=sensitive-one). " +
        "https://secret-user:sensitive-one@apply.example.org/apply/1 " +
        "Mail person@example.org; phone +33 1 23 45 67 89. See https://source.example.org/listings/1. End.",
      publishedAt: hostile, updatedAt: hostile, expiresAt: hostile, contractCode: hostile,
      occupationCodes: [hostile, "M1805"],
      location: { ...values().location, label: hostile, communeCode: hostile, postalCode: hostile },
      upstreamPublisher: { name: `Publisher ${hostile}`, listingId: hostile },
    };
    const result = prepared({ ...listing(), values: inputValues });
    expect(result.originals.description).toBe("Start ([URL]). [URL] " +
      "Mail person@example.org; phone +33 1 23 45 67 89. See https://source.example.org/listings/1. End.");
    expect(result.originals.title).toBe("Developer [URL]");
    expect(result.originals.location.communeCode).toBe("[URL]");
    expect(result.originals.upstreamPublisher?.listingId).toBe("[URL]");
    expect(result.originals.occupationCodes).toEqual(["[URL]", "M1805"]);
    expect(result.safety).toEqual({ status: "pending-active-checks" });
    for (const field of ["title", "description", "employerName", "publishedAt", "updatedAt", "expiresAt", "contractCode",
      "occupationCodes", "location.label", "location.communeCode", "location.postalCode", "upstreamPublisher.name", "upstreamPublisher.listingId"]) {
      expect(result.normalization[field]).toMatchObject({ version: "prepare-v2", code: "unsafe-destination", transformation: "unsafe-url-redacted" });
    }
    expect(result.normalization.publishedAt.value).toBeNull();
    expect(result.normalization.publishedAt.status).toBe("parse_failed");
    expect(result.normalization.contractCode.mapping).toBe("not-implemented");
    const stored = JSON.stringify(result);
    expect(stored).not.toContain("sensitive-one");
    expect(stored).not.toContain("secret-user");
    expect(stored).not.toContain("access_token");
    expect(stored).not.toContain("/token/");
    expect(inputValues.description).toContain("sensitive-one");
    expect(inputValues.upstreamPublisher.listingId).toBe(hostile);
  });

  it.each([
    "https://apply.example.org/apply/1?auth_key=sensitive-one",
    "https://apply.example.org/apply/1?ticket=ST-sensitive-one",
    "https://apply.example.org/token/sensitive-one/../../apply/1",
    "https://apply.example.org/apply/1#eyJhbGciOiJIUzI1NiJ9.sensitive-one.signature",
    "http://apply.example.org/apply/1?ticket=ST-sensitive-one",
  ])("redacts embedded unsafe URL %s before hashing with stable neutral replacement", (url) => {
    const withUrl = (candidate: string) => ({ ...listing(), values: { ...values(), description: `Before ${candidate} after.` } });
    const first = prepared(withUrl(url));
    const second = prepared(withUrl(url.replaceAll("sensitive-one", "different-secret-value")));
    expect(first.originals.description).toBe("Before [URL] after.");
    expect(first.contentHash).toBe(second.contentHash);
    expect(JSON.stringify(first)).not.toContain("sensitive-one");
    expect(JSON.stringify(second)).not.toContain("different-secret-value");
    expect(first.safety).toEqual({ status: "pending-active-checks" });
    expect(first.normalization.description.transformation).toBe("unsafe-url-redacted");
  });

  it("never expands bounded Source text when redacting many short unsafe URLs", () => {
    const description = "http://x ".repeat(3_640);
    const label = "http://x ".repeat(7);
    const result = prepared({ ...listing(), values: { ...values(), description, location: { ...values().location, postalCode: label } } });
    expect(result.originals.description).toBe("[URL] ".repeat(3_640));
    expect(result.originals.description?.length).toBeLessThanOrEqual(description.length);
    expect(result.originals.location.postalCode).toBe("[URL] ".repeat(7));
    expect(result.originals.location.postalCode?.length).toBeLessThanOrEqual(64);
    expect(result.normalization.description.transformation).toBe("unsafe-url-redacted");
  });

  it("retains embedded Source-approved URLs and explicit job-ID queries without text transformations", () => {
    const description = "Apply https://example.org/a?job=123 and see https://source.example.org/listings/1.";
    const result = prepared({ ...listing(), values: { ...values(), description, applicationUrls: ["https://example.org/a?job=123"] } });
    expect(result.originals.description).toBe(description);
    expect(result.normalization.description).toEqual({ version: "prepare-v2", status: "known" });
    expect(result.destinations.applications[0].url).toBe("https://example.org/a?job=123");
    expect(result.safety).toEqual({ status: "pending-active-checks" });
  });

  it.each(["listing", "deleted", "rejected"])("treats unsafe URL identity on %s as unidentified, never rewritten", (kind) => {
    const result = prepareObservation({ ...listing(), kind, sourceListingId: "https://apply.example.org/apply/1?auth_key=identity-secret" }, policy);
    expect(result).toEqual({ kind: "rejected", sourceListingId: null, code: "invalid-record" });
    expect(JSON.stringify(result)).not.toContain("identity-secret");
    expect(JSON.stringify(result)).not.toContain("[URL]");
  });

  it("rejects IP destinations even if explicitly present in hostname policy", () => {
    for (const hostname of ["127.0.0.1", "[::1]"]) {
      const result = prepared({ ...listing(), values: { ...values(), applicationUrls: [`https://${hostname}/apply`] } },
        { ...policy, permittedApplicationHostnames: [hostname], applicationUrlRules: [{ hostname, path: /^\/apply$/ }] });
      expect(result.safety).toEqual({ status: "suppression-needed", code: "unsafe-destination" });
    }
  });

  it("uses separate exact application and original hostname allowlists", () => {
    const result = prepared({ ...listing(), values: { ...values(), applicationUrls: ["https://source.example.org/apply"] } });
    expect(result.safety).toEqual({ status: "suppression-needed", code: "unsafe-destination" });
    expect(result.originals.originalUrl).toBe(values().originalUrl);
    const unsafeOriginal = prepared({ ...listing(), values: { ...values(), originalUrl: "https://apply.example.org/source" } });
    expect(unsafeOriginal.safety).toEqual({ status: "suppression-needed", code: "unsafe-destination" });
    expect(unsafeOriginal.originals.originalUrl).toBeNull();
    expect(unsafeOriginal.destinations.originalUrl).toBeNull();
  });

  it("keeps safe destinations but requests immediate suppression when any application or original is unsafe", () => {
    const result = prepared({ ...listing(), values: {
      ...values(), originalUrl: "https://source.example.org/listing?token=original-secret",
      applicationUrls: ["https://apply.example.org/apply/9", "https://apply.example.org/unsafe#password=application-secret"],
    } });
    expect(result.kind).toBe("listing");
    expect(result.safety).toEqual({ status: "suppression-needed", code: "unsafe-destination" });
    expect(result.originals.originalUrl).toBeNull();
    expect(result.originals.applicationUrls).toEqual(["https://apply.example.org/apply/9"]);
    expect(result.destinations.originalUrl).toBeNull();
    expect(result.destinations.applications).toHaveLength(1);
    expect(result.normalization.originalUrl).toEqual({ version: "prepare-v2", status: "parse_failed", code: "unsafe-destination" });
    const stored = JSON.stringify(result);
    expect(stored).not.toContain("original-secret");
    expect(stored).not.toContain("application-secret");
    expect(stored).not.toContain("unsafe#");
    const sameApprovedContent = prepared({ ...listing(), values: {
      ...values(), originalUrl: "http://source.example.org/different",
      applicationUrls: ["https://apply.example.org/apply/9", "http://unpermitted.org/different"],
    } });
    expect(sameApprovedContent.contentHash).toBe(result.contentHash);
  });

  it.each([[], undefined])("marks empty permitted application destinations suppression-needed", (applicationUrls) => {
    const result = prepared({ ...listing(), values: { ...values(), applicationUrls } });
    expect(result.safety).toEqual({ status: "suppression-needed", code: "missing-destination" });
    expect(result.destinations.applications).toEqual([]);
    expect(result.normalization.applicationUrls.status).toBe("missing_from_source");
  });

  it("treats no original URL as legitimate missing evidence when safe application exists", () => {
    const result = prepared({ ...listing(), values: { ...values(), originalUrl: null } });
    expect(result.safety).toEqual({ status: "pending-active-checks" });
    expect(result.originals.originalUrl).toBeNull();
    expect(result.normalization.originalUrl.status).toBe("missing_from_source");
  });

  it.each([
    [90, 180], [-90, -180], [0, 0], [null, null], [48.123456, 2.987654],
  ])("preserves valid paired coordinates %s, %s without precision or territory guesses", (latitude, longitude) => {
    const result = prepared({ ...listing(), values: { ...values(), location: {
      ...values().location, latitude, longitude, precision: "locality",
    } } });
    expect(result.originals.location).toEqual({ ...values().location, latitude, longitude, precision: "locality" });
    expect(result.originals.location).not.toHaveProperty("territory");
    expect(result.originals.location).not.toHaveProperty("geocoded");
  });

  it.each([
    [91, 0], [-91, 0], [0, 181], [0, -181], [null, 2], [48, null],
    [NaN, 0], [Infinity, 0], [0, -Infinity], ["48", "2"],
  ])("code-rejects invalid coordinate pair %s, %s with reliable ID", (latitude, longitude) => {
    expect(prepareObservation({ ...listing(), values: { ...values(), location: {
      ...values().location, latitude, longitude,
    } } }, policy)).toEqual({ kind: "rejected", sourceListingId: "source-1", code: "invalid-record" });
  });

  it.each([null, undefined, "", "   ", 42, {}, "x".repeat(513), "id\u0000secret", "id\nsecret"])("rejects unreliable identity %s with null ID", (sourceListingId) => {
    expect(prepareObservation({ ...listing(), sourceListingId, description: "description-secret", error: "raw-secret" }, policy))
      .toEqual({ kind: "rejected", sourceListingId: null, code: "invalid-record" });
  });

  it.each([null, undefined, [], "raw-secret", 1])("rejects non-record observation %s without deriving identity", (observation) => {
    expect(prepareObservation(observation, policy)).toEqual({ kind: "rejected", sourceListingId: null, code: "invalid-record" });
  });

  it("preserves valid source identity exactly, never deriving ID from title or URL", () => {
    for (const sourceListingId of [" x ", "x".repeat(512)]) {
      expect(prepared({ ...listing(), sourceListingId }).sourceListingId).toBe(sourceListingId);
    }
    expect(prepareObservation({ kind: "listing", values: values() }, policy))
      .toEqual({ kind: "rejected", sourceListingId: null, code: "invalid-record" });
  });

  it.each([
    null, [], "raw-secret", {}, { ...values(), title: 7 }, { ...values(), title: "x".repeat(513) },
    { ...values(), description: "x".repeat(32_769) }, { ...values(), employerName: "x".repeat(513) },
    { ...values(), description: "approved\u0000secret" }, { ...values(), title: "title\u0000secret" },
    { ...values(), occupationCodes: ["M1805\u0000secret"] },
    { ...values(), publishedAt: "x".repeat(129) }, { ...values(), contractCode: "x".repeat(129) },
    { ...values(), occupationCodes: Array.from({ length: 65 }, () => "M1805") },
    { ...values(), occupationCodes: ["x".repeat(129)] },
    { ...values(), applicationUrls: Array.from({ length: 33 }, () => "https://apply.example.org/apply") },
    { ...values(), applicationUrls: [42] }, { ...values(), workLocationMode: "invented" },
    { ...values(), location: null }, { ...values(), location: [] },
    { ...values(), location: { ...values().location, precision: "invented" } },
    { ...values(), upstreamPublisher: { name: "x".repeat(513) } },
  ])("code-rejects structurally malformed or oversized approved values without raw diagnostics", (inputValues) => {
    const result = prepareObservation({ kind: "listing", sourceListingId: "known", values: inputValues, error: "secret-description" }, policy);
    expect(result.kind).toBe("rejected");
    expect(result.sourceListingId).toBe("known");
    expect(Object.keys(result).sort()).toEqual(["code", "kind", "sourceListingId"]);
    expect(JSON.stringify(result)).not.toContain("secret-description");
    expect(JSON.stringify(result)).not.toContain("raw-secret");
  });

  it("rejects oversized arrays before traversing upstream elements", () => {
    const oversized = Array.from({ length: 65 }, () => "unused");
    Object.defineProperty(oversized, "0", { get: () => { throw new Error("Must not inspect upstream element"); } });
    expect(prepareObservation({ ...listing(), values: { ...values(), occupationCodes: oversized } }, policy))
      .toEqual({ kind: "rejected", sourceListingId: "source-1", code: "invalid-record" });
  });

  it("keeps deletion and adapter rejection code-only and validates identity for both", () => {
    expect(prepareObservation({ kind: "deleted", sourceListingId: "known", raw: "secret" }, policy))
      .toEqual({ kind: "deleted", sourceListingId: "known" });
    expect(prepareObservation({ kind: "deleted", sourceListingId: " " }, policy))
      .toEqual({ kind: "rejected", sourceListingId: null, code: "invalid-record" });
    expect(prepareObservation({ kind: "rejected", sourceListingId: "known", code: "unsupported-value", error: "secret" }, policy))
      .toEqual({ kind: "rejected", sourceListingId: "known", code: "unsupported-value" });
    expect(prepareObservation({ kind: "rejected", sourceListingId: "known", code: "raw-secret", error: "secret" }, policy))
      .toEqual({ kind: "rejected", sourceListingId: "known", code: "invalid-record" });
    expect(prepareObservation({ kind: "rejected", sourceListingId: null, code: "missing-required-field" }, policy))
      .toEqual({ kind: "rejected", sourceListingId: null, code: "invalid-record" });
  });

  it("rejects missing required title with reliable ID and sanitized reason", () => {
    expect(prepareObservation({ ...listing(), values: { ...values(), title: "   " } }, policy))
      .toEqual({ kind: "rejected", sourceListingId: "source-1", code: "missing-required-field" });
  });

  it("makes no HTTP or API calls for accepted, rejected, deleted, or unsafe records", () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    const httpRequest = vi.spyOn(http, "request");
    const httpGet = vi.spyOn(http, "get");
    const httpsRequest = vi.spyOn(https, "request");
    const httpsGet = vi.spyOn(https, "get");
    prepared();
    prepareObservation({ kind: "deleted", sourceListingId: "known" }, policy);
    prepareObservation({ kind: "listing", sourceListingId: null }, policy);
    prepared({ ...listing(), values: { ...values(), applicationUrls: ["http://unsafe.example.org"] } });
    for (const spy of [fetch, httpRequest, httpGet, httpsRequest, httpsGet]) expect(spy).not.toHaveBeenCalled();
  });
});
