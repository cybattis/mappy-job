import { z } from "zod";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../../server/database.js";
import type { AdapterFailureDetails, CollectionManifest, Diagnostic } from "../source-ingestion/adapter.js";
import { SourceIngestionError, type SourceIngestionResult } from "../source-ingestion/ingest-source.js";
import { adapterFailureSchema } from "../source-ingestion/adapter-contract.js";
import { synchronizeFranceTravail } from "../source-ingestion/synchronize-france-travail.js";
import { withFranceTravailLock, isFranceTravailLocked } from "../source-ingestion/france-travail-lock.js";
import { refreshFranceTravailLifecycle } from "../source-ingestion/listing-lifecycle.js";
import { franceTravailPolicy } from "../source-ingestion/france-travail-policy.js";
import { evaluateSourcePermission } from "../source-ingestion/permission.js";
import { readFranceTravailCredentials } from "../source-ingestion/france-travail-credentials.js";
import type { DestinationDependencies } from "../source-ingestion/check-destination.js";
import { nextFranceTravailDay, yesterdayFranceTravailWindow } from "./france-travail-day.js";
import { pruneFailedRuns } from "../source-ingestion/failed-runs.js";

const SOURCE = "france-travail";
const CADENCE = 15 * 60_000;
const FRESHNESS = 24 * 60 * 60_000;
const emptyCounts = () => ({ fetched: 0, accepted: 0, quarantined: 0, updated: 0, withdrawn: 0 });
export type OperationReport = {
  runId: string; mode: "manual" | "scheduled"; scope: "complete" | "incremental";
  startedAt: string; completedAt: string | null; baseCheckpoint: string | null; checkpoint: string | null;
  attempts: number; retries: number; rateLimits: number; retryAfterSeconds: number | null; retryAfterUnsupported?: true;
  coverage: CollectionManifest["coverage"] | null; partitions: { expected: number; completed: number }; complete: boolean; committed: boolean;
  status: "running" | "completed" | "incomplete" | "failed";
  failure?: AdapterFailureDetails;
  counts: SourceIngestionResult["counts"]; ingestionRunId: string | null;
  progress?: { phase: "collecting" | "committing"; updatedAt: string };
  creationWindow?: { from: string; to: string; endExclusive?: true };
};
export type FranceTravailStatus = {
  sourceKey: typeof SOURCE; health: "healthy" | "degraded" | "stale" | "unconfigured" | "denied";
  running: boolean; lastCompleteAt: string | null; nextFreshnessDeadline: string | null;
  nextRunAt: string | null; counts: { available: number; stale: number; withdrawn: number; suppressed: number };
  lastError: string | null; lastRun: OperationReport | null;
};
type Options = {
  database: Kysely<DatabaseSchema>; env?: NodeJS.ProcessEnv; fetch?: typeof globalThis.fetch;
  destinationDependencies?: DestinationDependencies; signal?: AbortSignal; now?: () => Date;
  sleep?: (milliseconds: number, signal: AbortSignal) => Promise<void>; random?: () => number;
  onRunCompleted?: (report:OperationReport)=>Promise<void>;
};
const timestamp = z.iso.datetime({ offset: true }).max(128);
const checkpointSchema = z.union([z.iso.datetime({ offset: false }), z.iso.datetime({ offset: false, precision: -1 })]).refine((value) => value.length <= 64);
const boundedCount = z.number().int().min(0).max(2_000_000);
const coverageSchema = z.object({ method: z.literal("matching-traversals"), passes: z.literal(2),
  partitions: z.number().int().min(2).max(100_000_000), records: boundedCount, digest: z.string().regex(/^[0-9a-f]{64}$/) }).strict();
