import type { PreparationPolicy } from "./prepare-observation.js";

const hostname = "candidat.francetravail.fr";
const path = /^\/offres\/recherche\/detail\/[A-Za-z0-9]+$/;
export const franceTravailPolicy: PreparationPolicy = {
  permittedApplicationHostnames: [hostname], permittedOriginalHostnames: [hostname],
  applicationUrlRules: [{ hostname, path }], originalUrlRules: [{ hostname, path }],
};

// Accept actual Source-provided gateway evidence only, without credentials or query/fragment data.
export function franceTravailListingUrl(value: unknown, id: string): string | null {
  return typeof value === "string" && /^[A-Za-z0-9]{1,128}$/.test(id) &&
    value === `https://${hostname}/offres/recherche/detail/${id}` ? value : null;
}
