import { sql, type Kysely, type Transaction } from "kysely";
import type { DatabaseSchema } from "../../server/database.js";
import { listingDetailsSchema, type ListingDetails } from "../source-ingestion/listing-details.js";
import { evaluateSourcePermission } from "../source-ingestion/permission.js";
import { franceTravailListingUrl } from "../source-ingestion/france-travail-policy.js";
import { activeLocalCorrections, type LocalChange } from "../local-changes/local-changes.js";

type Database = Kysely<DatabaseSchema>;
const MAX_PAGE = 50;
const MAX_SCANNED_PER_PAGE = 250;
const FRESH_HOURS = 24;
// Links are maintained source contracts, never URLs supplied by ingested listings.
const sourceLicense = (sourceKey: string): CatalogListing["source"]["license"] => {
  switch (sourceKey) {
    case "france-travail": return { label: "France Travail listing-database license",
      url: "https://francetravail.io/api-peio/v2/pages/page?slug=produits-partages/documentation/conditions-dutilisation-api/licence-offres-emploi" };
    case "la-bonne-alternance": return { label: "La bonne alternance CGU / Licence Ouverte 2.0",
      url: "https://api.apprentissage.beta.gouv.fr/fr/cgu" };
    default: return null;
  }
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// France Travail availability uses each checked observation, including partial imports.
// Complete reconciliation still controls coverage and withdrawals, not these read gates.
export const eligible = (includeFixture: boolean) => sql<boolean>`exists (
  select 1 from opportunity_membership m
  join job_listing j on j.id = m.job_listing_id
  join source_registry s on s.source_key = j.source_key
  join source_sync_state sync on sync.source_key = j.source_key
  where m.opportunity_id = employment_opportunity.id
    and ((j.source_key = 'fixture' and ${includeFixture} and s.permission_status = 'offline-fixture')
      or (s.permission_status = 'approved' and j.source_key in ('france-travail', 'la-bonne-alternance')))
    and (j.source_key = 'france-travail' or sync.last_complete_at between now() - case when j.source_key = 'la-bonne-alternance'
      then interval '36 hours' else interval '24 hours' end and now())
    and (j.source_key <> 'la-bonne-alternance' or
      sync.source_view_updated_at between now() - interval '36 hours' and now())
    and j.lifecycle = 'available' and j.suppression_reason is null
    and j.last_observed_at between now() - case when j.source_key = 'la-bonne-alternance'
      then interval '36 hours' else interval '24 hours' end and now()
    and (j.source_key <> 'france-travail' or j.last_observed_at > now() - interval '24 hours')
    and (j.expires_at is null or j.expires_at > now())
    and not exists (select 1 from local_override h where h.kind = 'hide'
      and h.cleared_at is null and h.created_at <= now()
      and (h.job_listing_id = j.id or h.opportunity_id = employment_opportunity.id))
    and exists (select 1 from application_destination d where d.job_listing_id = j.id
      and d.check_status = 'valid' and d.suppressed_at is null and d.last_checked_at > now() - interval '24 hours'
      and d.last_checked_at <= now())
)`;
const sourceVisibility = sql<boolean>`(s.permission_status = 'approved' or (s.source_key = 'fixture' and s.permission_status = 'offline-fixture'))
  and (s.source_key = 'france-travail' or sync.last_complete_at between now() - case when s.source_key = 'la-bonne-alternance'
    then interval '36 hours' else interval '24 hours' end and now())
  and (s.source_key <> 'la-bonne-alternance' or
    sync.source_view_updated_at between now() - interval '36 hours' and now())`;
const listingFactsVisible = (sourceKeys?: readonly string[]) => sql<boolean>`j.lifecycle = 'available' and j.suppression_reason is null
  and j.last_observed_at between now() - ${sourceKeys?.every(key => key !== "la-bonne-alternance") ? sql`interval '24 hours'` : sql`case when j.source_key = 'la-bonne-alternance'
    then interval '36 hours' else interval '24 hours' end`} and now()
  and (j.source_key <> 'france-travail' or j.last_observed_at > now() - interval '24 hours')
  and (j.expires_at is null or j.expires_at > now())
  and not exists (select 1 from local_override h where h.kind = 'hide'
    and h.cleared_at is null and h.created_at <= now()
      and (h.job_listing_id = j.id or h.opportunity_id = m.opportunity_id))`;
export const visibleListing = sql<boolean>`${sourceVisibility} and ${listingFactsVisible()}
  and exists (select 1 from application_destination d where d.job_listing_id = j.id
    and d.check_status = 'valid' and d.suppressed_at is null and d.last_checked_at > now() - interval '24 hours'
    and d.last_checked_at <= now())`;

const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown): string | null => typeof value === "string" ? value : null;
const timestamp = (value: Date | null): string | null => value?.toISOString() ?? null;

