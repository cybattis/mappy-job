import { describe, expect, it } from "vitest";
import { parseJsonArray, VerifiedJsonArrayStream, type ParseJsonArrayOptions } from "./parse-json-array.js";

const encoder = new TextEncoder();

async function* chunks(text: string, size = 1): AsyncGenerator<Uint8Array> {
  const bytes = encoder.encode(text);
  for (let offset = 0; offset < bytes.length; offset += size) {
    yield bytes.subarray(offset, offset + size);
  }
}

async function collect(text: string, options?: ParseJsonArrayOptions, size = 1): Promise<unknown[]> {
  const values: unknown[] = [];
  for await (const value of parseJsonArray(chunks(text, size), options)) values.push(value);
  return values;
}

describe("parseJsonArray", () => {
  it("parses nested objects, UTF-8 split inside codepoints, and split escapes", async () => {
    const data = '[{"nested":{"list":[1,{"name":"é🐱\\u263a"}]}},true,null,"x\\n"]';
    expect(await collect(data)).toEqual(JSON.parse(data));
    expect(await collect(data, undefined, 13)).toEqual(JSON.parse(data));
  });

  it("accepts empty arrays and large whitespace outside elements", async () => {
    expect(await collect(" \r\n[ \t ] \n")).toEqual([]);
    expect(await collect(`[1${" ".repeat(100)}, 2]`, { maxElementBytes: 1 })).toEqual([1, 2]);
  });

  it.each(["", "{}", "[", "[1", "[1,", "[,1]", "[1,,2]", "[1,]", "[1]false", "[1] []", "[1 2]", "[[1}", "[\"a\\\"]", "[\"x\n\"]", "[01]", "[\ufeff]"])("rejects malformed input %j", async (text) => {
    await expect(collect(text)).rejects.toThrow("Invalid JSON array input");
  });

  it("rejects invalid UTF-8 and sanitizes untrusted input errors", async () => {
    async function* badUtf8(): AsyncGenerator<Uint8Array> {
      yield encoder.encode('["');
      yield Uint8Array.of(0xc3, 0x28);
    }
    await expect((async () => { for await (const value of parseJsonArray(badUtf8())) void value; })())
      .rejects.toThrow("Invalid JSON array input");
    async function* secret(): AsyncGenerator<Uint8Array> {
      throw new Error("token=super-secret");
    }
    await expect((async () => { for await (const value of parseJsonArray(secret())) void value; })())
      .rejects.toThrow("Invalid JSON array input");
  });

  it("enforces total bytes, element bytes, record count, and nesting", async () => {
    await expect(collect("[1]", { maxBytes: 2 })).rejects.toThrow("byte limit");
    await expect(collect('["é"]', { maxElementBytes: 3 })).rejects.toThrow("element byte limit");
    await expect(collect("[1,2]", { maxRecords: 1 })).rejects.toThrow("record limit");
    await expect(collect("[[[]]]", { maxDepth: 1 })).rejects.toThrow("depth limit");
    expect(await collect("[[1]]", { maxDepth: 1 })).toEqual([[1]]);
  });

  it("does not permit overriding hard caps upward", async () => {
    await expect(collect("[]", { maxBytes: 256 * 1024 * 1024 + 1 })).rejects.toThrow("Invalid JSON array limit");
    await expect(collect("[]", { maxRecords: 250_001 })).rejects.toThrow("Invalid JSON array limit");
    await expect(collect("[]", { maxElementBytes: 512 * 1024 + 1 })).rejects.toThrow("Invalid JSON array limit");
    await expect(collect("[]", { maxDepth: 65 })).rejects.toThrow("Invalid JSON array limit");
  });

  it("yields first record before pulling next chunk", async () => {
    let pulls = 0;
    async function* source(): AsyncGenerator<Uint8Array> {
      pulls++;
      yield encoder.encode("[1,");
      pulls++;
      yield encoder.encode("2]");
    }
    const iterator = parseJsonArray(source());
    expect(await iterator.next()).toEqual({ done: false, value: 1 });
    expect(pulls).toBe(1);
    expect(await iterator.next()).toEqual({ done: false, value: 2 });
    expect(await iterator.next()).toEqual({ done: true, value: undefined });
  });

  it("records verified completion only after closing bracket and EOF", async () => {
    const verified = new VerifiedJsonArrayStream(chunks("[1,2]"), { expectedContentLength: 5 });
    expect(verified.complete).toBe(false);
    const iterator = verified[Symbol.asyncIterator]();
    expect((await iterator.next()).value).toBe(1);
    expect(verified.complete).toBe(false);
    expect((await iterator.next()).value).toBe(2);
    expect(verified.complete).toBe(false);
    expect((await iterator.next()).done).toBe(true);
    expect(verified.complete).toBe(true);
    await expect((async () => { for await (const value of verified) void value; })())
      .rejects.toThrow("already consumed");
    const early = new VerifiedJsonArrayStream(chunks("[1,2]"));
    for await (const value of early) { expect(value).toBe(1); break; }
    expect(early.complete).toBe(false);
    const truncated = new VerifiedJsonArrayStream(chunks("[1,"));
    await expect((async () => { for await (const value of truncated) void value; })())
      .rejects.toThrow("Invalid JSON array input");
    expect(truncated.complete).toBe(false);
  });

  it("rejects valid subset at EOF when declared length differs", async () => {
    const subset = new VerifiedJsonArrayStream(chunks("[1]"), { expectedContentLength: 5 });
    await expect((async () => { for await (const value of subset) void value; })())
      .rejects.toThrow("JSON array content length mismatch");
    expect(subset.complete).toBe(false);
    const offline = new VerifiedJsonArrayStream(chunks("[]"));
    for await (const value of offline) void value;
    expect(offline.complete).toBe(false);
    await expect(collect("[]", { expectedContentLength: 256 * 1024 * 1024 + 1 }))
      .rejects.toThrow("Invalid JSON array limit");
  });

  it("interrupts a pending read when aborted", async () => {
    const controller = new AbortController();
    let reading: (() => void) | undefined;
    const source: AsyncIterable<Uint8Array> = {
      [Symbol.asyncIterator]() {
        return {
          next: () => new Promise<IteratorResult<Uint8Array>>((resolve) => {
            reading = () => resolve({ done: true, value: undefined });
          }),
          return: async () => ({ done: true, value: undefined }),
        };
      },
    };
    const pending = parseJsonArray(source, { signal: controller.signal }).next();
    await Promise.resolve();
    controller.abort();
    await expect(pending).rejects.toThrow("parsing aborted");
    reading?.();
  });

  it("honors cancellation before and during parsing", async () => {
    const initial = new AbortController();
    initial.abort("token=secret");
    await expect(collect("[1]", { signal: initial.signal })).rejects.toThrow("parsing aborted");
    const ongoing = new AbortController();
    const iterator = parseJsonArray(chunks("[1,2]"), { signal: ongoing.signal });
    expect((await iterator.next()).value).toBe(1);
    ongoing.abort();
    await expect(iterator.next()).rejects.toThrow("parsing aborted");
  });
});
