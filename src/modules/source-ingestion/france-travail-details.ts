import type { ListingDetails } from "./listing-details.js";

const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const value = (input: unknown): string | null => typeof input === "string" && input.length <= 4096 && !input.includes("\0")
  ? input : typeof input === "boolean" ? String(input) : typeof input === "number" && Number.isFinite(input) ? String(input) : null;

function territory(code: unknown, commune: boolean): ListingDetails["territory"] | null {
  if (typeof code !== "string" || !(commune ? /^(?:[0-9]{5}|2[AB][0-9]{3})$/ : /^[0-9]{5}$/).test(code)) return null;
  if (/^(?:2[AB]|20)/.test(code)) return "france";
  const overseas = code.slice(0, 3);
  if (["971", "972", "973", "974", "976"].includes(overseas)) return "france";
  const department = Number(code.slice(0, 2));
  if (department >= 1 && department <= 95 && department !== 20) return "france";
  return "outside-france";
}

export function mapFranceTravailDetails(row: Record<string, unknown>): ListingDetails {
  const sections: ListingDetails["sections"] = [];
  const add = (key: ListingDetails["sections"][number]["key"], entries: unknown[]) => {
    const values = entries.map(value).filter((entry): entry is string => entry !== null && entry.trim() !== "");
    if (values.length) sections.push({ key, values: values.slice(0, 128) });
  };
  const fields = (input: unknown, names: string[]) => names.map((name) => object(input)[name]);
  const rows = (input: unknown, names: string[]) => Array.isArray(input)
    ? input.slice(0, 128).map((entry) => fields(entry, names).map(value).filter((part) => part !== null).join(" · ")) : [];
  const company = object(row.entreprise);
  const salary = object(row.salaire);
  const context = object(row.contexteTravail);
  add("employer", [company.description, row.trancheEffectifEtab]);
  add("occupation", [row.romeLibelle, row.appellationlibelle]);
  add("contract", [row.typeContratLibelle, row.natureContrat, row.alternance]);
  add("experience", [row.experienceExige, row.experienceLibelle, row.experienceCommentaire, row.qualificationCode, row.qualificationLibelle]);
  add("training", rows(row.formations, ["codeFormation", "domaineLibelle", "niveauLibelle", "commentaire", "exigence"]));
  add("languages", rows(row.langues, ["libelle", "exigence"]));
  add("licences", rows(row.permis, ["libelle", "exigence"]));
  add("skills", [...rows(row.competences, ["code", "libelle", "exigence"]),
    ...rows(row.qualitesProfessionnelles, ["libelle", "description"]), ...(Array.isArray(row.outilsBureautiques) ? row.outilsBureautiques : [])]);
  add("salary", [...fields(salary, ["libelle", "commentaire", "complement1", "complement2"]),
    ...rows(salary.listeComplements, ["code", "libelle"])]);
  add("working-time", [row.dureeTravailLibelle, row.dureeTravailLibelleConverti]);
  add("working-conditions", [row.complementExercice, row.conditionExercice, row.deplacementCode, row.deplacementLibelle,
    ...(Array.isArray(context.horaires) ? context.horaires : []), ...(Array.isArray(context.conditionsExercice) ? context.conditionsExercice : [])]);
  add("accessibility", [row.accessibleTH, row.entrepriseAdaptee, company.entrepriseAdaptee, row.employeurHandiEngage]);
  add("industry", [row.codeNAF, row.secteurActivite, row.secteurActiviteLibelle]);
  add("positions", [row.nombrePostes]);
  add("publisher", rows(object(row.origineOffre).partenaires, ["nom"]));
  const place = object(row.lieuTravail);
  const commune = territory(place.commune, true);
  const postal = territory(place.codePostal, false);
  const conflict = commune !== null && postal !== null && commune !== postal;
  return { territory: conflict ? "unknown" : commune ?? postal ?? "unknown",
    territoryEvidence: conflict ? "conflicting" : commune !== null ? "commune" : postal !== null ? "postal-code" : "missing",
    sections, omitted: ["contacts", "external-images", "external-links", "unknown-fields"] };
}
