export interface ParseJsonArrayOptions {
  readonly maxBytes?: number;
  readonly maxRecords?: number;
  readonly maxElementBytes?: number;
  readonly maxDepth?: number;
  readonly signal?: AbortSignal;
  /** Exact uncompressed Content-Length declared by trusted transport, not inferred from body. */
  readonly expectedContentLength?: number;
}

const DEFAULT_MAX_BYTES = 256 * 1024 * 1024;
const DEFAULT_MAX_RECORDS = 250_000;
const DEFAULT_MAX_ELEMENT_BYTES = 512 * 1024;
const DEFAULT_MAX_DEPTH = 64;
const INVALID = "Invalid JSON array input";
const ABORTED = "JSON array parsing aborted";

function limit(value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value < 0 || value > fallback) throw new Error("Invalid JSON array limit");
  return value;
}

function whitespace(char: string): boolean {
  return char === " " || char === "\t" || char === "\r" || char === "\n";
}

function utf8Width(char: string): number {
  const point = char.codePointAt(0)!;
  return point <= 0x7f ? 1 : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4;
}

/** Reads one bounded element at a time; input errors never expose source content. */
export async function* parseJsonArray(
  input: AsyncIterable<Uint8Array>,
  options: ParseJsonArrayOptions = {},
): AsyncGenerator<unknown> {
  const maxBytes = limit(options.maxBytes, DEFAULT_MAX_BYTES);
  const expectedContentLength = options.expectedContentLength === undefined ? undefined :
    limit(options.expectedContentLength, DEFAULT_MAX_BYTES);
  const maxRecords = limit(options.maxRecords, DEFAULT_MAX_RECORDS);
  const maxElementBytes = limit(options.maxElementBytes, DEFAULT_MAX_ELEMENT_BYTES);
  const maxDepth = limit(options.maxDepth, DEFAULT_MAX_DEPTH);
  const signal = options.signal;
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let iterator: AsyncIterator<Uint8Array>;
  try {
    iterator = input[Symbol.asyncIterator]();
  } catch {
    throw new Error(INVALID);
  }
  let ended = false;
  let totalBytes = 0;
  let count = 0;
  let state: "opening" | "first" | "value" | "done" = "opening";
  let element = "";
  let elementBytes = 0;
  let inString = false;
  let escaped = false;
  let outsideSpace = false;
  const nesting: string[] = [];

  const append = (char: string): void => {
    elementBytes += utf8Width(char);
    if (elementBytes > maxElementBytes) throw new Error("JSON array element byte limit exceeded");
    element += char;
  };
  const finish = (): unknown => {
    if (count >= maxRecords) throw new Error("JSON array record limit exceeded");
    let value: unknown;
    try {
      value = JSON.parse(element) as unknown;
    } catch {
      throw new Error(INVALID);
    }
    count++;
    element = "";
    elementBytes = 0;
    outsideSpace = false;
    return value;
  };
  const checkAbort = (): void => {
    if (signal?.aborted) throw new Error(ABORTED);
  };
  const next = async (): Promise<IteratorResult<Uint8Array>> => {
    checkAbort();
    if (!signal) return iterator.next();
    let rejectAbort: (() => void) | undefined;
    const aborted = new Promise<never>((_, reject) => {
      rejectAbort = () => reject(new Error(ABORTED));
      signal.addEventListener("abort", rejectAbort, { once: true });
    });
    try {
      checkAbort();
      return await Promise.race([iterator.next(), aborted]);
    } finally {
      signal.removeEventListener("abort", rejectAbort!);
    }
  };

  try {
    while (true) {
      const result = await next();
      checkAbort();
      if (result.done) {
        ended = true;
        break;
      }
      if (!(result.value instanceof Uint8Array)) throw new Error(INVALID);
      totalBytes += result.value.byteLength;
      if (totalBytes > maxBytes) throw new Error("JSON array byte limit exceeded");
      // Decode bounded slices even when an upstream producer sends one huge chunk.
      for (let offset = 0; offset < result.value.length; offset += 16 * 1024) {
        const text = decoder.decode(result.value.subarray(offset, offset + 16 * 1024), { stream: true });
        for (const char of text) {
          checkAbort();
          if (state === "opening") {
            if (whitespace(char)) continue;
            if (char !== "[") throw new Error(INVALID);
            state = "first";
            continue;
          }
          if (state === "done") {
            if (!whitespace(char)) throw new Error(INVALID);
            continue;
          }
          if (!element) {
            if (whitespace(char)) continue;
            if (char === "]" && state === "first") { state = "done"; continue; }
            if (char === "]" || char === ",") throw new Error(INVALID);
            state = "value";
          }
          if (!inString && nesting.length === 0 && (char === "," || char === "]")) {
            yield finish();
            state = char === "," ? "value" : "done";
            continue;
          }
          // Whitespace following a complete top-level value is insignificant.
          if (!inString && nesting.length === 0 && whitespace(char)) {
            outsideSpace = true;
            continue;
          }
          if (outsideSpace) {
            append(" ");
            outsideSpace = false;
          }
          if (inString) {
            if (escaped) escaped = false;
            else if (char === "\\") escaped = true;
            else if (char === '"') inString = false;
          } else if (char === '"') {
            inString = true;
          } else if (char === "{" || char === "[") {
            nesting.push(char === "{" ? "}" : "]");
            if (nesting.length > maxDepth) throw new Error("JSON array depth limit exceeded");
          } else if (char === "}" || char === "]") {
            if (nesting.pop() !== char) throw new Error(INVALID);
          }
          append(char);
        }
      }
    }
    checkAbort();
    if (decoder.decode() !== "" || state !== "done") throw new Error(INVALID);
    if (expectedContentLength !== undefined && totalBytes !== expectedContentLength)
      throw new Error("JSON array content length mismatch");
  } catch (error) {
    if (error instanceof Error && (
      error.message === INVALID || error.message === ABORTED ||
      error.message === "JSON array byte limit exceeded" ||
      error.message === "JSON array content length mismatch" ||
      error.message === "JSON array element byte limit exceeded" ||
      error.message === "JSON array record limit exceeded" ||
      error.message === "JSON array depth limit exceeded"
    )) throw error;
    throw new Error(INVALID);
  } finally {
    if (!ended) {
      // Do not wait for an uncooperative upstream iterator after cancellation.
      try { void iterator.return?.().catch(() => undefined); } catch { /* untrusted iterator */ }
    }
  }
}

// Completion requires closing bracket, EOF, parser checks, and exact declared byte length.
export class VerifiedJsonArrayStream implements AsyncIterable<unknown> {
  private started = false;
  private finished = false;
  readonly signal: AbortSignal | undefined;
  readonly expectedContentLength: number | undefined;

  constructor(private readonly input: AsyncIterable<Uint8Array>,
    private readonly options: ParseJsonArrayOptions = {}) {
    this.signal = options.signal;
    this.expectedContentLength = options.expectedContentLength;
  }

  get complete(): boolean { return this.finished; }

  async *[Symbol.asyncIterator](): AsyncGenerator<unknown> {
    if (this.started) throw new Error("JSON array stream already consumed");
    this.started = true;
    for await (const record of parseJsonArray(this.input, this.options)) yield record;
    this.finished = this.expectedContentLength !== undefined;
  }
}
