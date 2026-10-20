import { createHash, randomUUID } from "node:crypto";
import { sql, type Kysely, type Transaction } from "kysely";
import type { DatabaseSchema } from "../../server/database.js";
import { publicDestination } from "../catalog/read-catalog.js";

type Tx = Transaction<DatabaseSchema>;
type Listing = {
  id: string;
  source_key: string;
  source_listing_id: string;
  upstream_publisher_name: string | null;
  upstream_listing_id: string | null;
  original_values: unknown;
  lifecycle: string;
  published_at: Date | null;
  opportunity_id: string;
  permitted_domains: string;
  created_at: Date;
  earliest_published_at: Date | null;
  suppressed: boolean;
  grouping_evidence: unknown;
};
type GroupingResult = {
  opportunities: number;
  moved: number;
  automaticMerges: number;
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const normalize = (value: unknown): string =>
  typeof value === "string"
    ? value
        .normalize("NFKD")
        .replace(/\p{M}/gu, "")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim()
    : "";
const pairKey = (a: string, b: string): string => [a, b].sort().join(":");
const publisher = (name: string): string =>
  normalize(name) === "france travail" ? "france-travail" : normalize(name);
function identities(row: Listing): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>();
  if (row.source_key === "france-travail")
    result.set("france-travail", new Set([row.source_listing_id]));
  if (row.upstream_publisher_name?.trim() && row.upstream_listing_id?.trim()) {
    const key = publisher(row.upstream_publisher_name);
    if (!key) return result;
    const known = result.get(key) ?? new Set<string>();
    known.add(row.upstream_listing_id);
    result.set(key, known);
  }
  return result;
}
function canonicalJobUrl(row: Listing): string | null {
  const original = object(row.original_values),
    raw = original.originalUrl;
  if (typeof raw !== "string") return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (
    !row.permitted_domains
      .split(",")
      .map((domain) => domain.trim())
      .includes(parsed.hostname) ||
    publicDestination(raw, parsed.hostname) === null
  )
    return null;
  if (
    parsed.hostname === "candidat.francetravail.fr" &&
    /^\/offres\/recherche\/detail\/[A-Za-z0-9]+$/.test(parsed.pathname)
  )
    return raw;
  // Explicit offline fixture contract, never inferred from arbitrary employer URLs.
  if (
    row.source_key === "fixture" &&
    parsed.hostname === "jobs.example.org" &&
    /^\/listing\/[a-z0-9-]+$/.test(parsed.pathname)
  )
    return raw;
  return null;
}
function agreement(row: Listing): string | null {
  const values = object(row.original_values),
    location = object(values.location);
  const title = normalize(values.title),
    employer = normalize(values.employerName);
  const place =
    typeof location.communeCode === "string" && location.communeCode.trim()
      ? `commune:${location.communeCode}`
      : typeof location.latitude === "number" &&
          typeof location.longitude === "number" &&
          ["point", "address", "street", "locality", "commune"].includes(
            String(location.precision),
          )
        ? `point:${location.latitude},${location.longitude}`
        : null;
  return title && employer && place
    ? JSON.stringify([title, employer, place])
    : null;
}
function contract(row: Listing): string {
  return normalize(object(row.original_values).contractCode);
}
type AutomaticEdge = {
  listingIds: [string, string];
  kind: "url" | "upstream";
  identity: string;
  agreementHash?: string;
  contractHashes?: [string, string];
};
const digest = (value: string): string =>
  createHash("sha256").update(value).digest("hex");
