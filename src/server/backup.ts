import * as fs from "node:fs/promises";
import * as path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import pg from "pg";
import { z } from "zod";
import { currentSchemaMigration } from "./migrations/version.js";

const execFileAsync = promisify(execFile);

export type BackupStateResult =
  | { state: "verified"; createdAt: string; path: string }
  | { state: "missing" | "invalid" };

export interface FindLatestBackupOptions {
  backupDir: string;
  verifyBackup?: (filePath: string) => Promise<void>;
}

const verifiedReceipts=new Map<string,string>();
export const verifyPgRestore = async (filePath: string): Promise<void> => {
  const archive=await fs.lstat(filePath);const receipt=await fs.lstat(`${filePath}.verified.json`);
  if(!archive.isFile()||!receipt.isFile())throw new Error("Backup must be a regular file");
  const fingerprint=JSON.stringify([archive.dev,archive.ino,archive.size,archive.mtimeMs,archive.ctimeMs,receipt.dev,receipt.ino,receipt.size,receipt.mtimeMs,receipt.ctimeMs]);
  if(verifiedReceipts.get(filePath)===fingerprint)return;
  const proof=proofSchema.parse(JSON.parse(await fs.readFile(`${filePath}.verified.json`,"utf8")));
  if(proof.sha256!==await archiveDigest(filePath))throw new Error("Backup verification receipt does not match archive");
  await execFileAsync("pg_restore", ["-l", filePath], {timeout:10_000});
  verifiedReceipts.set(filePath,fingerprint);
  if(verifiedReceipts.size>16)verifiedReceipts.delete(verifiedReceipts.keys().next().value!);
};

const proofSchema=z.object({version:z.literal(1),sha256:z.string().regex(/^[a-f0-9]{64}$/),restoredAt:z.iso.datetime(),tables:z.number().int().nonnegative(),migration:z.string().max(100).nullable()}).strict();
const archiveDigest=async(file:string)=>{const digest=createHash("sha256");for await(const chunk of createReadStream(file))digest.update(chunk);return digest.digest("hex")};
export type RestoreProcess=(file:string,databaseUrl:string)=>Promise<void>;
const restoreProcess:RestoreProcess=async(file,databaseUrl)=>{
  const invocation=pgDumpInvocation(databaseUrl,file);
  await execFileAsync("pg_restore",["--exit-on-error","--single-transaction","--no-owner","--no-acl","-d",invocation.args[2],file],{env:invocation.env,timeout:120_000});
};

/** Restore to a newly created disposable database. Never writes to the application database. */
export async function verifyBackupRestore(databaseUrl:string,file:string,restore:RestoreProcess=restoreProcess){
  const name=`mappy_verify_${randomUUID().replaceAll("-","")}`;
  const admin=new pg.Client({connectionString:databaseUrl,connectionTimeoutMillis:5000,query_timeout:150_000});
  const cloneUrl=new URL(databaseUrl);cloneUrl.pathname=`/${name}`;
  let created=false;
  try{
    await admin.connect();await admin.query(`create database "${name}" template template0`);created=true;
    await restore(file,cloneUrl.toString());
    const clone=new pg.Client({connectionString:cloneUrl.toString(),connectionTimeoutMillis:5000,query_timeout:10_000});
    try{
      await clone.connect();
      const result=await clone.query<{count:string}>("select count(*)::text as count from information_schema.tables where table_schema='public' and table_type='BASE TABLE'");
      // Reading all restored tables catches inaccessible or broken relations as well as process failures.
      const relations=await clone.query<{name:string}>("select tablename as name from pg_tables where schemaname='public'");
      for(const row of relations.rows)await clone.query(`select 1 from public."${row.name.replaceAll('"','""')}" limit 1`);
      const migrations=relations.rows.some(row=>row.name==="kysely_migration")?await clone.query<{name:string}>("select name from kysely_migration order by name desc limit 1"):undefined;
      return {version:1 as const,sha256:await archiveDigest(file),restoredAt:new Date().toISOString(),tables:Number(result.rows[0].count),migration:migrations?.rows[0]?.name??null};
    }finally{await clone.end().catch(()=>undefined)}
  }catch{throw new Error("Disposable backup restore failed")}
  finally{
    let cleaned=true;
    if(created)await admin.query(`drop database "${name}" with (force)`).catch(()=>{cleaned=false});
    await admin.end().catch(()=>undefined);
    if(!cleaned)throw new Error("Disposable backup cleanup failed");
  }
}