const operationSchema = z.object({
  runId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,239}$/), mode: z.enum(["manual", "scheduled"]),
  scope: z.enum(["complete", "incremental"]), startedAt: timestamp, completedAt: timestamp.nullable(),
  baseCheckpoint: checkpointSchema.nullable(), checkpoint: checkpointSchema.nullable(), attempts: z.number().int().min(0).max(4),
  retries: z.number().int().min(0).max(3), rateLimits: boundedCount, retryAfterSeconds: z.number().min(0).max(86_400).nullable(), retryAfterUnsupported: z.literal(true).optional(),
  coverage: coverageSchema.nullable(), partitions: z.object({ expected: boundedCount, completed: boundedCount }).strict(),
  complete: z.boolean(), committed: z.boolean(), status: z.enum(["running", "completed", "incomplete", "failed"]),
  counts: z.object({ fetched: boundedCount, accepted: boundedCount, quarantined: boundedCount, updated: boundedCount, withdrawn: boundedCount }).strict(),
  ingestionRunId: z.uuid().nullable(),
  progress: z.object({ phase: z.enum(["collecting", "committing"]), updatedAt: timestamp }).strict().optional(),
  creationWindow: z.object({ from: timestamp, to: timestamp, endExclusive:z.literal(true).optional() }).strict().optional(),
  failure: adapterFailureSchema.optional(),
}).strict();
const failureCodes: Record<AdapterFailureDetails["reason"], string> = {
  authentication: "FRANCE_TRAVAIL_AUTHENTICATION_FAILED", authorization: "FRANCE_TRAVAIL_API_ACCESS_DENIED",
  credentials: "FRANCE_TRAVAIL_CREDENTIALS_INVALID", request: "FRANCE_TRAVAIL_REQUEST_REJECTED",
  configuration: "FRANCE_TRAVAIL_CONFIGURATION_INVALID", timeout: "FRANCE_TRAVAIL_REQUEST_TIMEOUT",
  cancelled: "FRANCE_TRAVAIL_CANCELLED", network: "FRANCE_TRAVAIL_NETWORK_FAILED",
  redirect: "FRANCE_TRAVAIL_REDIRECT_REJECTED", "invalid-response": "FRANCE_TRAVAIL_RESPONSE_INVALID",
  http: "FRANCE_TRAVAIL_HTTP_FAILED", "coverage-incomplete": "FRANCE_TRAVAIL_COVERAGE_INCOMPLETE",
};
const expiredOperationSchema=z.object({expired:z.literal(true),retryAfterUnsupported:z.boolean()}).strict();
const errors = new Set(["FRANCE_TRAVAIL_CANCELLED", "FRANCE_TRAVAIL_SYNCHRONIZATION_DENIED", "FRANCE_TRAVAIL_CREDENTIALS_REQUIRED",
  "FRANCE_TRAVAIL_CREDENTIALS_INVALID", "FRANCE_TRAVAIL_BUSY", "FRANCE_TRAVAIL_SYNCHRONIZATION_FAILED", "FRANCE_TRAVAIL_INCOMPLETE", "FRANCE_TRAVAIL_RATE_LIMITED", "FRANCE_TRAVAIL_RATE_LIMIT_UNSUPPORTED",
  "FRANCE_TRAVAIL_DESTINATION_CHECK_FAILED", ...Object.values(failureCodes)]);
function readReport(value: unknown): OperationReport | null {
  const parsed = operationSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
const summarySchema = z.object({ scope: z.enum(["complete", "incremental"]), complete: z.boolean(),
  expectedPartitions: z.number().int().min(0).max(128), completedPartitions: z.number().int().min(0).max(128) }).strict();
const sourceReportSchema = z.object({ counts: operationSchema.shape.counts, checkpoint: checkpointSchema.nullable(), revision: z.number().int().nonnegative() }).strict();
const collectionSchema = z.object({ coverage: coverageSchema.optional(),
  expectedPartitions: z.array(z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/)).max(128),
  completedPartitions: z.array(z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/)).max(128),
});
const instant = (value: Date | null | undefined) => value?.toISOString() ?? null;
function errorCode(error: unknown, signal: AbortSignal): string {
  if (signal.aborted) return "FRANCE_TRAVAIL_CANCELLED";
  if (error instanceof SourceIngestionError && error.failure) return failureCodes[error.failure.reason];
  const message = error instanceof Error ? error.message : "";
  if (message === "Source destination check failed") return "FRANCE_TRAVAIL_DESTINATION_CHECK_FAILED";
  if (message.includes("denied") || message === "FRANCE_TRAVAIL_SYNCHRONIZATION_DENIED") return "FRANCE_TRAVAIL_SYNCHRONIZATION_DENIED";
  if (["FRANCE_TRAVAIL_CREDENTIALS_REQUIRED", "FRANCE_TRAVAIL_CREDENTIALS_INVALID", "FRANCE_TRAVAIL_BUSY", "FRANCE_TRAVAIL_RATE_LIMITED", "FRANCE_TRAVAIL_RATE_LIMIT_UNSUPPORTED"].includes(message)) return message;
  if (message.toLowerCase().includes("busy") || message.includes("locked")) return "FRANCE_TRAVAIL_BUSY";
  if (message.includes("cancelled")) return "FRANCE_TRAVAIL_CANCELLED";
  return "FRANCE_TRAVAIL_SYNCHRONIZATION_FAILED";
}
const retryable = (code: string, failure?: AdapterFailureDetails) => code === "FRANCE_TRAVAIL_HTTP_FAILED"
  ? failure?.httpStatus === undefined || failure.httpStatus === 429 || failure.httpStatus >= 500
  : ["FRANCE_TRAVAIL_SYNCHRONIZATION_FAILED", "FRANCE_TRAVAIL_NETWORK_FAILED", "FRANCE_TRAVAIL_REQUEST_TIMEOUT",
    "FRANCE_TRAVAIL_COVERAGE_INCOMPLETE", "FRANCE_TRAVAIL_DESTINATION_CHECK_FAILED"].includes(code);