function readEdges(value: unknown): AutomaticEdge[] {
  const edges = object(value).automaticEdges;
  if (!Array.isArray(edges)) return [];
  return edges.flatMap<AutomaticEdge>((value) => {
    const edge = object(value),
      pair = overridePair(value);
    if (
      !pair ||
      !Array.isArray(edge.listingIds) ||
      edge.listingIds[0] !== pair[0] ||
      typeof edge.identity !== "string" ||
      edge.identity.length > 2048
    )
      return [];
    if (edge.kind === "upstream") {
      try {
        const key = JSON.parse(edge.identity);
        if (
          !Array.isArray(key) ||
          key.length !== 2 ||
          !key.every((item) => typeof item === "string" && item.length > 0)
        )
          return [];
      } catch {
        return [];
      }
      return [
        {
          listingIds: pair,
          kind: "upstream" as const,
          identity: edge.identity,
        },
      ];
    }
    if (
      edge.kind !== "url" ||
      typeof edge.agreementHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(edge.agreementHash) ||
      !Array.isArray(edge.contractHashes) ||
      edge.contractHashes.length !== 2 ||
      !edge.contractHashes.every(
        (hash) => typeof hash === "string" && /^[a-f0-9]{64}$/.test(hash),
      )
    )
      return [];
    return [
      {
        listingIds: pair,
        kind: "url" as const,
        identity: edge.identity,
        agreementHash: edge.agreementHash,
        contractHashes: edge.contractHashes as [string, string],
      },
    ];
  });
}
function matchesEdge(row: Listing, edge: AutomaticEdge): boolean {
  if (row.lifecycle === "withdrawn" && row.original_values === null)
    return true;
  if (edge.kind === "upstream") {
    const [name, id] = JSON.parse(edge.identity) as [string, string];
    return identities(row).get(name)?.has(id) ?? false;
  }
  const fields = agreement(row);
  return (
    canonicalJobUrl(row) === edge.identity &&
    fields !== null &&
    digest(fields) === edge.agreementHash &&
    digest(contract(row)) ===
      edge.contractHashes![edge.listingIds.indexOf(row.id)]
  );
}
function overridePair(value: unknown): [string, string] | null {
  const ids = object(value).listingIds;
  return Array.isArray(ids) &&
    ids.length === 2 &&
    ids.every((id) => typeof id === "string" && uuid.test(id)) &&
    ids[0] !== ids[1]
    ? ([String(ids[0]), String(ids[1])].sort() as [string, string])
    : null;
}
export async function lockGrouping(tx: Tx): Promise<void> {
  const maintenance=await sql<{locked:boolean}>`select pg_try_advisory_xact_lock_shared(736279,0) as locked`.execute(tx);
  if(!maintenance.rows[0]?.locked)throw new Error("Source busy");
  await sql`select pg_advisory_xact_lock(73129,33)`.execute(tx);
}

