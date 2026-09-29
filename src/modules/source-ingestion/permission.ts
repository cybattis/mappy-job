import type { DatabaseSchema } from "../../server/database.js";

export type SourceRegistryEntry = DatabaseSchema["source_registry"];
export type SourcePermission =
  | "permitted"
  | "invalid-registry"
  | "not-approved"
  | "unresolved-terms"
  | "missing-acceptance"
  | "terms-mismatch";

const policies: Record<string, { domain: string; operation: string }> = {
  "france-travail": { domain: "api.francetravail.io", operation: "authenticated API ingestion" },
  "la-bonne-alternance": {
    domain: "labonnealternance.apprentissage.beta.gouv.fr", operation: "jobs API ingestion",
  },
};

const isDomain = (domain: string): boolean => domain.length <= 253 &&
  domain.includes(".") && domain.split(".").every((label) =>
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));

export const isValidSourceRegistryEntry = (entry: SourceRegistryEntry): boolean => {
  const policy = Object.hasOwn(policies, entry.source_key) ? policies[entry.source_key] : undefined;
  if (!policy) return false;
  const required = [entry.display_name, entry.permission_status, entry.terms_version,
    entry.cadence, entry.retention_policy, entry.attribution, entry.allowed_operations,
    entry.permitted_domains];
  if (required.some((value) => value.trim().length === 0)) return false;
  const domains = entry.permitted_domains.split(",").map((value) => value.trim());
  return domains.every(isDomain) && domains.includes(policy.domain) &&
    entry.allowed_operations.split(",").map((value) => value.trim()).includes(policy.operation);
};

export const evaluateSourcePermission = (
  entry: SourceRegistryEntry,
  acceptedTermsVersion: string | undefined
): SourcePermission => {
  if (!isValidSourceRegistryEntry(entry)) return "invalid-registry";
  if (entry.permission_status !== "approved") return "not-approved";
  const version = entry.terms_version.trim();
  if (/^(owner-confirmed-at-runtime|pending|unknown|unversioned)$/i.test(version)) {
    return "unresolved-terms";
  }
  if (!acceptedTermsVersion?.trim()) return "missing-acceptance";
  if (acceptedTermsVersion.trim() !== version) return "terms-mismatch";
  return "permitted";
};

// Live collection must call this gate before authentication or network retrieval.
export const assertSourcePermission = (
  entry: SourceRegistryEntry,
  acceptedTermsVersion: string | undefined
): void => {
  const permission = evaluateSourcePermission(entry, acceptedTermsVersion);
  if (permission !== "permitted") throw new Error(`Source ingestion denied: ${permission}`);
};
