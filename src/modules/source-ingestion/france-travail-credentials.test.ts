import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readFranceTravailCredentials } from "./france-travail-credentials.js";
import { loadConfig } from "../../server/config.js";

const directories: string[] = [];
afterEach(() => { for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true }); });
const file = (content: string | Uint8Array): string => {
  const directory = mkdtempSync(join(tmpdir(), "ft-credential-test-"));
  directories.push(directory);
  const path = join(directory, "secret");
  writeFileSync(path, content, { mode: 0o600 });
  return path;
};
describe("runtime France Travail credentials", () => {
  it("allows offline startup with no credentials", () => {
    expect(readFranceTravailCredentials({})).toEqual({ clientId: "", clientSecret: "" });
    expect(loadConfig({}).FRANCE_TRAVAIL_CLIENT_ID).toBeUndefined();
  });
  it("reads environment credentials and mounted secret files at startup", () => {
    const environment = { FRANCE_TRAVAIL_CLIENT_ID_FILE: file("synthetic-id\n"),
      FRANCE_TRAVAIL_CLIENT_SECRET_FILE: file("synthetic-secret\r\n") };
    expect(readFranceTravailCredentials(environment)).toEqual({ clientId: "synthetic-id", clientSecret: "synthetic-secret" });
    expect(loadConfig(environment)).toMatchObject({ FRANCE_TRAVAIL_CLIENT_ID: "synthetic-id", FRANCE_TRAVAIL_CLIENT_SECRET: "synthetic-secret" });
    expect(readFranceTravailCredentials({ FRANCE_TRAVAIL_CLIENT_ID: "id", FRANCE_TRAVAIL_CLIENT_SECRET: "secret" }))
      .toEqual({ clientId: "id", clientSecret: "secret" });
  });
  it.each([" ", "line\nbreak", "control\u007f", "x".repeat(4_097)])("rejects invalid environment values without disclosure", (value) => {
    expect(() => readFranceTravailCredentials({ FRANCE_TRAVAIL_CLIENT_ID: value, FRANCE_TRAVAIL_CLIENT_SECRET: "synthetic-secret" }))
      .toThrow("FRANCE_TRAVAIL_CREDENTIALS_INVALID");
    expect(() => loadConfig({ FRANCE_TRAVAIL_CLIENT_ID: value, FRANCE_TRAVAIL_CLIENT_SECRET: "synthetic-secret" }))
      .toThrow("Invalid application configuration");
  });
  it.each(["", " ", "x".repeat(4_097), "line\nbreak", new Uint8Array([255])])("rejects invalid file contents", (content) => {
    expect(() => readFranceTravailCredentials({ FRANCE_TRAVAIL_CLIENT_ID_FILE: file(content), FRANCE_TRAVAIL_CLIENT_SECRET: "secret" }))
      .toThrow("FRANCE_TRAVAIL_CREDENTIALS_INVALID");
  });
  it("reads bounded UTF-8 secrets completely and never accepts a truncated secret", () => {
    const content = `a${"é".repeat(4_000)}`;
    expect(readFranceTravailCredentials({ FRANCE_TRAVAIL_CLIENT_ID_FILE: file(`${content}\n`), FRANCE_TRAVAIL_CLIENT_SECRET: "secret" }).clientId)
      .toBe(content);
    expect(() => readFranceTravailCredentials({ FRANCE_TRAVAIL_CLIENT_ID_FILE: file(`a${"é".repeat(5_000)}`), FRANCE_TRAVAIL_CLIENT_SECRET: "secret" }))
      .toThrow("FRANCE_TRAVAIL_CREDENTIALS_INVALID");
  });
  it("rejects missing files, conflicting origins, and partial credentials", () => {
    for (const environment of [
      { FRANCE_TRAVAIL_CLIENT_ID_FILE: "/does-not-exist/sensitive-path", FRANCE_TRAVAIL_CLIENT_SECRET: "secret" },
      { FRANCE_TRAVAIL_CLIENT_ID: "id", FRANCE_TRAVAIL_CLIENT_ID_FILE: file("id"), FRANCE_TRAVAIL_CLIENT_SECRET: "secret" },
      { FRANCE_TRAVAIL_CLIENT_ID: "id" },
    ]) expect(() => readFranceTravailCredentials(environment)).toThrow("FRANCE_TRAVAIL_CREDENTIALS_INVALID");
  });
});