/** Recompute components from evidence and durable pair overrides, preserving historical opportunity identity. */
export async function reconcileGrouping(
  tx: Tx,
  at: Date,
): Promise<GroupingResult> {
  await lockGrouping(tx);
  await sql`select refresh_owner_pair_identities()`.execute(tx);
  const rows = (
    await sql<Listing>`select j.id,j.source_key,j.source_listing_id,j.upstream_publisher_name,j.upstream_listing_id,
      j.lifecycle,j.published_at,case when j.original_values is null then null else jsonb_build_object(
        'title',j.original_values->'title','employerName',j.original_values->'employerName',
        'contractCode',j.original_values->'contractCode','originalUrl',j.original_values->'originalUrl',
        'location',jsonb_build_object('communeCode',j.original_values #> '{location,communeCode}',
          'latitude',j.original_values #> '{location,latitude}','longitude',j.original_values #> '{location,longitude}',
          'precision',j.original_values #> '{location,precision}')) end as original_values,
      m.opportunity_id,o.created_at,o.earliest_published_at,o.suppressed,
      jsonb_build_object('anchorListingId',o.grouping_evidence->'anchorListingId',
        'automaticEdges',o.grouping_evidence->'automaticEdges') as grouping_evidence,s.permitted_domains
    from job_listing j join opportunity_membership m on m.job_listing_id=j.id join employment_opportunity o on o.id=m.opportunity_id
      join source_registry s on s.source_key=j.source_key order by j.id`.execute(
      tx,
    )
  ).rows;
  // PostgreSQL returns a fresh string per row. Share repeated small labels for
  // this reconciliation, without retaining arbitrary publisher/code dictionaries.
  const labels = new Map<string, string>();
  const shared = (value: string): string => {
    const known = labels.get(value);
    if (known !== undefined) return known;
    if (labels.size < 128) labels.set(value, value);
    return value;
  };
  for (const row of rows) {
    row.source_key = shared(row.source_key);
    row.permitted_domains = shared(row.permitted_domains);
    row.lifecycle = shared(row.lifecycle);
    if (row.upstream_publisher_name !== null) row.upstream_publisher_name = shared(row.upstream_publisher_name);
    const values = object(row.original_values), location = object(values.location);
    if (typeof values.contractCode === "string") values.contractCode = shared(values.contractCode);
    if (typeof location.communeCode === "string") location.communeCode = shared(location.communeCode);
    if (typeof location.precision === "string") location.precision = shared(location.precision);
  }
  const overrides = await tx
    .selectFrom("local_override")
    .selectAll()
    .where("cleared_at", "is", null)
    .where("kind", "in", ["merge", "keep-separate", "hide"])
    .orderBy("created_at", "asc")
    .orderBy("id", "asc")
    .execute();
  const byId = new Map(rows.map((row) => [row.id, row]));
  const parents = new Map(rows.map((row) => [row.id, row.id]));
  type ComponentValues = string | Set<string>;
  const componentSize = (values: ComponentValues) => typeof values === "string" ? (values ? 1 : 0) : values.size;
  const componentArray = (values: ComponentValues): string[] => typeof values === "string" ? (values ? [values] : []) : [...values];
  const members = new Map<string, ComponentValues>();
  for (const row of rows) members.set(row.id, row.id);
  const componentIdentities = new Map(
    rows.map((row) => [row.id, identities(row)]),
  );
  // Singleton components need no Set allocation. Promote on their first merge.
  const componentContracts = new Map<string, ComponentValues>();
  for (const row of rows) {
    const value = contract(row);
    componentContracts.set(row.id, value);
  }
  const forbidden = new Map<string, Set<string>>();
  for (const override of overrides)
    if (override.kind === "keep-separate") {
      const pair = overridePair(override.value);
      if (!pair) continue;
      for (const [left, right] of [pair, [pair[1], pair[0]]]) {
        const set = forbidden.get(left) ?? new Set<string>();
        set.add(right);
        forbidden.set(left, set);
      }
    }
  const find = (id: string): string => {
    let root = id;
    while (parents.get(root) !== root) root = parents.get(root)!;
    while (id !== root) {
      const next = parents.get(id)!;
      parents.set(id, root);
      id = next;
    }
    return root;
  };
  let automaticMerges = 0;
  const union = (
    left: string,
    right: string,
    manual: boolean,
    urlEvidence = false,
  ): boolean => {
    if (!byId.has(left) || !byId.has(right)) return false;
    let a = find(left),
      b = find(right);
    if (a === b) return false;
    let small = members.get(a)!,
      large = members.get(b)!;
    if (componentSize(small) > componentSize(large)) {
      [a, b] = [b, a];
      [small, large] = [large, small];
    }
    for (const id of componentArray(small))
      for (const denied of forbidden.get(id) ?? [])
        if (typeof large === "string" ? large === denied : large.has(denied)) return false;
    if (!manual) {
      const aContracts = componentContracts.get(a)!,
        bContracts = componentContracts.get(b)!;
      if (
        urlEvidence &&
        componentSize(aContracts) &&
        componentSize(bContracts) &&
        new Set([...componentArray(aContracts), ...componentArray(bContracts)]).size > 1
      )
        return false;
      for (const [name, ids] of componentIdentities.get(a)!) {
        const other = componentIdentities.get(b)!.get(name);
        if (other && new Set([...ids, ...other]).size > 1) return false;
      }
    }
    parents.set(a, b);
    const mergedMembers = large instanceof Set ? large : new Set([large]);
    for (const id of componentArray(small)) mergedMembers.add(id);
    members.set(b, mergedMembers);
    members.delete(a);
    for (const [name, ids] of componentIdentities.get(a)!) {
      const known = componentIdentities.get(b)!.get(name) ?? new Set<string>();
      for (const id of ids) known.add(id);
      componentIdentities.get(b)!.set(name, known);
    }
    const previousContracts = componentContracts.get(b)!;
    const mergedContracts = previousContracts instanceof Set ? previousContracts : new Set(componentArray(previousContracts));
    for (const value of componentArray(componentContracts.get(a)!)) mergedContracts.add(value);
    componentContracts.set(b, mergedContracts);
    componentContracts.delete(a);
    componentIdentities.delete(a);
    if (!manual) automaticMerges++;
    return true;
  };
  // Manual decisions apply first. A Keep separate decision always blocks transitive joins.
  for (const override of overrides)
    if (override.kind === "merge") {
      const pair = overridePair(override.value);
      if (pair) union(pair[0], pair[1], true);
    }
  const automaticEdges = new Map<string, AutomaticEdge>();
  const retainEdge = (edge: AutomaticEdge) =>
    automaticEdges.set(JSON.stringify(edge), edge);
  // Retained proofs connect body-free tombstones only while every surviving current claim still matches.
  const historical = new Map<string, AutomaticEdge>();
  const readOpportunities = new Set<string>();
  for (const row of rows) {
    if (readOpportunities.has(row.opportunity_id)) continue;
    readOpportunities.add(row.opportunity_id);
    for (const edge of readEdges(row.grouping_evidence))
      historical.set(JSON.stringify(edge), edge);
  }
  const deletedAnchorProofs = new Map<
    string,
    { ids: string[]; url: boolean }
  >();
  for (const edge of historical.values()) {
    const [left, right] = edge.listingIds.map((id) => byId.get(id));
    if (
      (!left && !right) ||
      (left && !matchesEdge(left, edge)) ||
      (right && !matchesEdge(right, edge))
    )
      continue;
    if (left && right) {
      union(left.id, right.id, false, edge.kind === "url");
      if (find(left.id) !== find(right.id)) continue;
    }
    retainEdge(edge);
    if (!left || !right) {
      const missingIndex = left ? 1 : 0;
      const key = JSON.stringify([
        edge.listingIds[missingIndex],
        edge.kind,
        edge.identity,
        edge.agreementHash ?? null,
        edge.contractHashes?.[missingIndex] ?? null,
      ]);
      const proof = deletedAnchorProofs.get(key) ?? {
        ids: [],
        url: edge.kind === "url",
      };
      proof.ids.push((left ?? right)!.id);
      deletedAnchorProofs.set(key, proof);
    }
  }
  // A deleted star center still proves association between its matching surviving endpoints.
  // Route these joins through the same component conflict and Keep separate checks.
  for (const proof of deletedAnchorProofs.values()) {
    const ids = [...new Set(proof.ids)].sort();
    for (const id of ids.slice(1)) union(ids[0], id, false, proof.url);
  }
  const buckets = new Map<string, string[]>();
  const urlBuckets = new Map<string, Listing[]>();
  for (const row of rows) {
    for (const [name, ids] of identities(row))
      for (const id of ids) {
        const key = `identity:${JSON.stringify([name, id])}`;
        const values = buckets.get(key) ?? [];
        values.push(row.id);
        buckets.set(key, values);
      }
    const url = canonicalJobUrl(row),
      fields = agreement(row);
    if (url && fields) {
      const values = urlBuckets.get(url) ?? [];
      values.push(row);
      urlBuckets.set(url, values);
    }
  }
  for (const [url, listings] of urlBuckets) {
    if (
      new Set(listings.map(agreement)).size !== 1 ||
      new Set(listings.map(contract).filter(Boolean)).size > 1
    )
      continue;
    buckets.set(
      `url:${url}`,
      listings.map((row) => row.id),
    );
  }
  for (const [key, ids] of buckets) {
    // A star establishes identity without comparing all pairs in a common bucket.
    const first = ids[0];
    for (const id of ids.slice(1)) {
      if (!union(first, id, false, key.startsWith("url:"))) continue;
      const pair = [first, id].sort() as [string, string];
      const edge: AutomaticEdge = key.startsWith("url:")
        ? {
            listingIds: pair,
            kind: "url",
            identity: key.slice(4),
            agreementHash: digest(agreement(byId.get(first)!)!),
            contractHashes: pair.map((id) =>
              digest(contract(byId.get(id)!)),
            ) as [string, string],
          }
        : { listingIds: pair, kind: "upstream", identity: key.slice(9) };
      retainEdge(edge);
    }
  }
  const components = [...members.values()]
    .map((values) => componentArray(values).sort())
    .sort((a, b) => a[0].localeCompare(b[0]));
  const old = new Map<string, Listing>();
  for (const row of rows) old.set(row.opportunity_id, row);
  const oldMembers = new Map<string, string[]>();
  for (const row of rows) {
    const ids = oldMembers.get(row.opportunity_id) ?? [];
    ids.push(row.id);
    oldMembers.set(row.opportunity_id, ids);
  }
  const anchors = new Map<string, string>();
  for (const [id, row] of old) {
    const existing = object(row.grouping_evidence).anchorListingId;
    const ids = oldMembers.get(id)!;
    anchors.set(
      id,
      typeof existing === "string" && ids.includes(existing)
        ? existing
        : ids[0],
    );
  }
  let moved = 0;
  const groups: {
    id: string;
    created_at: string;
    earliest_published_at: string | null;
    suppressed: boolean;
    grouping_evidence: unknown;
  }[] = [];
  const moves: {
    id: string;
    source_key: string;
    previous_opportunity_id: string;
    opportunity_id: string;
  }[] = [];
  const copiedHides: {
    opportunity_id: string;
    reason: string;
    created_at: string;
    value: unknown;
  }[] = [];
  const hideByOpportunity = new Map<string, (typeof overrides)[number]>();
  for (const override of overrides)
    if (override.kind === "hide" && override.opportunity_id)
      hideByOpportunity.set(override.opportunity_id, override);
  const opportunitiesBySourceIdentity=new Map<string,Set<string>>();
  for(const row of rows){
    const key=JSON.stringify([row.source_key,row.source_listing_id]);
    const ids=opportunitiesBySourceIdentity.get(key)??new Set<string>();ids.add(row.opportunity_id);opportunitiesBySourceIdentity.set(key,ids);
  }
  for(const override of overrides){
    if(override.kind!=="hide"||!override.opportunity_id||!override.value||typeof override.value!=="object")continue;
    const identities=(override.value as Record<string,unknown>).sourceIdentities;if(!Array.isArray(identities))continue;
    for(const identity of identities){
      if(!identity||typeof identity!=="object"||typeof identity.sourceKey!=="string"||typeof identity.sourceListingId!=="string")continue;
      for(const id of opportunitiesBySourceIdentity.get(JSON.stringify([identity.sourceKey,identity.sourceListingId]))??[])
        if(!hideByOpportunity.has(id))hideByOpportunity.set(id,override);
    }
  }
  const reviewedByComponent = new Map<string, [string, string][]>();
  for (const override of overrides)
    if (override.kind === "merge") {
      const pair = overridePair(override.value);
      if (
        !pair ||
        !byId.has(pair[0]) ||
        !byId.has(pair[1]) ||
        find(pair[0]) !== find(pair[1])
      )
        continue;
      const key = find(pair[0]),
        pairs = reviewedByComponent.get(key) ?? [];
      pairs.push(pair);
      reviewedByComponent.set(key, pairs);
    }
  const edgesByComponent = new Map<string, AutomaticEdge[]>();
  for (const edge of automaticEdges.values()) {
    const existingIds = edge.listingIds.filter((id) => byId.has(id));
    if (
      !existingIds.length ||
      existingIds.some((id) => find(id) !== find(existingIds[0]))
    )
      continue;
    const root = find(existingIds[0]);
    const edges = edgesByComponent.get(root) ?? [];
    edges.push(edge);
    edgesByComponent.set(root, edges);
  }
  for (const ids of components) {
    const componentIds = new Set(ids),
      listings = ids.map((id) => byId.get(id)!);
    const oldIds = [...new Set(listings.map((row) => row.opportunity_id))];
    const candidates = oldIds
      .filter((id) => componentIds.has(anchors.get(id)!))
      .sort(
        (a, b) =>
          old.get(a)!.created_at.getTime() - old.get(b)!.created_at.getTime() ||
          a.localeCompare(b),
      );
    const opportunityId = candidates[0] ?? randomUUID();
    const dates = [
      ...listings.map((row) => row.published_at),
      ...oldIds.map((id) => old.get(id)!.earliest_published_at),
    ].filter((value): value is Date => value !== null);
    const earliest = dates.length
      ? new Date(
          dates.reduce(
            (minimum, value) => Math.min(minimum, value.getTime()),
            Infinity,
          ),
        )
      : null;
    const suppressed = oldIds.some((id) => old.get(id)!.suppressed);
    const evidence = {
      version: "group-v1",
      anchorListingId: candidates.length ? anchors.get(opportunityId) : ids[0],
      memberCount: ids.length,
      automaticEdges: edgesByComponent.get(find(ids[0])) ?? [],
      reasons: [
        ...new Set(
          (edgesByComponent.get(find(ids[0])) ?? []).map((edge) =>
            edge.kind === "url"
              ? "approved-job-url-and-hashed-agreement"
              : "explicit-upstream-identity",
          ),
        ),
      ],
      reviewedPairs: reviewedByComponent.get(find(ids[0])) ?? [],
    };
    groups.push({
      id: opportunityId,
      created_at: (candidates.length
        ? old.get(opportunityId)!.created_at
        : at
      ).toISOString(),
      earliest_published_at: earliest?.toISOString() ?? null,
      suppressed,
      grouping_evidence: evidence,
    });
    for (const row of listings)
      if (row.opportunity_id !== opportunityId) {
        moves.push({
          id: row.id,
          source_key: row.source_key,
          previous_opportunity_id: row.opportunity_id,
          opportunity_id: opportunityId,
        });
        moved++;
      }
    if (hideByOpportunity.get(opportunityId)?.opportunity_id!==opportunityId)
      for (const oldId of oldIds) {
        const hide = hideByOpportunity.get(oldId);
        if (hide) {
          copiedHides.push({
            opportunity_id: opportunityId,
            reason: hide.reason,
            created_at: hide.created_at.toISOString(),
            value: hide.value,
          });
          break;
        }
      }
  }
  // Bound each write statement; no per-listing round trips or quadratic candidate comparisons.
  for (let offset = 0; offset < groups.length; offset += 500)
    await sql`
    insert into employment_opportunity(id,created_at,earliest_published_at,suppressed,grouping_evidence)
    select * from jsonb_to_recordset(${JSON.stringify(groups.slice(offset, offset + 500))}::jsonb)
      as item(id uuid,created_at timestamptz,earliest_published_at timestamptz,suppressed boolean,grouping_evidence jsonb)
    on conflict(id) do update set earliest_published_at=excluded.earliest_published_at,suppressed=excluded.suppressed,grouping_evidence=excluded.grouping_evidence
      where (employment_opportunity.earliest_published_at,employment_opportunity.suppressed,employment_opportunity.grouping_evidence)
        is distinct from (excluded.earliest_published_at,excluded.suppressed,excluded.grouping_evidence)`.execute(
      tx,
    );
  for (let offset = 0; offset < moves.length; offset += 500) {
    const batch = JSON.stringify(moves.slice(offset, offset + 500));
    await sql`update opportunity_membership m set opportunity_id=item.opportunity_id
      from jsonb_to_recordset(${batch}::jsonb) as item(id uuid,source_key text,previous_opportunity_id uuid,opportunity_id uuid)
      where m.job_listing_id=item.id`.execute(tx);
    await sql`insert into change_log(source_key,job_listing_id,opportunity_id,run_id,origin,action,created_at)
      select source_key,id,opportunity_id,null,'system_rule',jsonb_build_object('kind','opportunity-member-moved',
        'previousOpportunityId',previous_opportunity_id,'opportunityId',opportunity_id)::text,${at}
      from jsonb_to_recordset(${batch}::jsonb) as item(id uuid,source_key text,previous_opportunity_id uuid,opportunity_id uuid)`.execute(
      tx,
    );
  }
  for (let offset = 0; offset < copiedHides.length; offset += 500)
    await sql`
    insert into local_override(job_listing_id,opportunity_id,kind,value,reason,created_at,cleared_at)
    select null,opportunity_id,'hide',value,reason,created_at,null
    from jsonb_to_recordset(${JSON.stringify(copiedHides.slice(offset, offset + 500))}::jsonb)
      as item(opportunity_id uuid,reason text,created_at timestamptz,value jsonb)`.execute(
      tx,
    );
  return { opportunities: components.length, moved, automaticMerges };
}