// Search supplies Source keys validated with evaluateSourcePermission. Keep the
// final public URL check shared with detail; this SQL guard rejects unsafe rows
// before counting or paging, without performing network checks.
const publicationScope = Symbol("transaction publication scope");
// This snapshot belongs only to this repeatable-read transaction. Approval and
// complete-view clocks are Source facts; validate them once before listing work.
export async function readCatalogPublicationScope(database: Transaction<DatabaseSchema>, includeFixture = false, sourceKeys?: readonly string[]) {
  const sources = (await sql<DatabaseSchema["source_registry"]>`select s.* from source_registry s
    join source_sync_state sync on sync.source_key=s.source_key where ${sourceVisibility}
    and ${sourceKeys?.length ? sql`s.source_key=any(${sourceKeys}::text[])` : sql`true`}`.execute(database)).rows;
  const approved = sources.filter(source => source.source_key === "fixture"
    ? includeFixture && source.permission_status === "offline-fixture"
    : evaluateSourcePermission(source) === "permitted");
  return Object.freeze({ keys: Object.freeze(approved.map(source => source.source_key)),
    domains: Object.freeze(approved.map(source => Object.freeze({ key: source.source_key,
      values: Object.freeze(source.permitted_domains.replace(/\s/g, "").split(",")) }))),
    [publicationScope]: true as const });
}
type PublicationScope = Awaited<ReturnType<typeof readCatalogPublicationScope>>;
const isPublicationScope = (value: readonly string[] | PublicationScope): value is PublicationScope => publicationScope in value;
export const catalogDestinationShape = (alias: string) => {
  const domain = sql.ref(`${alias}.domain`), url = sql.ref(`${alias}.url`);
  return sql<boolean>`${domain} ~ '^[a-z0-9.-]+$' and ${domain} like '%.%'
    and octet_length(${domain}) <= 253 and octet_length(${url}) <= 2048
    and ${url} like 'https://' || ${domain} || '/%'
    and ${url} !~ '[[:space:]\\\\@?#]'
    and ${url} !~* '(^|/)(\\.|%2e){1,2}(/|$)'`;
};
export const catalogVisibleListing = (input: readonly string[] | PublicationScope) => {
  const snapshot = isPublicationScope(input);
  const sourceKeys = snapshot ? input.keys : input;
  return sql<boolean>`
  ${listingFactsVisible(sourceKeys)} and j.source_key = any(${sourceKeys}::text[])
  and j.source_key in ('fixture','france-travail','la-bonne-alternance')
  ${snapshot ? sql`` : sql`and j.source_key in (select s.source_key from source_registry s join source_sync_state sync on sync.source_key=s.source_key
    where ${sourceVisibility})`}
  and exists (select 1 from application_destination destination
    where destination.job_listing_id = j.id and destination.check_status = 'valid' and destination.suppressed_at is null
      and destination.last_checked_at > now() - interval '24 hours' and destination.last_checked_at <= now()
      and ${catalogDestinationShape("destination")}
      and case when ${snapshot ? sql`(${sql.join(input.domains.length ? input.domains.map(source => sql`(j.source_key=${source.key} and destination.domain=any(${source.values}::text[]))`) : [sql`false`], sql` or `)})`
        : sql`destination.domain = any(string_to_array(regexp_replace(s.permitted_domains, '[[:space:]]', '', 'g'), ','))`}
      and (j.source_key <> 'france-travail' or destination.url =
        'https://candidat.francetravail.fr/offres/recherche/detail/' || j.source_listing_id) then true else false end)`;
};

