import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";

const LIMIT = 4_096;
const invalid = () => new Error("FRANCE_TRAVAIL_CREDENTIALS_INVALID");
const valid = (value: string): boolean => value.trim().length > 0 && value.length <= LIMIT &&
  !/[\u0000-\u001f\u007f]/.test(value);

// Runtime secrets only. File paths and contents never enter errors or diagnostics.
function secret(environment: NodeJS.ProcessEnv, name: string): string {
  const value = environment[name];
  const path = environment[`${name}_FILE`];
  if (value !== undefined && path !== undefined) throw invalid();
  if (path === undefined) {
    if (value === undefined || value.trim() === "") return "";
    if (!valid(value)) throw invalid();
    return value;
  }
  let descriptor: number | undefined;
  try {
    if (!path.trim() || path.includes("\0")) throw invalid();
    descriptor = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
    if (!fstatSync(descriptor).isFile()) throw invalid();
    const buffer = Buffer.alloc(LIMIT * 4 + 3);
    let length = 0;
    while (length < buffer.length) {
      const count = readSync(descriptor, buffer, length, buffer.length - length, null);
      if (count === 0) break;
      length += count;
    }
    if (length === buffer.length) throw invalid();
    const content = new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, length)).replace(/\r?\n$/, "");
    if (!valid(content)) throw invalid();
    return content;
  } catch { throw invalid(); }
  finally { if (descriptor !== undefined) closeSync(descriptor); }
}

export function readFranceTravailCredentials(environment: NodeJS.ProcessEnv = process.env): {
  clientId: string; clientSecret: string;
} {
  const clientId = secret(environment, "FRANCE_TRAVAIL_CLIENT_ID");
  const clientSecret = secret(environment, "FRANCE_TRAVAIL_CLIENT_SECRET");
  if (Boolean(clientId) !== Boolean(clientSecret)) throw invalid();
  return { clientId, clientSecret };
}
