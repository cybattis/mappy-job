import { AdapterFailure, type CoverageFailureDetails } from "./adapter.js";
import { createHash } from "node:crypto";
import type { CollectionManifest } from "./adapter.js";
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const MAX_IDENTITIES = 2_000_000;
const MAX_BYTES = 8 * 1024 ** 3;
const fail = (
  check: CoverageFailureDetails["check"],
  expected?: number,
  observed?: number,
): never => {
  const safeCount = (value: number | undefined) =>
    value !== undefined &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= 100_000_000;
  const error = new AdapterFailure("coverage-incomplete", undefined, {
    check,
    ...(safeCount(expected) ? { expected } : {}),
    ...(safeCount(observed) ? { observed } : {}),
  });
  error.message = "FRANCE_TRAVAIL_INCOMPLETE_COLLECTION";
  throw error;
};
/** Private bounded proof index. Stores hashes and identity proofs, never upstream bodies. */
export class FranceTravailIndex {
  private directory = mkdtempSync(join(tmpdir(), 'mappy-ft-'));
  private path = join(this.directory, 'proof.sqlite');
  private database!: DatabaseSync;
  private nextNode = 0;
  private statements = new Map<string, StatementSync>();
  private bytes = 0;
  private counts = new Map<number, number>();
  private deletions = 0;
  constructor() {
    try {
      this.database = new DatabaseSync(this.path);
      this.database.exec(`PRAGMA max_page_count=2097152; PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA cache_size=-8192; PRAGMA temp_store=FILE;
      CREATE TABLE records(walk INTEGER, id TEXT, hash TEXT, PRIMARY KEY(walk,id)) WITHOUT ROWID;
      CREATE TABLE members(node INTEGER, id TEXT, PRIMARY KEY(node,id)) WITHOUT ROWID;
      CREATE TABLE deleted(id TEXT PRIMARY KEY) WITHOUT ROWID;`);
    } catch (error) { this.close(); throw error; }
  }
  private statement(sql: string): StatementSync {
    let statement = this.statements.get(sql);
    if (!statement) { statement = this.database.prepare(sql); this.statements.set(sql, statement); }
    return statement;
  }
  node(): number { return ++this.nextNode; }
  private budget(): void {
    if (this.bytes + statSync(this.path).size > MAX_BYTES) fail("resource-limit");
  }
  add(walk: number, node: number, id: string, hash: string): boolean {
    const previous = this.statement('SELECT hash FROM records WHERE walk=? AND id=?').get(walk,id);
    if (previous && previous.hash !== hash) fail("record-changed");
    if (!previous) {
      this.bytes += Buffer.byteLength(id) + Buffer.byteLength(hash);
      const count = (this.counts.get(walk) ?? 0) + 1;
      if (count > MAX_IDENTITIES) fail("resource-limit", MAX_IDENTITIES, count);
      this.counts.set(walk, count);
      this.statement('INSERT INTO records VALUES(?,?,?)').run(walk,id,hash);
    }
    this.statement('INSERT OR IGNORE INTO members VALUES(?,?)').run(node,id);
    this.budget();
    return !previous;
  }
  hash(walk: number, id: string): string | undefined {
    const row = this.statement('SELECT hash FROM records WHERE walk=? AND id=?').get(walk, id);
    return row ? String(row.hash) : undefined;
  }
  merge(parent: number, child: number): void {
    this.statement('INSERT OR IGNORE INTO members SELECT ?,id FROM members WHERE node=?').run(parent,child);
    this.statement('DELETE FROM members WHERE node=?').run(child);
    this.budget();
  }
  prove(walk: number,node: number,total: number,samples: ReadonlyMap<string,{hash:string}>): void {
    const observed = Number(this.statement('SELECT count(*) AS count FROM members WHERE node=?').get(node)!.count);
    if (observed !== total) fail("partition-count", total, observed);
    this.validateSamples(walk, node, samples);
  }
  validateSamples(walk: number, node: number, samples: ReadonlyMap<string,{hash:string}>, allowMissing = false): void {
    for (const [id,{hash}] of samples) {
      const value = this.statement('SELECT hash FROM records JOIN members USING(id) WHERE walk=? AND node=? AND id=?').get(walk,node,id);
      if (!value) {
        if (allowMissing) continue;
        return fail("partition-sample");
      }
      if (value.hash !== hash) fail("record-changed");
    }
  }
  matchingWalks(): NonNullable<CollectionManifest["coverage"]> {
    const difference = this.statement(`SELECT 1 FROM records a LEFT JOIN records b ON b.walk=2 AND b.id=a.id AND b.hash=a.hash WHERE a.walk=1 AND b.id IS NULL
      UNION ALL SELECT 1 FROM records b LEFT JOIN records a ON a.walk=1 AND a.id=b.id AND a.hash=b.hash WHERE b.walk=2 AND a.id IS NULL LIMIT 1`).get();
    if (difference) {
      const expected = this.counts.get(1) ?? 0, observed = this.counts.get(2) ?? 0;
      // A count discrepancy must not hide changed content for a shared identity.
      if (expected !== observed && this.statement(`SELECT 1 FROM records a JOIN records b ON b.walk=2 AND b.id=a.id
        WHERE a.walk=1 AND a.hash<>b.hash LIMIT 1`).get()) fail("record-changed");
      fail("traversals-differ", expected, observed);
    }
    const hash = createHash("sha256");
    let records = 0;
    for (const row of this.statement('SELECT id,hash FROM records WHERE walk=2 ORDER BY id').iterate()) {
      hash.update(JSON.stringify([row.id, row.hash]) + "\n");
      records++;
    }
    const coverage: NonNullable<CollectionManifest["coverage"]> = {
      method: "matching-traversals", passes: 2, partitions: this.nextNode, records, digest: hash.digest("hex"),
    };
    this.database.exec('DELETE FROM records WHERE walk=1; DELETE FROM members');
    return coverage;
  }
  has(id:string): boolean { return !!this.statement('SELECT 1 FROM records WHERE walk=2 AND id=? UNION ALL SELECT 1 FROM deleted WHERE id=?').get(id,id); }
  deletion(id:string): void {
    if ((this.counts.get(2) ?? 0) + ++this.deletions > MAX_IDENTITIES) fail("resource-limit", MAX_IDENTITIES, (this.counts.get(2) ?? 0) + this.deletions);
    this.statement('INSERT OR IGNORE INTO deleted VALUES(?)').run(id); this.bytes += Buffer.byteLength(id); this.budget();
  }
  close(): void { try { this.database?.close(); } finally { rmSync(this.directory,{recursive:true,force:true}); } }
}