export async function reviewPossibleDuplicate(
  database: Kysely<DatabaseSchema>,
  input: {
    leftListingId: string;
    rightListingId: string;
    action: "merge" | "keep-separate";
    reason: string;
  },
): Promise<{
  action: "merge" | "keep-separate";
  leftListingId: string;
  rightListingId: string;
  grouping: GroupingResult;
}> {
  if (
    !uuid.test(input.leftListingId) ||
    !uuid.test(input.rightListingId) ||
    input.leftListingId === input.rightListingId ||
    !["merge", "keep-separate"].includes(input.action) ||
    typeof input.reason !== "string" ||
    input.reason.trim().length === 0 ||
    input.reason.trim().length > 500 ||
    /[\u0000-\u001f\u007f]/.test(input.reason)
  )
    throw new RangeError("Invalid duplicate review");
  const [leftListingId, rightListingId] = [
    input.leftListingId.toLowerCase(),
    input.rightListingId.toLowerCase(),
  ].sort();
  return database.transaction().execute(async (tx) => {
    await lockGrouping(tx);
    const at = new Date();
    const rows = await tx
      .selectFrom("job_listing")
      .select("id")
      .where("id", "in", [leftListingId, rightListingId])
      .execute();
    if (rows.length !== 2) throw new RangeError("Unknown duplicate listing");
    const overrides = await tx
      .selectFrom("local_override")
      .select(["id", "value"])
      .where("kind", "in", ["merge", "keep-separate"])
      .where("cleared_at", "is", null)
      .execute();
    for (const override of overrides) {
      const pair = overridePair(override.value);
      if (pair && pairKey(...pair) === pairKey(leftListingId, rightListingId))
        await tx
          .updateTable("local_override")
          .set({ cleared_at: at })
          .where("id", "=", override.id)
          .execute();
    }
    await tx
      .insertInto("local_override")
      .values({
        job_listing_id: leftListingId,
        opportunity_id: null,
        kind: input.action,
        value: JSON.stringify({
          version: "group-v1",
          listingIds: [leftListingId, rightListingId],
        }),
        reason: input.reason.trim(),
        created_at: at,
        cleared_at: null,
      })
      .execute();
    await tx
      .insertInto("change_log")
      .values({
        source_key: null,
        job_listing_id: null,
        opportunity_id: null,
        run_id: null,
        origin: "private_owner",
        action: JSON.stringify({
          kind: "duplicate-review",
          action: input.action,
          listingIds: [leftListingId, rightListingId],
          reason: input.reason.trim(),
        }),
        created_at: at,
      })
      .execute();
    const grouping = await reconcileGrouping(tx, at);
    return { action: input.action, leftListingId, rightListingId, grouping };
  });
}

