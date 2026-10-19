import { createHash } from "node:crypto";
import { sql, type Kysely, type RawBuilder } from "kysely";
import type { DatabaseSchema } from "../../server/database.js";
import { catalogVisibleListing, readCatalogPublicationScope } from "../catalog/read-catalog.js";
import { createSearchCache } from "./search-cache.js";
import {
  searchRequestSchema,
  SEARCH_SECTIONS,
  type SearchCard,
  type SearchRequest,
  type SearchResponse,
  type SearchSection,
} from "./types.js";
export * from "./types.js";

type Cursor = {
  fingerprint: string;
  generation: string;
  version: string;
  cutoff: string;
  section: SearchSection;
  last: [number, number, number, number, string] | null;
};
const cursorSchema = searchRequestSchema.pick({ section: true });
const decodeCursor = (value: string): Cursor => {
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (
      !parsed ||
      Object.keys(parsed).sort().join(",") !==
        "cutoff,fingerprint,generation,last,section,version" ||
      !/^[a-f0-9]{64}$/.test(parsed.fingerprint) ||
      !/^\d+$/.test(parsed.generation) ||
      typeof parsed.version !== "string" ||
      !cursorSchema.safeParse({ section: parsed.section }).success ||
      !parsed.section ||
      typeof parsed.cutoff !== "string" ||
      new Date(parsed.cutoff).toISOString() !== parsed.cutoff ||
      Date.parse(parsed.cutoff) > Date.now() ||
      Date.now() - Date.parse(parsed.cutoff) > 15 * 60 * 1000 ||
      (parsed.last !== null &&
        (!Array.isArray(parsed.last) ||
          parsed.last.length !== 5 ||
          !parsed.last
            .slice(0, 4)
            .every(
              (part: unknown) =>
                typeof part === "number" && Number.isFinite(part),
            ) ||
          typeof parsed.last[4] !== "string" ||
          !/^[0-9a-f-]{36}$/.test(parsed.last[4])))
    )
      throw new Error();
    return parsed as Cursor;
  } catch {
    throw new RangeError("Invalid or expired search cursor");
  }
};
const encodeCursor = (cursor: Cursor): string =>
  Buffer.from(JSON.stringify(cursor)).toString("base64url");
const timestamp = (value: Date | string | null): string | null =>
  value === null ? null : new Date(value).toISOString();
type RankedRow = {
  id: string;
  listing_id: string;
  original_values: Record<string, unknown>;
  published_at: Date | null;
  updated_at: Date | null;
  source_key: string;
  display_name: string;
  upstream_publisher_name: string|null;
  upstream_listing_id: string|null;
  locally_corrected: boolean;
  members: number;
  sources: number;
  qualifying_members: number;
  destination_checked_at: Date;
  label: string | null;
  precision: string | null;
  latitude: number | null;
  longitude: number | null;
  distance: number | null;
  tier: number;
  k1: number;
  k2: number;
  k3: number;
  k4: number;
};
type CardFacts = Pick<RankedRow, "listing_id" | "original_values" | "locally_corrected" | "members" | "sources" | "destination_checked_at" | "display_name" | "upstream_publisher_name" | "upstream_listing_id" | "latitude" | "longitude" | "label">;
type CandidateRow = Omit<RankedRow, keyof CardFacts> & { listing_id: string; location_id: string | null };

