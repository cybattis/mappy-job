import { z } from "zod";
export const SEARCH_RADII = [1, 2, 5, 10, 25, 50, 100] as const;
export const CONTRACT_GROUPS = [
  "permanent",
  "fixed-term",
  "temporary",
  "apprenticeship",
  "internship",
  "independent-other",
  "unspecified",
] as const;
export const WORK_LOCATION_MODES = [
  "on-site",
  "hybrid",
  "fully-remote",
  "unspecified",
] as const;
export const SEARCH_SORTS = ["best-match", "newest", "nearest"] as const;
export const SEARCH_SECTIONS = ["local", "remote", "broad"] as const;
const selected = <T extends z.ZodType>(schema: T) =>
  z.array(schema).max(30).optional();
export const searchRequestSchema = z
  .object({
    text: z.string().max(256).optional(),
    anchor: z
      .discriminatedUnion("kind", [
        z
          .object({
            kind: z.literal("commune"),
            communeCode: z.string().regex(/^(?:\d{5}|2[AB]\d{3})$/),
            postalCode: z.string().regex(/^\d{5}$/),
          })
          .strict(),
        z
          .object({
            kind: z.literal("map"),
            latitude: z.number().finite().min(-90).max(90),
            longitude: z.number().finite().min(-180).max(180),
          })
          .strict(),
      ])
      .optional(),
    radiusKm: z.union(SEARCH_RADII.map((value) => z.literal(value))).optional(),
    categories: selected(
      z.string().regex(/^(?:[A-Z]|[A-Z]\d{2}|[A-Z]\d{4}|unspecified)$/),
    ),
    contracts: selected(z.enum(CONTRACT_GROUPS)),
    workLocationModes: selected(z.enum(WORK_LOCATION_MODES)),
    ageDays: z
      .union([
        z.literal(1),
        z.literal(3),
        z.literal(7),
        z.literal(14),
        z.literal(30),
      ])
      .optional(),
    sources: selected(
      z.enum(["france-travail", "la-bonne-alternance", "fixture"]),
    ),
    sort: z.enum(SEARCH_SORTS).optional(),
    section: z.enum(SEARCH_SECTIONS).optional(),
    cursor: z.string().min(1).max(4096).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  })
  .strict();
export type SearchRequest = z.infer<typeof searchRequestSchema>;
export type SearchSection = (typeof SEARCH_SECTIONS)[number];
export type SearchCard = {
  id: string;
  listingId: string;
  title: string;
  employerName: string | null;
  publishedAt: string | null;
  updatedAt: string | null;
  source: { key: string; name: string };
  upstreamPublisher?: {name:string;listingId:string|null}|null;
  locallyCorrected?: boolean;
  memberCount: number;
  qualifyingMemberCount: number;
  sourceCount: number;
  destinationCheckedAt: string;
  location: {
    label: string | null;
    precision: string;
    latitude: number | null;
    longitude: number | null;
    distanceMeters: number | null;
  } | null;
  rankingReasons: string[];
};
export type SearchResponse = {
  queryFingerprint: string;
  cutoff: string;
  projectionVersion: string;
  sort: (typeof SEARCH_SORTS)[number];
  anchor:
    | (NonNullable<SearchRequest["anchor"]> & {
        latitude: number;
        longitude: number;
        referenceVersion: string | null;
        pointMethod: string;
      })
    | null;
  sections: Record<
    SearchSection,
    { items: SearchCard[]; total: number; nextCursor: string | null }
  >;
  suggestions: string[];
};
