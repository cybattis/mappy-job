import type { LbaExport } from "../modules/source-ingestion/lba-export-adapter.js";
import { VerifiedJsonArrayStream } from "../modules/source-ingestion/parse-json-array.js";

export const lbaJobRecord = (id = "posted", label = "Partner X") => ({
  identifier: { partner_label: label, partner_job_id: id },
  offer: { title: "Synthetic apprentice", status: "Active",
    publication: { creation: "2026-01-02T00:00:00Z" }, rome_codes: ["M1805"] },
  workplace: { name: "Synthetic employer", location: { geopoint: { coordinates: [2.3, 48.8] } } },
  contract: { type: ["Apprentissage"], remote: "hybrid" },
  apply: { url: "https://jobs.example.org/apply/posted" },
  contact: { email: "private-contact@example.org", password: "private-secret" },
});

export const unsafeLbaComponents: [string, string][] = [
  ["https://private.example/export?token=secret", "posted"],
  ["Partner X", "https://private.example/job?token=secret"],
  ["person@example.org", "posted"], ["Partner X", "person@example.org"],
  ["Partner X", "id?token=secret"], ["queryURL:private", "posted"],
  ["Partner X", "password:secret"], ["Bearer private", "posted"],
  ["contact:person", "posted"], ["Partner X", "api_key:private"],
  ["phone:+33612345678", "posted"], ["Partner X", "mailto:person@example.org"],
  ["Partner X", "id%3Ftoken%3Dsecret"], ["Partner X", "id#secret"],
  ["Partner X", "id\\secret"], ["Partner X", "id secret"],
];
export const malformedLbaIdentities = [
  "posted", '["Partner X"]', '["Partner X","posted","extra"]',
  '["Partner X",1]', '{"label":"Partner X","id":"posted"}', '[[],"posted"]',
  '["Partner X", "posted"]', '["\\u0050artner X","posted"]',
  '[" Partner X","posted"]', '["Partner X ","posted"]',
  '["Partner X\\tOther","posted"]', '["Partner X","posted"]garbage',
  `["P","${"x".repeat(505)}"]`,
];

// Exercise exact response/body attestation, including length-mismatch failure after a valid row.
export function attestedLbaExport(records: unknown[], lastUpdate: string, signal?: AbortSignal,
  missingBytes = 0): LbaExport {
  const bytes = new TextEncoder().encode(JSON.stringify(records));
  const expectedContentLength = bytes.byteLength + missingBytes;
  const chunks = async function* () {
    for (let offset = 0; offset < bytes.length; offset += 7) yield bytes.subarray(offset, offset + 7);
  };
  const body = new VerifiedJsonArrayStream(chunks(), { expectedContentLength, signal });
  return { records: body, lastUpdate, provenance: { endpoint: "official-jobs-export",
    response: { status: 200, contentType: "application/json", contentEncoding: "identity",
      declaredContentLength: expectedContentLength, body } } };
}