export const createSearch = (
  database: Kysely<DatabaseSchema>,
  options: { includeFixture?: boolean } = {},
) => {
  const cache = createSearchCache();
  return ({
  async rebuild(): Promise<void> {
    await sql`select search_rebuild_projection()`.execute(database);
  },
  async categories(): Promise<
    { code: string; label: string; parentCode: string | null }[]
  > {
    const result = await sql<{
      code: string;
      label: string;
      parentCode: string | null;
    }>`select code,label,parent_code as "parentCode" from occupation_reference order by code`.execute(
      database,
    );
    return result.rows;
  },
  async search(untrusted: SearchRequest): Promise<SearchResponse> {
    const validation = searchRequestSchema.safeParse(untrusted);
    if (!validation.success) throw new RangeError("Invalid search request");
    const input = validation.data;
    if (input.sort === "nearest" && !input.anchor)
      throw new RangeError("Nearest requires a Search Anchor");
    if (input.radiusKm && !input.anchor)
      throw new RangeError("Radius requires a Search Anchor");
    if (input.sources?.includes("fixture") && !options.includeFixture)
      throw new RangeError("Invalid search Source");
    return database
      .transaction()
      .setIsolationLevel("repeatable read")
      .execute(async (db) => {
          // Interactive queries must not spend their deadline compiling LLVM
          // code or repeatedly spilling small joins to disk. Both settings are
          // transaction-local; other application/maintenance work is unchanged.
          await sql`set local jit=off; set local work_mem='128MB'`.execute(db);
        const state = (
          await sql<{
            version: string;
            generation: string;
          }>`select version,generation::text from search_projection_state where singleton`.execute(
            db,
          )
        ).rows[0];
        if (!state) throw new Error("Search projection unavailable");
        const query = (
          await sql<{
            text: string;
            meaningful: boolean;
          }>`select search_normalize(${input.text ?? ""}) as text,
        numnode(plainto_tsquery('french',search_normalize(${input.text ?? ""})))>0 as meaningful`.execute(
            db,
          )
        ).rows[0];
        const hasFacet =
          [
            input.categories,
            input.contracts,
            input.workLocationModes,
            input.sources,
          ].some((values) => !!values?.length) || input.ageDays !== undefined;
        if (!query.meaningful && !input.anchor && !hasFacet)
          throw new RangeError(
            "Search requires meaningful text, location, category, or filter",
          );
        const categories = [...new Set(input.categories ?? [])].sort();
        const concreteCategories = categories.filter(
          (code) => code !== "unspecified",
        );
          let descendantCategories: string[] = [];
        if (concreteCategories.length) {
          const count = (
            await sql<{
              count: number;
            }>`select count(*)::integer as count from occupation_reference where code=any(${concreteCategories}::text[])`.execute(
              db,
            )
          ).rows[0].count;
          if (count !== concreteCategories.length)
            throw new RangeError("Unknown Occupation Category");
            descendantCategories = (await sql<{ code: string }>`select distinct descendant_code as code
              from occupation_ancestor where ancestor_code=any(${concreteCategories}::text[])`.execute(db)).rows.map(row => row.code);
        }
        let anchor: SearchResponse["anchor"] = null;
        if (input.anchor?.kind === "map")
          anchor = {
            ...input.anchor,
            referenceVersion: null,
            pointMethod: "explicit-map-center",
          };
        if (input.anchor?.kind === "commune") {
          const row = (
            await sql<{
              latitude: number;
              longitude: number;
              reference_version: string;
              point_method: string;
            }>`
          select c.latitude,c.longitude,c.reference_version,c.point_method from geography_commune c
          where c.code=${input.anchor.communeCode} and exists (select 1 from geography_postal p
            where p.postal_code=${input.anchor.postalCode} and (p.commune_code=c.code or p.commune_code in
              (select child.code from geography_commune child where child.parent_code=c.code)))`.execute(
              db,
            )
          ).rows[0];
          if (!row || row.latitude === null || row.longitude === null)
            throw new RangeError("Unknown commune/postal Search Anchor");
          anchor = {
            ...input.anchor,
            latitude: row.latitude,
            longitude: row.longitude,
            referenceVersion: row.reference_version,
            pointMethod: row.point_method,
          };
        }
        const sort =
          input.sort ??
          (query.meaningful ? "best-match" : anchor ? "nearest" : "newest");
        const canonical = {
          text: query.text,
          anchor: input.anchor ?? null,
          radiusKm: anchor ? (input.radiusKm ?? 10) : null,
          categories,
          contracts: [...new Set(input.contracts ?? [])].sort(),
          workLocationModes: [...new Set(input.workLocationModes ?? [])].sort(),
          ageDays: input.ageDays ?? null,
          sources: [...new Set(input.sources ?? [])].sort(),
          sort,
        };
        const fingerprint = createHash("sha256")
          .update(JSON.stringify(canonical))
          .digest("hex");
        const cursor = input.cursor ? decodeCursor(input.cursor) : null;
        if (
          cursor &&
          (cursor.fingerprint !== fingerprint ||
            cursor.generation !== state.generation ||
            cursor.version !== state.version ||
            input.section !== cursor.section)
        )
          throw new RangeError("Search changed; restart pagination");
        const cutoff = cursor?.cutoff ?? new Date().toISOString();
          const publication = await readCatalogPublicationScope(db, options.includeFixture, input.sources);
        const revision = `${state.version}/${state.generation}`;
        const cacheKey = JSON.stringify([canonical, input.limit ?? 50, input.section ?? null]);
        const cacheable = !cursor && input.ageDays === undefined;
        if (cacheable) {
          const cached = await cache.read(db, revision, cacheKey);
          if (cached) return cached;
        }
        const clauses: RawBuilder<unknown>[] = [
            catalogVisibleListing(publication),
          sql`not o.suppressed`,
        ];
          const projectionClauses: RawBuilder<unknown>[] = [];
        if (query.meaningful)
            projectionClauses.push(
            sql`p.document @@ plainto_tsquery('french',${query.text})`,
          );
          if (categories.length)
            projectionClauses.push(sql`(p.occupation_codes && ${descendantCategories}::text[] or (${categories.includes("unspecified")} and
          not exists(select 1 from occupation_reference r where r.code=any(p.occupation_codes))))`);
        if (input.contracts?.length)
            projectionClauses.push(sql`p.contract_group=any(${input.contracts}::text[])`);
        if (input.workLocationModes?.length)
            projectionClauses.push(
            sql`p.work_location_mode=any(${input.workLocationModes}::text[])`,
          );
        if (input.sources?.length)
          clauses.push(sql`j.source_key=any(${input.sources}::text[])`);
        if (input.ageDays !== undefined)
          clauses.push(
            sql`j.published_at between ${cutoff}::timestamptz-${input.ageDays}*interval '1 day' and ${cutoff}::timestamptz`,
          );
        const point = anchor
          ? sql`ST_SetSRID(ST_MakePoint(${anchor.longitude},${anchor.latitude}),4326)::geography`
          : sql`null::geography`;
        const tier = query.meaningful
          ? sql`case when strpos(' '||p.title||' ',' '||${query.text}||' ')>0 or
        strpos(' '||p.occupation_text||' ',' '||${query.text}||' ')>0 then 3
        when p.heading_document @@ plainto_tsquery('french',${query.text}) then 2 else 1 end`
          : sql`0`;
          const preciseLocation = sql`l.precision in ('point','address','street','locality','commune') and l.point_geography is not null`;
          const inRadius = anchor ? sql`case when ${preciseLocation} then ST_DWithin(l.point_geography,${point},${(input.radiusKm ?? 10) * 1000}) else false end` : sql`true`;
          if (anchor) clauses.push(sql`(p.work_location_mode='fully-remote'
            or not exists(select 1 from location_claim l where l.job_listing_id=j.id and ${preciseLocation})
            or j.id in (select l.job_listing_id from location_claim l where ${preciseLocation}
              and ST_DWithin(l.point_geography,${point},${(input.radiusKm ?? 10) * 1000})))`);
          const qualified = sql`with filtered_projection as ${query.meaningful || categories.length ? sql`materialized` : sql`not materialized`} (
            select p.listing_id,p.work_location_mode,p.updated_at,p.source_text_complete
              ${query.meaningful ? sql`,p.title,p.occupation_text,p.heading_document` : sql``}
            from listing_search_projection p where ${projectionClauses.length ? sql.join(projectionClauses, sql` and `) : sql`true`}
          ), preferred_locations as materialized (
            select distinct on (l.job_listing_id) l.job_listing_id,l.id as location_id,l.precision,
              (${preciseLocation}) as precise,
              ${anchor ? sql`case when ${preciseLocation} then ST_Distance(l.point_geography,${point}) else null end` : sql`null::double precision`} as distance,
              ${inRadius} as in_radius
            from location_claim l join filtered_projection p on p.listing_id=l.job_listing_id
            order by l.job_listing_id,(${preciseLocation}) desc,
              ${anchor ? sql`case when ${preciseLocation} then ST_Distance(l.point_geography,${point}) else l.ordinal::double precision end` : sql`l.ordinal::double precision`},l.ordinal
          ), matches as (
          select o.id,j.id as listing_id,
          j.published_at,p.updated_at,j.source_key,
            p.work_location_mode,${tier} as tier,loc.location_id,loc.precision,
          loc.distance,loc.in_radius,
          -- A publisher name alone does not prove ownership of an arbitrary
          -- application domain. Only the maintained France Travail job URL
          -- contract currently supplies positive direct-publisher evidence.
            (p.source_text_complete
            and j.published_at is not null and p.updated_at is not null) as complete_source_listing,
          case when p.work_location_mode='fully-remote' then 'remote'
            when loc.precise then 'local' else 'broad' end as section,
            coalesce(o.earliest_published_at,(select min(current.published_at) from job_listing current join opportunity_membership all_members
              on all_members.job_listing_id=current.id where all_members.opportunity_id=o.id and current.lifecycle='available'),'0001-01-01'::timestamptz) as recency
        from opportunity_membership m join employment_opportunity o on o.id=m.opportunity_id
          join job_listing j on j.id=m.job_listing_id join filtered_projection p on p.listing_id=j.id
            left join preferred_locations loc on loc.job_listing_id=j.id
          where ${sql.join(clauses, sql` and `)}
      ), qualifying as (select * from matches where work_location_mode='fully-remote' or not ${!!anchor} or
        in_radius or section='broad'), counted as (
        select *, count(*) over(partition by id)::integer as qualifying_members from qualifying
      ), chosen as (
        select *,
          row_number() over(partition by id order by
            case when qualifying_members>1 then (select search_normalize(primary_evidence.upstream_publisher_name)='france travail' and exists (
              select 1 from application_destination direct where direct.job_listing_id=counted.listing_id
                and direct.check_status='valid' and direct.suppressed_at is null and direct.last_checked_at>now()-interval '24 hours' and direct.last_checked_at<=now()
                and direct.domain='candidat.francetravail.fr'
                and direct.domain=any(regexp_split_to_array(publisher.permitted_domains, '\\s*,\\s*'))
                and primary_evidence.upstream_listing_id ~ '^[A-Za-z0-9]+$'
                and direct.url='https://candidat.francetravail.fr/offres/recherche/detail/'||primary_evidence.upstream_listing_id
            ) from job_listing primary_evidence join source_registry publisher on publisher.source_key=primary_evidence.source_key
              where primary_evidence.id=counted.listing_id) else false end desc nulls last,complete_source_listing desc,
            updated_at desc nulls last,listing_id) as choice from counted
      ), cards as (select id,listing_id,published_at,updated_at,source_key,tier,location_id,
        precision,distance,qualifying_members,section,recency from chosen where choice=1)`;
          const distance = sql`coalesce(distance+case when precision='commune' then 25 else 0 end,1000000000)`;
          const recency = sql`-extract(epoch from recency)::double precision`;
          const relevance = sql`-tier::double precision`;
          const zero = sql`0::double precision`;
          const localKeys = sort === "newest" ? [recency, relevance, distance, zero]
            : sort === "nearest" ? [sql`coalesce(distance,1000000000)`, relevance,
              sql`case when precision='commune' then 25::double precision else 0::double precision end`, recency]
            : [relevance, distance, recency, zero];
          const keys = localKeys.map((key, index) => sql`case when section='local' then ${key}
            else ${[relevance, recency, zero, zero][index]} end`);
          const last = cursor?.last;
          // Qualify/group once for all three sections. Full Source text and private
          // display values are hydrated only for the final bounded set of cards.
          const totals = (await sql<{ section: SearchSection; total: number; page: CandidateRow[] }>`
            ${qualified}, totals as (select section,count(*)::integer as total from cards group by section),
            ranked as (select *,${keys[0]} as k1,${keys[1]} as k2,${keys[2]} as k3,${keys[3]} as k4 from cards)
            select totals.section,totals.total,coalesce((select jsonb_agg(page order by page.k1,page.k2,page.k3,page.k4,page.id)
              from (select * from ranked where ranked.section=totals.section
                and ${last ? sql`(k1,k2,k3,k4,id)>(${last[0]},${last[1]},${last[2]},${last[3]},${last[4]}::uuid)` : sql`true`}
                order by k1,k2,k3,k4,id limit ${(input.limit ?? 50) + 1}) page),'[]'::jsonb) as page
            from totals`.execute(db)).rows;
        const response: SearchResponse = {
          queryFingerprint: fingerprint,
          cutoff,
          projectionVersion: state.version,
          anchor,
          sort,
          sections: {
            local: { items: [], total: 0, nextCursor: null },
            remote: { items: [], total: 0, nextCursor: null },
            broad: { items: [], total: 0, nextCursor: null },
          },
          suggestions: [],
        };
        for (const total of totals)
          response.sections[total.section].total = total.total;
        let budget = input.limit ?? 50;
        for (const section of SEARCH_SECTIONS) {
          if (input.section && input.section !== section) continue;
          const limit = input.section ? (input.limit ?? 50) : budget;
            const page = totals.find(total => total.section === section)?.page ?? [];
            const candidates = page.slice(0, limit);
            const facts = candidates.length ? (await sql<CardFacts>`select j.id as listing_id,
              s.display_name,j.upstream_publisher_name,j.upstream_listing_id,
              loc.original_evidence->>'label' as label,
              case when loc.precision in ('point','address','street','locality','commune') and loc.point_geography is not null then loc.latitude else null end as latitude,
              case when loc.precision in ('point','address','street','locality','commune') and loc.point_geography is not null then loc.longitude else null end as longitude,
              j.original_values || catalog_local_values(j.id) as original_values,
              catalog_local_values(j.id)<>'{}'::jsonb as locally_corrected,
              (select count(*)::integer from opportunity_membership all_members where all_members.opportunity_id=m.opportunity_id) as members,
              (select count(distinct current.source_key)::integer from opportunity_membership all_members join job_listing current
                on current.id=all_members.job_listing_id where all_members.opportunity_id=m.opportunity_id and current.lifecycle='available') as sources,
              (select max(last_checked_at) from application_destination where job_listing_id=j.id and check_status='valid' and suppressed_at is null
                and last_checked_at>now()-interval '24 hours' and last_checked_at<=now()
                and domain=any(regexp_split_to_array(s.permitted_domains, '\\s*,\\s*'))
                and url like 'https://' || domain || '/%' and url !~ '[[:space:]\\\\@?#]'
                and (j.source_key<>'france-travail' or url='https://candidat.francetravail.fr/offres/recherche/detail/'||j.source_listing_id)) as destination_checked_at
              from job_listing j join source_registry s on s.source_key=j.source_key
                join opportunity_membership m on m.job_listing_id=j.id
                left join location_claim loc on loc.job_listing_id=j.id and loc.id=any(${candidates.flatMap(row => row.location_id ? [row.location_id] : [])}::uuid[])
              where j.id=any(${candidates.map(row => row.listing_id)}::uuid[])`.execute(db)).rows : [];
            const byId = new Map(facts.map(row => [row.listing_id, row]));
            const visible: RankedRow[] = candidates.map(row => {
              const values = byId.get(row.listing_id);
              if (!values) throw new Error("Search card evidence unavailable");
              return { ...row, ...values };
            });
          response.sections[section].items = visible.map((row) => {
            const reasons: string[] = [];
            if (query.meaningful)
              reasons.push(
                row.tier === 3
                  ? "Exact title or occupation phrase"
                  : row.tier === 2
                    ? "All terms in title or occupation"
                    : "All terms across searchable fields",
              );
            if (section === "remote") reasons.push("Explicitly fully remote");
            if (section === "broad")
              reasons.push("Location too broad for a precise radius");
            if (row.precision === "commune" && section === "local")
              reasons.push(
                sort === "nearest"
                  ? "Commune approximation; tie-break after distance and relevance"
                  : "Commune approximation; 25 m ordering penalty after relevance",
              );
            if (row.distance !== null && section === "local")
              reasons.push("Distance from selected Search Anchor");
            reasons.push("Earliest known publication within opportunity");
            if(row.locally_corrected)reasons.push("Private owner correction; Source originals remain in detail");
            return {
              id: row.id,
              listingId: row.listing_id,
              title: String(row.original_values.title ?? ""),
              employerName:
                typeof row.original_values.employerName === "string"
                  ? row.original_values.employerName
                  : null,
              publishedAt: timestamp(row.published_at),
              updatedAt: timestamp(row.updated_at),
              source: { key: row.source_key, name: row.display_name },
              upstreamPublisher: row.upstream_publisher_name?{name:row.upstream_publisher_name,listingId:row.upstream_listing_id}:null,
              locallyCorrected: row.locally_corrected,
              memberCount: row.members,
              sourceCount: row.sources,
              qualifyingMemberCount: row.qualifying_members,
              destinationCheckedAt: timestamp(row.destination_checked_at)!,
              location: row.precision
                ? {
                    label: row.label,
                    precision: row.precision,
                    latitude: row.latitude,
                    longitude: row.longitude,
                    distanceMeters: row.distance,
                  }
                : null,
              rankingReasons: reasons,
            };
          });
          budget -= visible.length;
          if (page.length > limit) {
            const row = visible.at(-1);
            response.sections[section].nextCursor = encodeCursor({
              fingerprint,
              generation: state.generation,
              version: state.version,
              cutoff,
              section,
              last: row ? [row.k1, row.k2, row.k3, row.k4, row.id] : null,
            });
          }
        }
        if (query.meaningful && totals.length === 0) {
          response.suggestions = (
            await sql<{ label: string }>`select label from occupation_reference
          where similarity(search_normalize(label),${query.text})>=0.2 order by similarity(search_normalize(label),${query.text}) desc,code limit 3`.execute(
              db,
            )
          ).rows.map((row) => row.label);
        }
        if (cacheable) cache.write(revision, cacheKey, response);
        return response;
      });
  },
  });
};
