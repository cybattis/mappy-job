export type Checkpoint = string | null;

export type CollectionRequest = {
  runId: string;
  mode: "scheduled" | "manual" | "dry-run" | "backfill";
  checkpoint: Checkpoint;
  signal?: AbortSignal;
};

// Only approved Source values cross this seam, never raw response bodies.
export type ListingValues = {
  details?: import("./listing-details.js").ListingDetails;
  title: string;
  description: string | null;
  employerName: string | null;
  publishedAt: string | null;
  updatedAt: string | null;
  expiresAt: string | null;
  originalUrl: string | null;
  applicationUrls: readonly string[];
  contractCode: string | null;
  occupationCodes: readonly string[];
  workLocationMode: "on-site" | "hybrid" | "fully-remote" | "unspecified";
  location: {
    label: string | null;
    communeCode: string | null;
    postalCode: string | null;
    latitude: number | null;
    longitude: number | null;
    precision: "point" | "address" | "street" | "locality" | "commune" |
      "postal-ambiguous" | "department" | "region" | "unknown";
  };
  upstreamPublisher: { name: string; listingId: string | null } | null;
};

export type Observation =
  | { kind: "listing"; sourceListingId: string; values: ListingValues }
  | { kind: "deleted"; sourceListingId: string }
  | {
      kind: "rejected";
      sourceListingId: string | null;
      code: "invalid-record" | "missing-required-field" | "unsupported-value";
    };

// Diagnostics are codes and bounded numeric hints, not upstream error text.
export type Diagnostic = {
  code: "retry" | "rate-limit" | "retrieval-failed";
  attempt: number;
  retryAfterSeconds?: number;
  retryAfterUnsupported?: true;
};

export type CollectionManifest = {
  scope: "complete" | "incremental";
  complete: boolean;
  reconciliation?: "explicit-deletions";
  coverage?: {
    method: "matching-traversals";
    passes: 2;
    partitions: number;
    records: number;
    digest: string;
  };
  expectedPartitions: readonly string[];
  completedPartitions: readonly string[];
  observedCount: number;
  sourceUpdatedAt: string | null;
  proposedCheckpoint: Checkpoint;
};

export type CollectionEvent =
  | { kind: "observation"; observation: Observation }
  | { kind: "diagnostic"; diagnostic: Diagnostic }
  | { kind: "manifest"; manifest: CollectionManifest };

// Exactly one terminal manifest. Exceptions or early termination prove no completeness.
export interface SourceAdapter {
  readonly sourceKey: string;
  collect(request: CollectionRequest): AsyncIterable<CollectionEvent>;
}

// Source-neutral retrieval failures carry only closed, sanitized evidence.
export const adapterFailureReasons = ["authentication", "authorization", "credentials", "request", "configuration",
  "timeout", "cancelled", "network", "redirect", "invalid-response", "http", "coverage-incomplete"] as const;
export const coverageFailureChecks = ["page-format", "page-range", "page-length", "invalid-listing", "duplicate-id",
  "page-total-changed", "date-filter-count", "partition-count", "partition-sample", "record-changed",
  "traversals-differ", "partition-unsplittable", "reference-invalid", "previous-detail-invalid", "resource-limit",
  "checkpoint-invalid", "transport-unavailable"] as const;
export type CoverageFailureDetails = { check: typeof coverageFailureChecks[number]; expected?: number; observed?: number };
export type AdapterFailureDetails = { reason: typeof adapterFailureReasons[number]; httpStatus?: number; coverage?: CoverageFailureDetails };
export class AdapterFailure extends Error implements AdapterFailureDetails {
  readonly reason: AdapterFailureDetails["reason"];
  readonly httpStatus?: number;
  readonly coverage?: CoverageFailureDetails;
  constructor(reason: AdapterFailureDetails["reason"], httpStatus?: number, coverage?: CoverageFailureDetails) {
    super("Source retrieval failed");
    this.reason = reason;
    this.httpStatus = httpStatus;
    this.coverage = coverage;
  }
}