// Never return the raw stored URL: credentials, fragments, or query tokens may exist in bad rows.
export const publicDestination = (raw: string, domain: string): string | null => {
  if (raw.length > 2048 || domain.length > 253 || /[\s\\\u0000-\u001f\u007f]/.test(raw) || raw.includes("@") || raw.includes("#")) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" || parsed.port || parsed.username || parsed.password ||
      parsed.search || parsed.hostname !== domain.toLowerCase() || !/^[a-z0-9.-]+$/.test(domain) ||
      !domain.includes(".") || parsed.origin + parsed.pathname !== raw) return null;
    return parsed.origin + parsed.pathname;
  } catch { return null; }
};

export type CatalogCard = { id: string; title: string; employerName: string | null; publishedAt: string | null };
export type CatalogListing = {
  id: string; source: { key: string; name: string; attribution: string; termsVersion: string;
    license: { label: string; url: string } | null };
  upstreamPublisher: { name: string; listingId: string | null } | null;
  lifecycle: "available"; title: string; description: string | null; employerName: string | null;
  publishedAt: string | null; updatedAt?: string | null; details?: ListingDetails | null; lastObservedAt: string; destinationCheckedAt: string;
  transformationVersion: string; normalizationMetadata: Record<string, unknown>;
  normalized: { workLocationMode: string | null; contractCode: string | null; occupationCodes: string[] };
  location: { label: string | null; communeCode: string | null; postalCode: string | null;
    latitude: number | null; longitude: number | null; precision: string;
    referenceVersion?: string; transformationVersion?: string;
    sourceCoordinates?: { latitude: number | null; longitude: number | null; precision: string | null } } | null;
  sourceListingId?: string;
  originalUrl?: string|null;
  sourceDates?: Record<string,{original:string|null;utc:string|null;timezone:string|null;status:string}>;
  localCorrections?: LocalChange[];
  applicationDestination: { url: string; domain: string };
};
export type CatalogDetail = { id: string; listings: CatalogListing[] };

