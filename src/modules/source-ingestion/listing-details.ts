import { z } from "zod";

// Closed, Source-neutral approved display fields. Raw provider objects never cross this boundary.
export const listingDetailsSchema = z.object({
  territory: z.enum(["france", "outside-france", "unknown"]),
  territoryEvidence: z.enum(["commune", "postal-code", "conflicting", "missing"]),
  sections: z.array(z.object({
    key: z.enum(["employer", "occupation", "contract", "experience", "training", "languages", "licences", "skills",
      "salary", "working-time", "working-conditions", "accessibility", "industry", "positions", "publisher"]),
    values: z.array(z.string().max(4096).refine((value) => !value.includes("\0"))).max(128),
  }).strict()).max(15),
  omitted: z.array(z.enum(["contacts", "external-images", "external-links", "unknown-fields"])).max(4),
}).strict();

export type ListingDetails = z.infer<typeof listingDetailsSchema>;
