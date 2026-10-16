import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { z } from "zod";
import type { ListingValues, Observation } from "./adapter.js";
import { listingDetailsSchema } from "./listing-details.js";

export type ApprovedUrlRule = {
  hostname: string;
  path: RegExp;
  query?: Readonly<Record<string, RegExp>>;
};

// Rules must describe Source-approved public job paths and public query values, never credentials.
// Missing rules fail closed. Fragments and duplicate query keys are never approved in this stage.
export type PreparationPolicy = {
  permittedApplicationHostnames: readonly string[];
  permittedOriginalHostnames: readonly string[];
  applicationUrlRules?: readonly ApprovedUrlRule[];
  originalUrlRules?: readonly ApprovedUrlRule[];
};

export type NormalizationStatus = "known" | "missing_from_source" |
  "explicitly_unspecified" | "parse_failed" | "not_applicable";

export type FieldNormalization = {
  version: "prepare-v2";
  status: NormalizationStatus;
  value?: string | null;
  timezone?: string | null;
  code?: "invalid-date" | "unsafe-destination";
  mapping?: "not-implemented";
  transformation?: "unsafe-url-redacted";
};

export type PreparedApplicationDestination = {
  url: string;
  hostname: string;
  status: "pending-active-checks";
};

export type PreparedListing = {
  kind: "listing";
  sourceListingId: string;
  // Approved Source text after disclosed URL safety redaction, not an unmodified raw archive.
  originals: ListingValues;
  normalization: Record<string, FieldNormalization>;
  destinations: {
    originalUrl: string | null;
    applications: PreparedApplicationDestination[];
  };
  safety: { status: "pending-active-checks" } | {
    status: "suppression-needed";
    code: "unsafe-destination" | "missing-destination" | "outside-territory" | "unresolved-territory";
  };
  destinationChecks?: { url: string; result: import("./check-destination.js").DestinationResult; checkedAt: string; cached?: true }[];
  contentHash: string;
};

export type PreparedObservation = PreparedListing |
  { kind: "deleted"; sourceListingId: string } |
  { kind: "rejected"; sourceListingId: string | null; code: ObservationRejectionCode };

type ObservationRejectionCode = Extract<Observation, { kind: "rejected" }>["code"];

const boundedText = (limit: number) => z.string().max(limit)
  .refine((value) => !value.includes(String.fromCharCode(0)));
const nullableText = (limit: number) => boundedText(limit).nullable().optional()
  .transform((value) => value ?? null);
const valuesSchema = z.object({
  details: listingDetailsSchema.optional(),
  title: boundedText(512).refine((value) => value.trim().length > 0),
  description: nullableText(32_768),
  employerName: nullableText(512),
  publishedAt: nullableText(128),
  updatedAt: nullableText(128),
  expiresAt: nullableText(128),
  // URL length failures need safety suppression, not a prior-state-preserving rejection.
  originalUrl: z.string().nullable().optional().transform((value) => value ?? null),
  applicationUrls: z.array(z.string()).max(32).optional().default([]),
  contractCode: nullableText(128),
  occupationCodes: z.array(boundedText(128)).max(64).optional().default([]),
  workLocationMode: z.enum(["on-site", "hybrid", "fully-remote", "unspecified"]),
  location: z.object({
    label: nullableText(512),
    communeCode: nullableText(64),
    postalCode: nullableText(64),
    latitude: z.number().finite().min(-90).max(90).nullable().optional()
      .transform((value) => value ?? null),
    longitude: z.number().finite().min(-180).max(180).nullable().optional()
      .transform((value) => value ?? null),
    precision: z.enum(["point", "address", "street", "locality", "commune",
      "postal-ambiguous", "department", "region", "unknown"]),
  }).refine((location) => (location.latitude === null) === (location.longitude === null)),
  upstreamPublisher: z.object({ name: boundedText(512)
    .refine((value) => value.trim().length > 0), listingId: nullableText(512) })
    .nullable().optional().transform((value) => value ?? null),
});

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const textStatus = (value: string | null): NormalizationStatus => value === null
  ? "missing_from_source" : value.trim() === "" ? "explicitly_unspecified" : "known";
const metadata = (status: NormalizationStatus): FieldNormalization => ({ version: "prepare-v2", status });
const compare = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;

function dateMetadata(original: string | null): FieldNormalization {
  if (original === null) return { ...metadata("missing_from_source"), value: null, timezone: null };
  const failed: FieldNormalization = {
    ...metadata("parse_failed"), value: null, timezone: null, code: "invalid-date",
  };
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/.exec(original);
  if (!match) return failed;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, timezone] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > days[month - 1] ||
    Number(hourText) > 23 || Number(minuteText) > 59 || Number(secondText) > 59 ||
    (timezone !== "Z" && (Number(timezone.slice(1, 3)) > 23 || Number(timezone.slice(4)) > 59))) {
    return failed;
  }
  const instant = Date.parse(original);
  if (!Number.isFinite(instant)) return failed;
  return { ...metadata("known"), value: new Date(instant).toISOString(), timezone };
}