export const createCatalog = (db: Database, _acceptedTermsVersions: Readonly<Record<string, string | undefined>> = {},
  options: { includeFixture?: boolean } = {}) => {
  const includeFixture = options.includeFixture === true;
  return {
  async applicationDestination(listingId: string, kind: "apply" | "original" = "apply"): Promise<{url:string;domain:string}|null> {
    if (!uuid.test(listingId)) return null;
    const rows = await db.selectFrom("opportunity_membership as m")
      .innerJoin("job_listing as j", "j.id", "m.job_listing_id")
      .innerJoin("source_registry as s", "s.source_key", "j.source_key")
      .innerJoin("source_sync_state as sync", "sync.source_key", "j.source_key")
      .innerJoin("employment_opportunity as e", "e.id", "m.opportunity_id")
      .innerJoin("application_destination as d", "d.job_listing_id", "j.id")
      .selectAll("s").select(["j.source_listing_id", "j.original_values", "d.url", "d.domain"])
      .where("j.id", "=", listingId).where("e.suppressed", "=", false)
      .where(catalogVisibleListing(["france-travail", "la-bonne-alternance"]))
      .where("d.check_status", "=", "valid").where("d.suppressed_at", "is", null)
      .where("d.last_checked_at", ">", new Date(Date.now()-86_400_000)).where("d.last_checked_at", "<=", new Date())
      .orderBy("d.id").execute();
    for (const row of rows) {
      if (evaluateSourcePermission(row) !== "permitted" || !row.permitted_domains.split(",").map(value=>value.trim()).includes(row.domain)) continue;
      const raw=kind === "original" ? object(row.original_values).originalUrl : row.url;
      if(typeof raw !== "string") continue;
      let domain:string;try{domain=new URL(raw).hostname}catch{continue}
      if(!row.permitted_domains.split(",").map(value=>value.trim()).includes(domain))continue;
      const url=publicDestination(raw,domain);
      if (url && (row.source_key !== "france-travail" || franceTravailListingUrl(url,row.source_listing_id))) return {url,domain};
    }
    return null;
  },
  async list(input: { limit?: number; cursor?: string } = {}): Promise<{ items: CatalogCard[]; nextCursor: string | null }> {
    const limit = input.limit ?? 20;
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE ||
      (input.cursor !== undefined && !uuid.test(input.cursor))) throw new RangeError("Invalid catalog pagination");
    const items: CatalogCard[] = [];
    let cursor = input.cursor ?? null;
    let scanned = 0;
    let hasMore = true;
    while (items.length < limit && scanned < MAX_SCANNED_PER_PAGE && hasMore) {
      const batchSize = Math.min(MAX_PAGE, MAX_SCANNED_PER_PAGE - scanned);
      let query = db.selectFrom("employment_opportunity").select("id")
        .where("suppressed", "=", false).where(eligible(includeFixture));
      if (cursor) query = query.where("id", ">", cursor);
      const rows = await query.orderBy("id", "asc").limit(batchSize + 1).execute();
      const candidates = rows.slice(0, batchSize);
      for (const [index, row] of candidates.entries()) {
        scanned += 1;
        cursor = row.id;
        const detail = await this.detail(row.id);
        if (!detail) continue;
        const first = detail.listings[0];
        items.push({ id: row.id, title: first.title, employerName: first.employerName, publishedAt: first.publishedAt });
        if (items.length === limit) return { items, nextCursor: rows.length > index + 1 ? cursor : null };
      }
      hasMore = rows.length > batchSize;
    }
    return { items, nextCursor: hasMore ? cursor : null };
  },

  async detail(id: string): Promise<CatalogDetail | null> {
    if (!uuid.test(id)) return null;
    const opportunity = await db.selectFrom("employment_opportunity").select("id")
      .where("id", "=", id).where("suppressed", "=", false)
      .where(eligible(includeFixture)).executeTakeFirst();
    if (!opportunity) return null;
    const rows = await db.selectFrom("opportunity_membership as m")
      .innerJoin("job_listing as j", "j.id", "m.job_listing_id")
      .innerJoin("source_registry as s", "s.source_key", "j.source_key")
      .innerJoin("source_sync_state as sync", "sync.source_key", "j.source_key")
      .select(["j.id", "j.source_key", "j.source_listing_id", "j.upstream_publisher_name", "j.upstream_listing_id",
        "j.original_values", "j.normalized_values", "j.normalization_metadata", "j.transformation_version",
        "j.published_at", "j.last_observed_at", "s.display_name", "s.attribution", "s.terms_version",
        "s.permission_status", "s.cadence", "s.retention_policy", "s.allowed_operations", "s.permitted_domains"])
      .where("m.opportunity_id", "=", id).where(visibleListing).orderBy("j.id", "asc").execute();
    const listings: CatalogListing[] = [];
    for (const row of rows) {
      if (row.source_key === "fixture" && !includeFixture) continue;
      if (row.source_key !== "fixture" && evaluateSourcePermission({
        source_key: row.source_key, display_name: row.display_name, permission_status: row.permission_status,
        terms_version: row.terms_version, cadence: row.cadence, retention_policy: row.retention_policy,
        attribution: row.attribution, allowed_operations: row.allowed_operations,
        permitted_domains: row.permitted_domains,
      }) !== "permitted") continue;
      const destinations = await db.selectFrom("application_destination")
        .select(["url", "domain", "last_checked_at"]).where("job_listing_id", "=", row.id)
        .where("check_status", "=", "valid").where("suppressed_at", "is", null)
        .where("last_checked_at", ">", new Date(Date.now() - FRESH_HOURS * 60 * 60 * 1000))
        .where("last_checked_at", "<=", new Date())
        .orderBy("id", "asc").execute();
      const domains = row.permitted_domains.split(",").map((domain) => domain.trim());
      const destination = destinations.filter((entry) => domains.includes(entry.domain) &&
        (row.source_key !== "france-travail" || franceTravailListingUrl(entry.url, row.source_listing_id) !== null))
        .map((entry) => ({ ...entry, safeUrl: publicDestination(entry.url, entry.domain) }))
        .find((entry) => entry.safeUrl !== null);
      if (!destination?.safeUrl || !destination.last_checked_at) continue;
      const original = object(row.original_values);
      const normalized = object(row.normalized_values);
      const details = listingDetailsSchema.safeParse(original.details);
      const location = await db.selectFrom("location_claim").select(["precision", "latitude", "longitude", "original_evidence", "reference_version", "transformation_version"])
        .where("job_listing_id", "=", row.id).orderBy("ordinal", "asc").executeTakeFirst();
      const evidence = object(location?.original_evidence);
      const metadata = object(row.normalization_metadata);
      const safeMetadata = Object.fromEntries(Object.entries(metadata)
        .filter(([key]) => ["title", "description", "employerName", "publishedAt", "updatedAt", "expiresAt",
          "originalUrl", "applicationUrls", "contractCode", "occupationCodes", "workLocationMode",
          "location.label", "location.communeCode", "location.postalCode", "location.coordinates",
          "location.precision", "upstreamPublisher", ...listingDetailsSchema.shape.sections.element.shape.key.options.map((section) => `details.${section}`)].includes(key))
        .map(([key, value]) => {
          const fields = object(value);
          return [key, Object.fromEntries(["version", "status", "timezone", "code", "mapping", "transformation"]
            .filter((field) => typeof fields[field] === "string").map((field) => [field, fields[field]]))];
        }));
      const localCorrections=await activeLocalCorrections(db,row.id);
      const sourceDates=Object.fromEntries(["publishedAt","updatedAt","expiresAt"].map(field=>{
        const record=object(metadata[field]);const raw=text(original[field]);
        return [field,{original:raw,utc:field==="publishedAt"?timestamp(row.published_at):text(normalized[field]),
          timezone:text(record.timezone),status:text(record.status)??"missing_from_source"}];
      }));
      let originalUrl:string|null=null;
      try {const raw=text(original.originalUrl);if(raw){const hostname=new URL(raw).hostname;
        if(domains.includes(hostname)&&(row.source_key!=="france-travail"||franceTravailListingUrl(raw,row.source_listing_id)))originalUrl=publicDestination(raw,hostname);}}
      catch { /* Invalid Source URL evidence never becomes a link. */ }
      listings.push({ id: row.id, source: { key: row.source_key, name: row.display_name,
        attribution: row.attribution, termsVersion: row.terms_version, license: sourceLicense(row.source_key) },
      upstreamPublisher: row.upstream_publisher_name ? { name: row.upstream_publisher_name,
        listingId: row.upstream_listing_id } : null,
      lifecycle: "available", title: text(original.title) ?? "", description: text(original.description),
      employerName: text(original.employerName), publishedAt: timestamp(row.published_at),
      updatedAt: text(normalized.updatedAt), details: details.success ? details.data : null,
      lastObservedAt: row.last_observed_at.toISOString(), destinationCheckedAt: destination.last_checked_at.toISOString(),
      transformationVersion: row.transformation_version, normalizationMetadata: safeMetadata,
      normalized: { workLocationMode: text(normalized.workLocationMode), contractCode: text(original.contractCode),
        occupationCodes: Array.isArray(original.occupationCodes) ? original.occupationCodes.filter((v): v is string => typeof v === "string") : [] },
      location: location ? { label: text(evidence.label), communeCode: text(evidence.communeCode),
        postalCode: text(evidence.postalCode), latitude: location.latitude, longitude: location.longitude,
        precision: location.precision, referenceVersion: location.reference_version, transformationVersion: location.transformation_version,
        sourceCoordinates: { latitude: typeof evidence.latitude === "number" && Number.isFinite(evidence.latitude) ? evidence.latitude : null,
          longitude: typeof evidence.longitude === "number" && Number.isFinite(evidence.longitude) ? evidence.longitude : null,
          precision: text(evidence.precision) } } : null,
      originalUrl,sourceDates,localCorrections,
      sourceListingId: row.source_listing_id,
      applicationDestination: { url: destination.safeUrl, domain: destination.domain } });
    }
    return listings.length ? { id, listings } : null;
  },
};
};
export type Catalog = ReturnType<typeof createCatalog>;
