import { expect } from "vitest";
import { FRANCE_TRAVAIL_SEARCH_URL, FRANCE_TRAVAIL_TOKEN_URL } from "../modules/source-ingestion/france-travail-transport.js";

// Authored records and credentials only. This replay never contacts upstream services.
export function createFranceTravailReplay(count = 3201) {
  const records = Array.from({ length: count }, (_, index) => {
    const id = `J${String(index).padStart(5, "0")}`;
    const creation = new Date(Date.UTC(2026, 0, 1) + index * 1000).toISOString();
    const overseas = index === 1;
    return { id, intitule: `Replay engineer ${id}`, description: "Authored replay description", dateCreation: creation,
      dateActualisation: "2026-02-01T12:00:00Z", entreprise: { nom: `Replay employer ${id}`, description: "Employer description" },
      contact: { courriel: `https://candidat.francetravail.fr/offres/recherche/detail/${id}`, nom: "Omitted contact" },
      origineOffre: { origine: "1" }, typeContrat: "CDI", typeContratLibelle: "Contrat à durée indéterminée", romeCode: "M1805",
      romeLibelle: "Études et développement informatique", salaire: { libelle: "Mensuel de 3000 Euros" },
      experienceExige: "D", experienceLibelle: "Débutant accepté", dureeTravailLibelle: "35H/semaine",
      lieuTravail: overseas ? { libelle: "Saint-Denis", commune: "97411", codePostal: "97400", latitude: -20.8789, longitude: 55.4481 }
        : { libelle: "Paris", commune: "75056", codePostal: "75001", latitude: 48.8566, longitude: 2.3522 } };
  });
  const calls: string[] = [];
  let failure: "collection" | "detail" | null = null;
  let excluded: string | null = null;
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    calls.push(url.toString());
    expect(init?.redirect).toBe("manual");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    if (url.toString() === FRANCE_TRAVAIL_TOKEN_URL) {
      expect(init?.method).toBe("POST");
      const body = new URLSearchParams(String(init?.body));
      expect(body.get("client_id")).toBe("replay-client");
      expect(body.get("client_secret")).toBe("replay-secret");
      expect(body.get("scope")).toBe("api_offresdemploiv2 o2dsoffre");
      return Response.json({ access_token: "replay-token", token_type: "Bearer", expires_in: 3600 });
    }
    expect(url.origin).toBe("https://api.francetravail.io");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer replay-token");
    if (url.pathname.endsWith("/referentiel/metiers")) return Response.json([{ code: "M1805" }]);
    if (url.pathname.endsWith("/referentiel/typesContrats")) return Response.json([{ code: "CDI" }]);
    if (url.pathname === new URL(FRANCE_TRAVAIL_SEARCH_URL).pathname) {
      if (failure === "collection") return Response.json({ unexpected: true });
      const [first, end] = url.searchParams.get("range")!.split("-").map(Number);
      expect(first).toBeGreaterThanOrEqual(0);
      expect(end).toBeLessThanOrEqual(3149);
      expect(end - first + 1).toBeLessThanOrEqual(150);
      expect(url.searchParams.get("sort")).toBe("1");
      const selected = records.filter(row => row.id !== excluded &&
        (!url.searchParams.has("minCreationDate") || Date.parse(row.dateCreation) >= Date.parse(url.searchParams.get("minCreationDate")!)) &&
        (!url.searchParams.has("maxCreationDate") || Date.parse(row.dateCreation) <= Date.parse(url.searchParams.get("maxCreationDate")!)) &&
        (!url.searchParams.has("origineOffre") || row.origineOffre.origine === url.searchParams.get("origineOffre")) &&
        (!url.searchParams.has("codeROME") || row.romeCode === url.searchParams.get("codeROME")) &&
        (!url.searchParams.has("typeContrat") || row.typeContrat === url.searchParams.get("typeContrat")));
      if (!selected.length) return new Response(null, { status: 204, headers: { "content-range": "*/0" } });
      const resultats = selected.slice(first, Math.min(end + 1, selected.length));
      const last = first + resultats.length - 1;
      return Response.json({ resultats }, { status: last === selected.length - 1 ? 200 : 206,
        headers: { "content-range": `offres ${first}-${last}/${selected.length}` } });
    }
    const id = url.pathname.split("/").at(-1);
    if (failure === "detail") return Response.json({ id: "UNKNOWN" });
    const row = records.find(row => row.id === id);
    return row ? Response.json(row) : new Response(null, { status: 204 });
  };
  return { records, calls, fetch, env: { FRANCE_TRAVAIL_CLIENT_ID: "replay-client", FRANCE_TRAVAIL_CLIENT_SECRET: "replay-secret" },
    fail: (kind: typeof failure) => { failure = kind; }, exclude: (id: string | null) => { excluded = id; } };
}
