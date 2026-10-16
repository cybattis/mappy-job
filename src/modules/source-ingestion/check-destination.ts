import { isIP } from "node:net";

export type DestinationRule = { hostname: string; path: RegExp; query?: Readonly<Record<string, RegExp>> };
export type DestinationResult = {
  status: "valid" | "invalid" | "retry";
  code: "ok" | "unsafe-url" | "unsafe-dns" | "redirect-policy" | "redirect-limit" |
    "not-found" | "gone" | "http-status" | "rate-limited" | "server-error" | "transport-error";
};
export type HeadRequest = Readonly<{
  url: URL;
  address: string;
  hostname: string;
  // Transport MUST connect only to address, send hostname as Host/SNI, verify its certificate,
  // and disable automatic redirects. No fetch-based or unpinned transport is suitable.
  redirect: "manual";
}>;
export type HeadResponse = Readonly<{ status: number; location?: string }>;

export function destinationCheckConcurrency(value: unknown = 4): number {
  if ((typeof value !== "number" && typeof value !== "string") || !/^[1-9]\d*$/.test(String(value)) ||
      !Number.isSafeInteger(Number(value)) || Number(value) > 16) throw new Error("Invalid destination check concurrency");
  return Number(value);
}
export type DestinationDependencies = Readonly<{
  resolve: (hostname: string) => Promise<readonly string[]>;
  head: (request: HeadRequest) => Promise<HeadResponse>;
}>;

const result = (status: DestinationResult["status"], code: DestinationResult["code"]): DestinationResult => ({ status, code });
const anchored = (pattern: RegExp, text: string): boolean => {
  if (!pattern.source.startsWith("^") || !pattern.source.endsWith("$")) return false;
  const match = new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, "")).exec(text);
  return match?.index === 0 && match[0].length === text.length;
};

function publicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    const [a, b, c] = address.split(".").map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113));
  }
  if (family !== 6) return false;
  // IPv4-mapped addresses and non-global IPv6 ranges fail closed.
  const normalized = new URL(`http://[${address}]/`).hostname.slice(1, -1);
  const groups = normalized.split(":").map((part) => parseInt(part || "0", 16));
  const first = groups[0];
  const second = groups[1];
  if (first < 0x2000 || first > 0x3fff) return false;
  if (first === 0x2001 && (second === 0 || second === 0x10 || second === 0x20 ||
    second === 0x2 || second === 0x3 || second === 0x4 || second === 0xdb8)) return false;
  return first !== 0x2002 && first !== 0x3fff;
}

function allowedUrl(input: string, rule: DestinationRule): URL | null {
  if (!input || input.length > 2048 || /[\s\\\u0000-\u001f\u007f]/.test(input) || input.includes("#")) return null;
  const parts = /^https:\/\/([^/?#]*)([^?#]*)/.exec(input);
  if (!parts || parts[1].includes("@") || parts[1].includes(":") ||
    !/^[a-z0-9.-]+$/i.test(parts[1]) || !/^[a-z0-9.-]+$/i.test(rule.hostname) ||
    isIP(parts[1]) !== 0 || !rule.path.source.startsWith("^") || !rule.path.source.endsWith("$")) return null;
  try {
    const url = new URL(input);
    const rawPath = parts[2] || "/";
    if (url.hostname.toLowerCase() !== rule.hostname.toLowerCase() ||
      url.protocol !== "https:" || url.username || url.password || url.port ||
      isIP(url.hostname.replace(/^\[|\]$/g, "")) !== 0 ||
      /%(?:2f|5c|2e|00)/i.test(rawPath) || !anchored(rule.path, rawPath) ||
      !anchored(rule.path, url.pathname)) return null;
    const seen = new Set<string>();
    for (const [key, value] of url.searchParams) {
      const pattern = Object.hasOwn(rule.query ?? {}, key) ? rule.query?.[key] : undefined;
      if (seen.has(key) || !pattern || !anchored(pattern, value)) return null;
      seen.add(key);
    }
    return url;
  } catch {
    return null;
  }
}

/** Purely injected network boundary; caller owns transport pinning and TLS verification. */
export async function checkDestination(
  input: string,
  rule: DestinationRule,
  dependencies: DestinationDependencies,
): Promise<DestinationResult> {
  let current = input;
  const visited = new Set<string>();
  for (let hops = 0; hops <= 3; hops++) {
    const url = allowedUrl(current, rule);
    if (!url) return result("invalid", hops ? "redirect-policy" : "unsafe-url");
    if (visited.has(url.href)) return result("invalid", "redirect-policy");
    visited.add(url.href);
    try {
      const addresses = await dependencies.resolve(url.hostname);
      if (!addresses.length || addresses.some((address) => !publicAddress(address))) {
        return result("invalid", "unsafe-dns");
      }
      const response = await dependencies.head({ url, address: addresses[0], hostname: url.hostname, redirect: "manual" });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        if (!response.location) return result("invalid", "redirect-policy");
        if (hops === 3) return result("invalid", "redirect-limit");
        try {
          current = new URL(response.location, url).href;
        } catch {
          return result("invalid", "redirect-policy");
        }
        continue;
      }
      if (response.status >= 200 && response.status < 300) return result("valid", "ok");
      if (response.status === 404) return result("invalid", "not-found");
      if (response.status === 410) return result("invalid", "gone");
      if (response.status === 429) return result("retry", "rate-limited");
      if (response.status >= 500 && response.status < 600) return result("retry", "server-error");
      return result("invalid", "http-status");
    } catch {
      return result("retry", "transport-error");
    }
  }
  return result("invalid", "redirect-limit");
}