function matchesRule(pattern: RegExp, value: string): boolean {
  if (!pattern.source.startsWith("^") || !pattern.source.endsWith("$")) return false;
  const match = new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, "")).exec(value);
  return match?.index === 0 && match[0].length === value.length;
}

function approvedShape(url: URL, rawPath: string, rules: readonly ApprovedUrlRule[]): boolean {
  return rules.some((rule) => {
    if (rule.hostname.toLowerCase() !== url.hostname.toLowerCase() ||
      !matchesRule(rule.path, rawPath) || !matchesRule(rule.path, url.pathname)) return false;
    const seen = new Set<string>();
    for (const [key, value] of url.searchParams) {
      const pattern = rule.query && Object.hasOwn(rule.query, key) ? rule.query[key] : undefined;
      if (seen.has(key) || !pattern || !matchesRule(pattern, value)) return false;
      seen.add(key);
    }
    return true;
  });
}

function safeUrl(original: string, permittedHostnames: readonly string[], rules: readonly ApprovedUrlRule[] = []): URL | null {
  if (original.length === 0 || original.length > 2_048 || /[\s\\\u0000-\u001f\u007f]/.test(original)) return null;
  const parts = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)([^?#]*)/i.exec(original);
  if (!parts || parts[1].includes("@") || original.includes("#")) return null;
  try {
    const url = new URL(original);
    const hostname = url.hostname.toLowerCase();
    const ipCandidate = hostname.replace(/^\[|\]$/g, "");
    if (url.protocol !== "https:" || url.username !== "" || url.password !== "" ||
      url.port !== "" || isIP(ipCandidate) !== 0 ||
      !permittedHostnames.some((allowed) => allowed.toLowerCase() === hostname) ||
      !approvedShape(url, parts[2] || "/", rules)) return null;
    return url;
  } catch {
    return null;
  }
}

// Literal HTTP(S) URL scan, not a generic secret detector or HTML parser. The short marker never
// enlarges bounded fields; raw removed text is not retained, and field metadata discloses the change.
function redactUnsafeUrls(value: string, policy: PreparationPolicy): { value: string; redacted: boolean } {
  let redacted = false;
  const sanitized = value.replace(/https?:\/\/[^\s<>"']+/gi, (candidate) => {
    const suffix = /[.,;!?)\]}]+$/.exec(candidate)?.[0] ?? "";
    const url = suffix === "" ? candidate : candidate.slice(0, -suffix.length);
    if (safeUrl(url, policy.permittedApplicationHostnames, policy.applicationUrlRules) ||
      safeUrl(url, policy.permittedOriginalHostnames, policy.originalUrlRules)) return candidate;
    redacted = true;
    return `[URL]${suffix}`;
  });
  return { value: sanitized, redacted };
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (record(value)) return `{${Object.keys(value).sort(compare)
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  return JSON.stringify(value);
}

// Pure staging only: these destinations have not passed DNS, HTTP, or lifecycle checks.
export function prepareObservation(observation: unknown, policy: PreparationPolicy): PreparedObservation {
  const sourceListingId = record(observation) && typeof observation.sourceListingId === "string" &&
    observation.sourceListingId.trim().length > 0 && observation.sourceListingId.length <= 512 &&
    !/[\u0000-\u001f\u007f]/.test(observation.sourceListingId) &&
    !redactUnsafeUrls(observation.sourceListingId, policy).redacted
    ? observation.sourceListingId : null;
  const rejected = (code: ObservationRejectionCode): PreparedObservation => ({
    kind: "rejected", sourceListingId, code,
  });
  if (sourceListingId === null || !record(observation)) return rejected("invalid-record");
  if (observation.kind === "deleted") return { kind: "deleted", sourceListingId };
  if (observation.kind === "rejected") {
    const code = observation.code;
    return rejected(code === "missing-required-field" || code === "unsupported-value" ? code : "invalid-record");
  }
  if (observation.kind !== "listing" || !record(observation.values)) return rejected("invalid-record");
  if (observation.values.title === undefined || observation.values.title === null ||
    (typeof observation.values.title === "string" && observation.values.title.trim() === "")) {
    return rejected("missing-required-field");
  }
  // Check sizes before Zod traverses arrays, keeping malformed staging work bounded too.
  if ((Array.isArray(observation.values.applicationUrls) && observation.values.applicationUrls.length > 32) ||
    (Array.isArray(observation.values.occupationCodes) && observation.values.occupationCodes.length > 64)) {
    return rejected("invalid-record");
  }
  const parsed = valuesSchema.safeParse(observation.values);
  if (!parsed.success) return rejected("invalid-record");
  const originals: ListingValues = parsed.data;
  const redactedFields = new Set<string>();
  const redact = (value: string, field: string): string => {
    const result = redactUnsafeUrls(value, policy);
    if (result.redacted) redactedFields.add(field);
    return result.value;
  };
  // Only embedded unsafe URLs change; ordinary contacts and remaining Source text stay intact.
  for (const field of ["title", "description", "employerName", "publishedAt", "updatedAt", "expiresAt", "contractCode"] as const) {
    const value = originals[field];
    if (value !== null) originals[field] = redact(value, field);
  }
  originals.occupationCodes = originals.occupationCodes.map((value) => redact(value, "occupationCodes"));
  if (originals.details) {
    for (const section of originals.details.sections) {
      section.values = section.values.map((value) => redact(value, `details.${section.key}`));
    }
  }
  for (const field of ["label", "communeCode", "postalCode"] as const) {
    const value = originals.location[field];
    if (value !== null) originals.location[field] = redact(value, `location.${field}`);
  }
  if (originals.upstreamPublisher !== null) {
    originals.upstreamPublisher.name = redact(originals.upstreamPublisher.name, "upstreamPublisher.name");
    if (originals.upstreamPublisher.listingId !== null) {
      originals.upstreamPublisher.listingId = redact(originals.upstreamPublisher.listingId, "upstreamPublisher.listingId");
    }
  }
  let unsafe = false;
  let originalUrl: string | null = null;
  if (originals.originalUrl !== null) {
    const permitted = safeUrl(originals.originalUrl, policy.permittedOriginalHostnames, policy.originalUrlRules);
    if (permitted) originalUrl = permitted.href;
    else {
      originals.originalUrl = null;
      unsafe = true;
    }
  }
  const applicationRows = new Map<string, PreparedApplicationDestination>();
  const safeOriginals = new Set<string>();
  let unsafeApplication = false;
  for (const original of originals.applicationUrls) {
    const permitted = safeUrl(original, policy.permittedApplicationHostnames, policy.applicationUrlRules);
    if (!permitted) {
      unsafe = true;
      unsafeApplication = true;
      continue;
    }
    safeOriginals.add(original);
    applicationRows.set(permitted.href, {
      url: permitted.href, hostname: permitted.hostname, status: "pending-active-checks",
    });
  }
  originals.applicationUrls = [...safeOriginals].sort(compare);
  const applications = [...applicationRows.values()].sort((left, right) => compare(left.url, right.url));
  const normalization: Record<string, FieldNormalization> = {
    title: metadata("known"),
    description: metadata(textStatus(originals.description)),
    employerName: metadata(textStatus(originals.employerName)),
    publishedAt: dateMetadata(originals.publishedAt),
    updatedAt: dateMetadata(originals.updatedAt),
    expiresAt: dateMetadata(originals.expiresAt),
    originalUrl: metadata(originalUrl === null ? "missing_from_source" : "known"),
    applicationUrls: metadata(applications.length === 0 ? "missing_from_source" : "known"),
    contractCode: { ...metadata(textStatus(originals.contractCode)), mapping: "not-implemented" },
    occupationCodes: { ...metadata(originals.occupationCodes.length === 0 ? "missing_from_source" : "known"),
      mapping: "not-implemented" },
    workLocationMode: metadata(originals.workLocationMode === "unspecified" ? "explicitly_unspecified" : "known"),
    "location.label": metadata(textStatus(originals.location.label)),
    "location.communeCode": metadata(textStatus(originals.location.communeCode)),
    "location.postalCode": metadata(textStatus(originals.location.postalCode)),
    "location.coordinates": metadata(originals.location.latitude === null ? "missing_from_source" : "known"),
    "location.precision": metadata(originals.location.precision === "unknown" ? "explicitly_unspecified" : "known"),
    upstreamPublisher: metadata(originals.upstreamPublisher === null ? "missing_from_source" : "known"),
  };
  if (originals.originalUrl === null && record(observation.values) && observation.values.originalUrl != null) {
    normalization.originalUrl = { ...metadata("parse_failed"), code: "unsafe-destination" };
  }
  if (unsafeApplication) {
    normalization.applicationUrls = { ...metadata("parse_failed"), code: "unsafe-destination" };
  }
  for (const field of redactedFields) {
    normalization[field] = {
      ...(normalization[field] ?? metadata("known")),
      code: "unsafe-destination", transformation: "unsafe-url-redacted",
    };
  }
  const safety: PreparedListing["safety"] = unsafe
    ? { status: "suppression-needed", code: "unsafe-destination" }
    : originals.details?.territory === "outside-france" ? { status: "suppression-needed", code: "outside-territory" }
      : originals.details?.territory === "unknown" ? { status: "suppression-needed", code: "unresolved-territory" }
    : applications.length === 0 ? { status: "suppression-needed", code: "missing-destination" }
      : { status: "pending-active-checks" };
  const stored = { originals, normalization, destinations: { originalUrl, applications }, safety };
  const contentHash = createHash("sha256").update(canonicalJson(stored)).digest("hex");
  return { kind: "listing", sourceListingId, ...stored, contentHash };
}

// Contract and ROME mapping, geocoding, employer identity, and lifecycle remain outside this bounded stage.