export function createFranceTravailOperations(options: Options) {
  const { database } = options;
  const now = options.now ?? (() => new Date());
  const random = options.random ?? Math.random;
  const sleep = options.sleep ?? ((milliseconds: number, signal: AbortSignal) => delay(milliseconds, undefined, { signal }));
  let controller = new AbortController();
  let interval: ReturnType<typeof setInterval> | undefined;
  let active: Promise<OperationReport | null> | undefined;
  let background: Promise<OperationReport | null> | undefined;
  let dryRunActive: Promise<SourceIngestionResult> | undefined;
  const signal = () => options.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal;
  async function configured(db = database): Promise<"configured" | "unconfigured" | "denied"> {
    const entry = await db.selectFrom("source_registry").selectAll().where("source_key", "=", SOURCE).executeTakeFirst();
    if (!entry || evaluateSourcePermission(entry) !== "permitted" ||
      !["api.francetravail.io", ...franceTravailPolicy.permittedApplicationHostnames, ...franceTravailPolicy.permittedOriginalHostnames].every((required) =>
        entry.permitted_domains.split(",").map((domain) => domain.trim()).includes(required))) return "denied";
    try {
      const credentials = readFranceTravailCredentials(options.env);
      return credentials.clientId && credentials.clientSecret ? "configured" : "unconfigured";
    } catch { return "unconfigured"; }
  }
  async function stored(db = database) {
    return db.selectFrom("source_operation_state").selectAll().where("source_key", "=", SOURCE).executeTakeFirst();
  }
  async function persist(db: Kysely<DatabaseSchema>, report: OperationReport, lastError: string | null, next: Date | null) {
    const values = { source_key: SOURCE, operation_key: report.runId, report: JSON.stringify(report),
      last_error: lastError, next_run_at: next, updated_at: now() };
    await db.insertInto("source_operation_state").values(values).onConflict((conflict) => conflict.column("source_key")
      .doUpdateSet(values)).execute();
  }
  async function status(): Promise<FranceTravailStatus> {
    await pruneFailedRuns(database,now());
    // The worker persists lifecycle changes in bounded batches. A status read
    // must stay available when a large catalog ages out while the app was off.
    const lifecycle = sql<DatabaseSchema["job_listing"]["lifecycle"]>`case
      when expires_at is not null and expires_at<=${now()} then 'withdrawn'
      when lifecycle='available' and (last_observed_at<=${new Date(now().getTime()-FRESHNESS)} or last_observed_at>${now()}) then 'stale'
      else lifecycle end`;
    await database.updateTable("source_operation_state").set({ last_error: null }).where("source_key", "=", SOURCE)
      .where("updated_at", "<=", new Date(now().getTime() - FRESHNESS)).where("last_error", "is not", null)
      .where("last_error","!=","FRANCE_TRAVAIL_RATE_LIMIT_UNSUPPORTED").execute();
    const [state, operation, locked, gate, rows] = await Promise.all([
      database.selectFrom("source_sync_state").selectAll().where("source_key", "=", SOURCE).executeTakeFirst(),
      stored(), isFranceTravailLocked(database), configured(),
      database.selectFrom("job_listing").select([lifecycle.as("lifecycle"), sql<number>`count(*)::integer`.as("count"),
        sql<boolean>`bool_or(last_observed_at > ${new Date(now().getTime() - FRESHNESS)} and last_observed_at <= ${now()})`.as("current")])
        .where("source_key", "=", SOURCE).groupBy(sql`1`).execute(),
    ]);
    const last = readReport(operation?.report);
    const expired=expiredOperationSchema.safeParse(operation?.report);
    const lastError = last?.retryAfterUnsupported||expired.success&&expired.data.retryAfterUnsupported ? "FRANCE_TRAVAIL_RATE_LIMIT_UNSUPPORTED" :
      operation && operation.updated_at.getTime() > now().getTime() - FRESHNESS &&
      operation.last_error && errors.has(operation.last_error) ? operation.last_error : null;
    const corrupt = operation !== undefined && last === null&&!expired.success;
    const interrupted = last?.status === "running" && !locked;
    const lastCompleteAt = instant(state?.last_complete_at);
    const deadline = state?.last_complete_at ? new Date(state.last_complete_at.getTime() + FRESHNESS) : null;
    const stale = !deadline || deadline.getTime() <= now().getTime() || state!.last_complete_at!.getTime() > now().getTime();
    const counts = { available: 0, stale: 0, withdrawn: 0, suppressed: 0 };
    for (const row of rows) counts[row.lifecycle] = row.count;
    const currentListings = rows.some(row => row.lifecycle === "available" && row.current);
    return { sourceKey: SOURCE, running: locked, lastCompleteAt, nextFreshnessDeadline: instant(deadline),
      nextRunAt: instant(operation?.next_run_at), counts,
      health: gate !== "configured" ? gate : stale ? currentListings ? "degraded" : "stale" : lastError || interrupted || corrupt || last?.status === "incomplete" ? "degraded" : "healthy",
      lastError: interrupted ? "FRANCE_TRAVAIL_INTERRUPTED" : corrupt ? "FRANCE_TRAVAIL_INVALID_OPERATION_STATE" : lastError,
      lastRun: last ? { ...last, ...(interrupted ? { status: "failed" as const, complete: false, committed: false } : {}) } : null };
  }
  async function run(optionsRun: { mode?: "manual" | "scheduled"; runId?: string; scope?: "complete" | "incremental" } = {}): Promise<OperationReport> {
    const runId = optionsRun.runId ?? randomUUID();
    // Leave room for the bounded attempt suffix accepted by Source Ingestion.
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,239}$/.test(runId)) throw new Error("FRANCE_TRAVAIL_INVALID_RUN_ID");
    return withFranceTravailLock(database, async (reserved) => {
      const previous = await stored(reserved);
      const saved = readReport(previous?.report);
      const registry = await reserved.selectFrom("source_registry").select("source_key").where("source_key", "=", SOURCE).executeTakeFirst();
      if (!registry) throw new Error("FRANCE_TRAVAIL_SYNCHRONIZATION_DENIED");
      const requestedMode = optionsRun.mode ?? "manual";
      const requestedScope = optionsRun.scope === undefined ? undefined :
        optionsRun.scope === "complete" && saved && !saved.creationWindow ? "complete" : "incremental";
      const assertReplayPermission = async () => {
        const gate = await configured(reserved);
        if (gate === "denied") throw new Error("FRANCE_TRAVAIL_SYNCHRONIZATION_DENIED");
        if (gate === "unconfigured") throw new Error("FRANCE_TRAVAIL_CREDENTIALS_REQUIRED");
      };
      if (previous?.operation_key === runId && saved && saved.status !== "running") {
        await assertReplayPermission();
        if (saved.mode !== requestedMode || (requestedScope !== undefined && saved.scope !== requestedScope)) throw new Error("FRANCE_TRAVAIL_OPERATION_CONFLICT");
        return saved;
      }
      const attemptKeys = [1, 2, 3, 4].map((attempt) => `${runId}:attempt:${attempt}`);
      const history = await reserved.selectFrom("ingestion_run").selectAll().where("source_key", "=", SOURCE)
        .where("run_key", "in", attemptKeys).orderBy("started_at", "desc").execute();
      const historical = history.find((entry) => entry.status === "completed" || entry.status === "incomplete");
      if (historical) {
        await assertReplayPermission();
        const receipt = z.object({ sourceReport: sourceReportSchema, collectionSummary: summarySchema,
          collection: collectionSchema.optional() }).safeParse(historical.manifest);
        if (!receipt.success || !historical.completed_at) throw new Error("FRANCE_TRAVAIL_INVALID_OPERATION_STATE");
        if (historical.mode !== requestedMode || (requestedScope !== undefined && receipt.data.collectionSummary.scope !== requestedScope)) throw new Error("FRANCE_TRAVAIL_OPERATION_CONFLICT");
        const attempt = attemptKeys.indexOf(historical.run_key) + 1;
        let rateLimits = 0;
        for (const entry of history) {
          if (!Array.isArray(entry.diagnostics)) continue;
          for (const diagnostic of entry.diagnostics) {
            const parsed = z.object({ code: z.literal("rate-limit"), count: boundedCount }).strict().safeParse(diagnostic);
            if (parsed.success) rateLimits = Math.min(2_000_000, rateLimits + parsed.data.count);
          }
        }
        return { runId, mode: requestedMode, scope: receipt.data.collectionSummary.scope, startedAt: historical.started_at.toISOString(),
          completedAt: historical.completed_at.toISOString(), baseCheckpoint: historical.base_checkpoint,
          checkpoint: receipt.data.sourceReport.checkpoint, attempts: attempt, retries: attempt - 1,
          rateLimits, retryAfterSeconds: null, coverage: receipt.data.collection?.coverage ?? null,
          partitions: { expected: receipt.data.collectionSummary.expectedPartitions, completed: receipt.data.collectionSummary.completedPartitions },
          complete: historical.status === "completed", committed: true, status: historical.status === "completed" ? "completed" : "incomplete",
          counts: receipt.data.sourceReport.counts, ingestionRunId: historical.id };
      }
      if (saved?.retryAfterUnsupported || previous?.last_error === "FRANCE_TRAVAIL_RATE_LIMIT_UNSUPPORTED") {
        throw new Error("FRANCE_TRAVAIL_RATE_LIMIT_UNSUPPORTED");
      }
      if (previous?.last_error === "FRANCE_TRAVAIL_RATE_LIMITED" && previous.next_run_at && previous.next_run_at.getTime() > now().getTime()) {
        throw new Error("FRANCE_TRAVAIL_RATE_LIMITED");
      }
      const current = await reserved.selectFrom("source_sync_state").selectAll().where("source_key", "=", SOURCE).executeTakeFirst();
      const creationWindow = yesterdayFranceTravailWindow(now());
      const report: OperationReport = { runId, mode: optionsRun.mode ?? "manual", scope: "incremental",
        creationWindow,
        startedAt: now().toISOString(), completedAt: null, baseCheckpoint: current?.checkpoint ?? null,
        checkpoint: current?.checkpoint ?? null, attempts: 0, retries: 0, rateLimits: 0, retryAfterSeconds: null,
        coverage: null, partitions: { expected: 0, completed: 0 }, complete: false, committed: false, status: "running", counts: emptyCounts(), ingestionRunId: null };
      let lastError: string | null = previous?.last_error && errors.has(previous.last_error) ? previous.last_error :
        saved?.status === "incomplete" ? "FRANCE_TRAVAIL_INCOMPLETE" : saved?.status === "failed" || saved?.status === "running" ?
          "FRANCE_TRAVAIL_SYNCHRONIZATION_FAILED" : null;
      let deferredUntil: Date | null = null;
      const abort = signal();
      for (let attempt = 1; attempt <= 3; attempt++) {
        report.attempts = attempt; report.retries = attempt - 1;
        delete report.failure;
        report.counts = emptyCounts(); report.ingestionRunId = null;
        report.progress = { phase: "collecting", updatedAt: now().toISOString() };
        let lastProgressWrite = now().getTime();
        let attemptHint: number | null = null;
        let unsupportedHint = false;
        await persist(reserved, report, lastError, null);
        try {
          abort.throwIfAborted();
          const result = await synchronizeFranceTravail({ ...options, database: reserved, runId: `${runId}:attempt:${attempt}`,
            mode: report.mode, scope: report.scope, creationWindow, signal: abort, transportRetryLimit: 2,
            onProgress: async (progress) => {
              const phaseChanged = progress.phase !== report.progress?.phase;
              report.counts = { ...progress.counts };
              report.progress = { phase: progress.phase, updatedAt: now().toISOString() };
              // Persist completed work, not a timer heartbeat. Coverage requests
              // also report activity when no new observations are emitted.
              if (phaseChanged || now().getTime() - lastProgressWrite >= 5_000) {
                // The nested synchronization owns the reserved connection;
                // report through the pool so this callback cannot wait on itself.
                await persist(database, report, lastError, null);
                lastProgressWrite = now().getTime();
              }
            },
            onDiagnostic: (diagnostic: Diagnostic) => {
              // The transport is honoring this request's hint; it must not
              // delay an unrelated whole-run retry after a later failure.
              if (diagnostic.code === "retry") attemptHint = null;
              if (diagnostic.code === "rate-limit") report.rateLimits = Math.min(2_000_000, report.rateLimits + 1);
              if (diagnostic.retryAfterUnsupported) { unsupportedHint = true; report.retryAfterUnsupported = true; report.retryAfterSeconds = null; }
              if (diagnostic.code === "rate-limit" && diagnostic.retryAfterSeconds !== undefined) {
                attemptHint = Math.min(86_400, Math.max(0, diagnostic.retryAfterSeconds));
                report.retryAfterSeconds = attemptHint;
              }
            } });
          report.counts = result.counts; report.checkpoint = result.checkpoint; report.complete = result.complete;
          report.committed = true; report.status = result.status === "completed" ? "completed" : "incomplete";
          report.ingestionRunId = result.runId;
          const receipt = result.runId ? await reserved.selectFrom("ingestion_run").select("manifest").where("id", "=", result.runId).executeTakeFirst() : undefined;
          const manifest = z.object({ collection: collectionSchema }).safeParse(receipt?.manifest);
          report.coverage = manifest.success ? manifest.data.collection.coverage ?? null : null;
          const summary = z.object({ collectionSummary: summarySchema }).safeParse(receipt?.manifest);
          report.partitions = summary.success ? { expected: summary.data.collectionSummary.expectedPartitions,
            completed: summary.data.collectionSummary.completedPartitions } : manifest.success ? {
              expected: manifest.data.collection.expectedPartitions.length, completed: manifest.data.collection.completedPartitions.length,
            } : { expected: 0, completed: 0 };
          if (!result.complete) lastError = "FRANCE_TRAVAIL_INCOMPLETE";
          else lastError = null;
          break;
        } catch (error) {
          lastError = errorCode(error, abort);
          if (error instanceof SourceIngestionError && error.failure) report.failure = { ...error.failure };
          if (report.committed) break;
          const failed = await reserved.selectFrom("ingestion_run").select(["id", "fetched_count", "accepted_count", "quarantined_count"])
            .where("source_key", "=", SOURCE).where("run_key", "=", `${runId}:attempt:${attempt}`).executeTakeFirst();
          if (failed) {
            report.ingestionRunId = failed.id;
            report.counts = { fetched: failed.fetched_count, accepted: failed.accepted_count,
              quarantined: failed.quarantined_count, updated: 0, withdrawn: 0 };
          }
          if (retryable(lastError, report.failure) && unsupportedHint) { lastError = "FRANCE_TRAVAIL_RATE_LIMIT_UNSUPPORTED"; break; }
          if (retryable(lastError, report.failure) && attemptHint !== null &&
              (attemptHint > 2 || lastError === "FRANCE_TRAVAIL_HTTP_FAILED")) {
            lastError = "FRANCE_TRAVAIL_RATE_LIMITED";
            deferredUntil = new Date(now().getTime() + attemptHint * 1_000);
            break;
          }
          // HTTP, timeout and network retries already ran against the same request in the transport.
          // Replaying collection here would discard and repeat all prepared work.
          if (attempt === 3 || !retryable(lastError, report.failure) || ["FRANCE_TRAVAIL_HTTP_FAILED", "FRANCE_TRAVAIL_REQUEST_TIMEOUT", "FRANCE_TRAVAIL_NETWORK_FAILED"].includes(lastError)) break;
          const jitter = 1 + Math.min(1, Math.max(0, random())) * 100;
          const milliseconds = Math.min(2_000, Math.max(250 * 2 ** (attempt - 1) + jitter, (attemptHint ?? 0) * 1_000));
          await persist(reserved, report, lastError, null);
          try { await sleep(milliseconds, abort); } catch { lastError = "FRANCE_TRAVAIL_CANCELLED"; break; }
        }
      }
      if (!report.committed) report.status = "failed";
      report.completedAt = now().toISOString();
      let next: Date | null = lastError === "FRANCE_TRAVAIL_RATE_LIMIT_UNSUPPORTED" ? null :
        new Date(Math.max(now().getTime() + CADENCE, deferredUntil?.getTime() ?? 0));
      if (report.committed && report.complete && next) next = nextFranceTravailDay(new Date(report.startedAt));
      await persist(reserved, report, lastError, next);
      await options.onRunCompleted?.(report).catch(()=>undefined);
      return report;
    });
  }
  function runNow(runOptions: Parameters<typeof run>[0] = {}) {
    if (active||dryRunActive) return Promise.reject(new Error("FRANCE_TRAVAIL_BUSY"));
    const pending = run(runOptions).catch((error: unknown) => {
      if (error instanceof Error && ["FRANCE_TRAVAIL_INVALID_RUN_ID", "FRANCE_TRAVAIL_OPERATION_CONFLICT", "FRANCE_TRAVAIL_INVALID_OPERATION_STATE"].includes(error.message)) throw error;
      throw new Error(errorCode(error, signal()));
    });
    active = pending;
    void pending.finally(() => { if (active === pending) active = undefined; }).catch(() => undefined);
    return pending;
  }
  function dryRun(){
    if(active||dryRunActive)return Promise.reject(new Error("FRANCE_TRAVAIL_BUSY"));
    const pending=withFranceTravailLock(database,async reserved=>{
      if(await configured(reserved)!=="configured")throw new Error("FRANCE_TRAVAIL_SYNCHRONIZATION_DENIED");
      const previous=await stored(reserved);
      if(readReport(previous?.report)?.retryAfterUnsupported||previous?.last_error==="FRANCE_TRAVAIL_RATE_LIMIT_UNSUPPORTED"||
        (previous?.last_error==="FRANCE_TRAVAIL_RATE_LIMITED"&&previous.next_run_at&&previous.next_run_at>now()))throw new Error("FRANCE_TRAVAIL_RATE_LIMITED");
      return synchronizeFranceTravail({...options,database:reserved,runId:randomUUID(),mode:"dry-run",creationWindow:yesterdayFranceTravailWindow(now()),signal:signal(),transportRetryLimit:2});
    });
    dryRunActive=pending;void pending.finally(()=>{if(dryRunActive===pending)dryRunActive=undefined}).catch(()=>undefined);return pending;
  }
  async function tick(): Promise<OperationReport | null> {
    await refreshFranceTravailLifecycle(database, now());
    if (active || controller.signal.aborted || options.signal?.aborted || await configured() !== "configured") return null;
    const operation = await stored();
    if (readReport(operation?.report)?.retryAfterUnsupported || operation?.last_error === "FRANCE_TRAVAIL_RATE_LIMIT_UNSUPPORTED") return null;
    // Persisted cooldown wins over an overdue full view, including after restart.
    if (operation?.next_run_at && operation.next_run_at.getTime() > now().getTime()) return null;
    try { return await runNow({ mode: "scheduled", scope: "incremental" }); }
    catch (error) { if (errorCode(error, signal()) === "FRANCE_TRAVAIL_BUSY") return null; throw error; }
  }
  function start() {
    if (interval) return;
    if (controller.signal.aborted) controller = new AbortController();
    const schedule = () => {
      if (background) return;
      const pending = tick(); background = pending;
      void pending.finally(() => { if (background === pending) background = undefined; }).catch(() => undefined);
    };
    schedule();
    interval = setInterval(schedule, 60_000);
    interval.unref();
  }
  async function stop() {
    if (interval) clearInterval(interval);
    interval = undefined; controller.abort();
    await Promise.all([active?.catch(() => undefined), background?.catch(() => undefined),dryRunActive?.catch(()=>undefined)]);
  }
  return { status, runNow, dryRun, tick, start, stop };
}