export const pruneBackups = async (
  backupDir: string,
  keepCount: number = 7,
  protectedBackup?: string
): Promise<string[]> => {
  if (!Number.isSafeInteger(keepCount) || keepCount < 1) {
    throw new Error("Backup retention count must be a positive integer");
  }
  let entries: string[];
  try {
    entries = await fs.readdir(backupDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }

  let dumpFiles = entries.filter((file) => file.endsWith(".dump"));
  const protectedPath = protectedBackup === undefined ? undefined : path.resolve(protectedBackup);
  if (protectedPath !== undefined &&
      !dumpFiles.some((file) => path.resolve(backupDir, file) === protectedPath)) {
    throw new Error("Protected backup is missing from retention directory");
  }
  if(protectedPath&&await fs.stat(`${protectedPath}.verified.json`).then(()=>true,()=>false)){
    // An invalid or legacy archive must never displace one of seven restore-proven copies.
    const verified:string[]=[];
    for(const file of dumpFiles){try{await verifyPgRestore(path.join(backupDir,file));verified.push(file)}catch{}}
    if(!verified.some(file=>path.resolve(backupDir,file)===protectedPath))throw new Error("Protected backup is not verified");
    dumpFiles=verified;
  }
  if (dumpFiles.length <= keepCount) {
    return [];
  }

  const fileStats = await Promise.all(
    dumpFiles.map(async (fileName) => {
      const fullPath = path.join(backupDir, fileName);
      const stat = await fs.stat(fullPath);
      return { path: fullPath, mtimeMs: stat.mtimeMs };
    })
  );

  fileStats.sort((a, b) => b.mtimeMs - a.mtimeMs || b.path.localeCompare(a.path));

  const candidates = fileStats.filter((file) => path.resolve(file.path) !== protectedPath);
  const toRemove = candidates.slice(protectedPath === undefined ? keepCount : keepCount - 1);
  await Promise.all(toRemove.map(async(file)=>{await fs.unlink(file.path);await fs.rm(`${file.path}.verified.json`,{force:true})}));

  return toRemove.map((f) => f.path);
};

export type PgBackupOperations = {
  dump: (databaseUrl: string, filePath: string) => Promise<void>;
  verify: (filePath: string) => Promise<void>;
};

// Keep credentials out of process arguments; pg_dump reads its password from libpq's environment.
export const pgDumpInvocation = (databaseUrl: string, filePath: string) => {
  const parsed = new URL(databaseUrl);
  if (!["postgres:", "postgresql:"].includes(parsed.protocol) || parsed.searchParams.has("password")) {
    throw new Error("Unsupported backup connection string");
  }
  const password = decodeURIComponent(parsed.password);
  parsed.password = "";
  return {
    args: ["-Fc", "-d", parsed.toString(), "-f", filePath],
    env: { ...process.env, PGPASSWORD: password },
  };
};

const pgBackupOperations: PgBackupOperations = {
  dump: async (databaseUrl, filePath) => {
    const { args, env } = pgDumpInvocation(databaseUrl, filePath);
    await execFileAsync("pg_dump", args, { env, timeout:120_000 });
  },
  verify: verifyPgRestore,
};

export const createPgDumpBackup = async (
  databaseUrl: string,
  backupDir: string,
  operations?: PgBackupOperations
): Promise<string> => {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filePath = path.join(backupDir, `backup-${timestamp}-${randomUUID()}.dump`);
  const partialPath = `${filePath}.partial`;
  let stage = "directory creation";
  let published=false;
  const selected=operations??pgBackupOperations;
  try {
    await fs.mkdir(backupDir, { recursive: true });
    stage = "dump";
    await selected.dump(databaseUrl, partialPath);
    stage = "verification";
    const proof=operations?undefined:await verifyBackupRestore(databaseUrl,partialPath);
    if(operations)await operations.verify(partialPath);
    stage = "publication";
    await fs.chmod(partialPath,0o600);
    // Readers and retention see only completed, structurally checked archives.
    await fs.rename(partialPath, filePath);
    published=true;
    if(proof){
      const receipt=`${filePath}.verified.json`;
      await fs.writeFile(`${receipt}.partial`,JSON.stringify(proof),{mode:0o600,flag:"wx"});
      await fs.rename(`${receipt}.partial`,receipt);
    }
    // Retention belongs to the caller, after all additional acceptance checks pass.
    return filePath;
  } catch {
    await fs.rm(partialPath, { force: true }).catch(() => undefined);
    await fs.rm(`${filePath}.verified.json.partial`,{force:true}).catch(()=>undefined);
    if(published)await fs.rm(filePath,{force:true}).catch(()=>undefined);
    // Process errors may contain the database URL and password; never propagate them.
    throw new Error(`Database backup failed during ${stage}`);
  }
};

export async function listVerifiedBackups(backupDir:string){
  const names=await fs.readdir(backupDir).catch(()=>[] as string[]);
  const items=[] as {name:string;restoredAt:string;migration:string|null}[];
  for(const name of names.filter(name=>/^backup-[A-Za-z0-9-]+\.dump$/.test(name))){
    try{const file=path.join(backupDir,name);await verifyPgRestore(file);const proof=proofSchema.parse(JSON.parse(await fs.readFile(`${file}.verified.json`,"utf8")));items.push({name,restoredAt:proof.restoredAt,migration:proof.migration})}catch{/* Invalid and unfinished archives never become restore choices. */}
  }
  return items.sort((a,b)=>b.restoredAt.localeCompare(a.restoredAt));
}

/** Caller must exclude canonical writers with withExclusiveMaintenance before replacement. */
export async function restoreApplicationBackup(databaseUrl:string,backupDir:string,name:string){
  if(!/^backup-[A-Za-z0-9-]+\.dump$/.test(name))throw new RangeError("Choose a verified backup");
  const file=path.join(backupDir,name);await verifyPgRestore(file);
  const proof=proofSchema.parse(JSON.parse(await fs.readFile(`${file}.verified.json`,"utf8")));
  if(proof.migration!==currentSchemaMigration)throw new RangeError("This backup requires the offline migration recovery procedure");
  const recovery=await createPgDumpBackup(databaseUrl,backupDir);
  try{
    const invocation=pgDumpInvocation(databaseUrl,file);
    await execFileAsync("pg_restore",["--clean","--if-exists","--exit-on-error","--single-transaction","--no-owner","--no-acl","-d",invocation.args[2],file],{env:invocation.env,timeout:120_000});
    await pruneBackups(backupDir,7,recovery);
  }catch{throw new Error("Database restore failed; pre-restore recovery backup was retained")}
}

export const findLatestBackup = async (
  options: FindLatestBackupOptions
): Promise<BackupStateResult> => {
  const { backupDir, verifyBackup = verifyPgRestore } = options;

  let entries: string[];
  try {
    entries = await fs.readdir(backupDir);
  } catch {
    return { state: "missing" };
  }

  const dumpFiles = entries.filter((file) => file.endsWith(".dump"));
  if (dumpFiles.length === 0) {
    return { state: "missing" };
  }

  const fileStats = await Promise.all(
    dumpFiles.map(async (fileName) => {
      const fullPath = path.join(backupDir, fileName);
      const stat = await fs.stat(fullPath);
      return { path: fullPath, mtimeMs: stat.mtimeMs, mtime: stat.mtime };
    })
  );

  fileStats.sort((a, b) => b.mtimeMs - a.mtimeMs || b.path.localeCompare(a.path));
  for(const newest of fileStats){try {
    await verifyBackup(newest.path);
    return {
      state: "verified",
      createdAt: newest.mtime.toISOString(),
      path: newest.path,
    };
  } catch { /* Keep looking for a usable retained recovery copy. */ }}
  return { state:"invalid" };
};
