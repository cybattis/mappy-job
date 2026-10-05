import { mkdtemp, open, rm, type FileHandle } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { PreparedObservation } from "./prepare-observation.js";

export const PREPARED_RECORD_LIMIT = 2_000_000;
export const PREPARED_BYTE_LIMIT = 8 * 1024 * 1024 * 1024;
export function assertPreparedBudget(count: number, bytes: number): void {
  if (!Number.isSafeInteger(count) || count < 0 || count > PREPARED_RECORD_LIMIT) throw new Error("Source ingestion observation limit exceeded");
  if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > PREPARED_BYTE_LIMIT) throw new Error("Source ingestion prepared byte limit exceeded");
}

// Only validated, redacted prepared values enter this private, run-local file.
export class PreparedSpool {
  private count = 0;
  private bytes = 0;
  private constructor(private directory: string, private path: string, private handle: FileHandle) {}
  static async create(): Promise<PreparedSpool> {
    const directory = await mkdtemp(join(tmpdir(), "source-prepared-"));
    try {
      const path = join(directory, "approved.jsonl");
      return new PreparedSpool(directory, path, await open(path, "wx", 0o600));
    } catch (error) { await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); throw error; }
  }
  async append(row: PreparedObservation): Promise<void> {
    const line = `${JSON.stringify(row)}\n`;
    const bytes = this.bytes + Buffer.byteLength(line);
    assertPreparedBudget(this.count + 1, bytes);
    await this.handle.writeFile(line);
    this.count++;
    this.bytes = bytes;
  }
  async *rows(): AsyncIterable<PreparedObservation> {
    const stream = createReadStream(this.path, { encoding: "utf8", highWaterMark: 64 * 1024 });
    const lines = createInterface({ input: stream, crlfDelay: Infinity });
    try { for await (const line of lines) yield JSON.parse(line) as PreparedObservation; }
    finally { lines.close(); stream.destroy(); }
  }
  async dispose(): Promise<void> {
    try { await this.handle.close(); }
    finally { await rm(this.directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); }
  }
}