export type PossibleDuplicate = {
  leftListingId: string;
  rightListingId: string;
  leftOpportunityId: string;
  rightOpportunityId: string;
  left: { title: string; employerName: string | null; sourceKey: string };
  right: { title: string; employerName: string | null; sourceKey: string };
  reasons: string[];
};
export async function listPossibleDuplicates(
  database: Kysely<DatabaseSchema>,
  input: { limit?: number; cursor?: string } = {},
): Promise<{ items: PossibleDuplicate[]; nextCursor: string | null }> {
  const limit = input.limit ?? 50;
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 50 ||
    (input.cursor && input.cursor.length > 256)
  )
    throw new RangeError("Invalid duplicate pagination");
  let cursor: [string, string] | null = null;
  if (input.cursor) {
    try {
      const decoded = JSON.parse(
        Buffer.from(input.cursor, "base64url").toString("utf8"),
      );
      if (
        !Array.isArray(decoded) ||
        decoded.length !== 2 ||
        !decoded.every((id) => typeof id === "string" && uuid.test(id)) ||
        decoded[0] >= decoded[1]
      )
        throw new Error();
      cursor = decoded as [string, string];
    } catch {
      throw new RangeError("Invalid duplicate cursor");
    }
  }
  type Pair = {
    left_id: string;
    right_id: string;
    left_opportunity: string;
    right_opportunity: string;
    left_title: string;
    right_title: string;
    left_employer: string | null;
    right_employer: string | null;
    left_source: string;
    right_source: string;
  };
  const rows = (
    await sql<Pair>`select l.id as left_id,r.id as right_id,lm.opportunity_id as left_opportunity,rm.opportunity_id as right_opportunity,
      l.original_values->>'title' as left_title,r.original_values->>'title' as right_title,
      l.original_values->>'employerName' as left_employer,r.original_values->>'employerName' as right_employer,
      l.source_key as left_source,r.source_key as right_source
    from job_listing l join opportunity_membership lm on lm.job_listing_id=l.id
    join listing_search_projection lp on lp.listing_id=l.id
    join job_listing r on r.id>l.id and lower(r.original_values->>'employerName')=lower(l.original_values->>'employerName')
      and (r.original_values #>> '{location,communeCode}')=(l.original_values #>> '{location,communeCode}')
    join opportunity_membership rm on rm.job_listing_id=r.id
    join listing_search_projection rp on rp.listing_id=r.id and rp.title % lp.title
    where lm.opportunity_id<>rm.opportunity_id and l.original_values is not null and r.original_values is not null
      and nullif(l.original_values #>> '{location,communeCode}','') is not null
      and length(trim(l.original_values->>'employerName'))>0
      and l.lifecycle<>'withdrawn' and r.lifecycle<>'withdrawn'
      and similarity(lp.title,rp.title)>=0.6
      and not exists(select 1 from local_override reviewed where reviewed.cleared_at is null
        and reviewed.kind in ('merge','keep-separate') and reviewed.value->'listingIds'=jsonb_build_array(l.id::text,r.id::text))
      and ${cursor ? sql`(l.id,r.id)>(${cursor[0]}::uuid,${cursor[1]}::uuid)` : sql`true`}
    order by l.id,r.id limit ${limit + 1}`.execute(database)
  ).rows;
  const items = rows.slice(0, limit).map((row) => ({
    leftListingId: row.left_id,
    rightListingId: row.right_id,
    leftOpportunityId: row.left_opportunity,
    rightOpportunityId: row.right_opportunity,
    left: {
      title: row.left_title,
      employerName: row.left_employer,
      sourceKey: row.left_source,
    },
    right: {
      title: row.right_title,
      employerName: row.right_employer,
      sourceKey: row.right_source,
    },
    reasons: [
      "Similar title, same employer and stated commune; identity remains unproven",
    ],
  }));
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      rows.length > limit && last
        ? Buffer.from(
            JSON.stringify([last.leftListingId, last.rightListingId]),
          ).toString("base64url")
        : null,
  };
}
