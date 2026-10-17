import * as fs from "node:fs/promises";
import * as path from "node:path";
import { sql, type Kysely } from "kysely";
import { z } from "zod";
import type { DatabaseSchema } from "../../server/database.js";
import type { AppConfig } from "../../server/config.js";
import {
  createPgDumpBackup,
  listVerifiedBackups,
  pruneBackups,
  restoreApplicationBackup,
} from "../../server/backup.js";
import {
  withExclusiveMaintenance,
  withSourceLock,
  type LiveSourceKey,
} from "../source-ingestion/source-lock.js";
import {
  evaluateSourcePermission,
  isValidSourceRegistryEntry,
} from "../source-ingestion/permission.js";
import {
  prepareObservation,
  type PreparationPolicy,
} from "../source-ingestion/prepare-observation.js";
import { franceTravailPolicy } from "../source-ingestion/france-travail-policy.js";
import { refreshListingLifecycle } from "../source-ingestion/listing-lifecycle.js";
import { writeResolvedLocationClaim } from "../geography/resolve-location.js";
import { lockGrouping } from "../grouping/grouping.js";
import type {
  createFranceTravailOperations,
  OperationReport,
} from "./france-travail-operations.js";
import {
  maintenanceActionSchema,
  writeOperationalLog,
} from "./operational-log.js";

const sourceSchema = z.enum(["france-travail", "la-bonne-alternance"]);
export const systemActionSchema = z
  .object({
    action: maintenanceActionSchema,
    sourceKey: sourceSchema.optional(),
    backup: z.string().max(160).optional(),
    confirmation: z.string().max(200).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      [
        "run-now",
        "dry-run",
        "retry",
        "reprocess-normalization",
        "reset-source",
        "pause-source",
        "resume-source",
      ].includes(value.action) &&
      !value.sourceKey
    )
      context.addIssue({ code: "custom", message: "Choose a Source" });
    if (
      value.action === "restore-backup" &&
      (!value.backup || value.confirmation !== `RESTORE ${value.backup}`)
    )
      context.addIssue({
        code: "custom",
        message: "Confirm the selected backup",
      });
  });
const fileBytes = async (directory: string) => {
  let total = 0;
  for (const name of await fs.readdir(directory).catch(() => [] as string[])) {
    const stat = await fs
      .lstat(path.join(directory, name))
      .catch(() => undefined);
    if (stat?.isFile()) total += stat.size;
  }
  return total;
};
const exactRule = (raw: unknown, domains: string[]) => {
  if (typeof raw !== "string") return [];
  try {
    const url = new URL(raw);
    if (!domains.includes(url.hostname)) return [];
    return [
      {
        hostname: url.hostname,
        path: new RegExp(
          `^${url.pathname.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
        ),
      },
    ];
  } catch {
    return [];
  }
};

export function createSystemOperations(options: {
  database: Kysely<DatabaseSchema>;
  config: AppConfig;
  sourceOperations: ReturnType<typeof createFranceTravailOperations>;
  signal?: AbortSignal;
}) {
  const { database, config, sourceOperations } = options;
  const logDirectory = path.join(config.BACKUP_DIR, "operations-logs");
  let logFailed = false;
  let backupFailed = false;
  let nextBackupAttempt = 0;
  const log = async (event: Parameters<typeof writeOperationalLog>[2]) => {
    try {
      await writeOperationalLog(database, logDirectory, event);
      logFailed = false;
    } catch {
      logFailed = true;
    }
  };
  const active = new Map<string, Promise<unknown>>();
  let backupActive: Promise<void> | undefined;
  const source = async (key: LiveSourceKey, connection = database) => {
    const entry = await connection
      .selectFrom("source_registry")
      .selectAll()
      .where("source_key", "=", key)
      .executeTakeFirst();
    if (!entry || evaluateSourcePermission(entry) !== "permitted")
      throw new RangeError(
        "Source approval and permitted operations are required",
      );
    return entry;
  };
  async function dailyBackup(report: OperationReport | null) {
    if (!report?.committed || backupActive || Date.now() < nextBackupAttempt)
      return;
    const pending = database.connection().execute(async (connection) => {
      const lock = await sql<{
        locked: boolean;
      }>`select pg_try_advisory_lock(736279,36) as locked`.execute(connection);
      if (!lock.rows[0]?.locked) return;
      try {
        const day = new Date().toISOString().slice(0, 10);
        const marker = path.join(config.BACKUP_DIR, "daily-backup.json");
        const saved = await fs
          .readFile(marker, "utf8")
          .then((value) =>
            z
              .object({ day: z.string(), backup: z.string() })
              .strict()
              .parse(JSON.parse(value)),
          )
          .catch(() => null);
        if (
          saved?.day === day &&
          (await listVerifiedBackups(config.BACKUP_DIR)).some(
            (backup) => backup.name === saved.backup,
          )
        )
          return;
        const file = await createPgDumpBackup(
          config.DATABASE_URL,
          config.BACKUP_DIR,
        );
        await pruneBackups(config.BACKUP_DIR, 7, file);
        await fs.writeFile(
          `${marker}.partial`,
          JSON.stringify({ day, backup: path.basename(file) }),
          { mode: 0o600 },
        );
        await fs.rename(`${marker}.partial`, marker);
        backupFailed = false;
        nextBackupAttempt = 0;
        await log({ event: "daily-backup-completed" });
      } catch {
        backupFailed = true;
        nextBackupAttempt = Date.now() + 15 * 60_000;
        await log({ event: "daily-backup-failed" });
      } finally {
        await sql`select pg_advisory_unlock(736279,36)`.execute(connection);
      }
    });
    backupActive = pending;
    try {
      await pending;
    } finally {
      if (backupActive === pending) backupActive = undefined;
    }
  }
  async function status() {
    const [
      france,
      registry,
      states,
      counts,
      backups,
      bytes,
      backupBytes,
      logBytes,
      cooldowns,
    ] = await Promise.all([
      sourceOperations.status(),
      database
        .selectFrom("source_registry")
        .selectAll()
        .where("source_key", "in", ["france-travail", "la-bonne-alternance"])
        .execute(),
      database
        .selectFrom("source_sync_state")
        .selectAll()
        .where("source_key", "in", ["france-travail", "la-bonne-alternance"])
        .execute(),
      database
        .selectFrom("job_listing")
        .select([
          "source_key",
          "lifecycle",
          sql<number>`count(*)::int`.as("count"),
        ])
        .groupBy(["source_key", "lifecycle"])
        .execute(),
      listVerifiedBackups(config.BACKUP_DIR),
      sql<{
        bytes: string;
      }>`select pg_database_size(current_database())::text as bytes`.execute(
        database,
      ),
      fileBytes(config.BACKUP_DIR),
      fileBytes(logDirectory),
      database
        .selectFrom("destination_host_cooldown")
        .selectAll()
        .where((eb) =>
          eb.or([
            eb("unsupported", "=", true),
            eb("retry_at", ">", new Date()),
          ]),
        )
        .execute(),
    ]);
    const lba = registry.find(
      (row) => row.source_key === "la-bonne-alternance",
    );
    const state = states.find(
      (row) => row.source_key === "la-bonne-alternance",
    );
    const deadline = state?.source_view_updated_at
      ? new Date(state.source_view_updated_at.getTime() + 36 * 3_600_000)
      : null;
    const lbaCounts = { available: 0, stale: 0, withdrawn: 0, suppressed: 0 };
    for (const row of counts)
      if (row.source_key === "la-bonne-alternance")
        lbaCounts[row.lifecycle] = row.count;
    const lbaHealth =
      !lba || evaluateSourcePermission(lba) !== "permitted"
        ? "denied"
        : !config.LA_BONNE_ALTERNANCE_API_KEY
          ? "unconfigured"
          : !deadline ||
              deadline <= new Date() ||
              !state?.source_view_updated_at ||
              state.source_view_updated_at > new Date() ||
              !state.last_complete_at ||
              state.last_complete_at > new Date() ||
              state.last_complete_at.getTime() <= Date.now() - 36 * 3_600_000
            ? "stale"
            : "healthy";
    const dataBytes =
      Number(bytes.rows[0]?.bytes ?? 0) + backupBytes + logBytes;
    const filesystem = await fs.statfs(config.BACKUP_DIR).catch(() => null);
    return {
      checkedAt: new Date().toISOString(),
      running: active.size > 0,
      busySources: [...active.keys()],
      sources: [
        france,
        {
          sourceKey: "la-bonne-alternance",
          health: lbaHealth,
          running: false,
          lastCompleteAt: state?.last_complete_at?.toISOString() ?? null,
          nextFreshnessDeadline: deadline?.toISOString() ?? null,
          nextRunAt: null,
          counts: lbaCounts,
          lastError: null,
          lastRun: null,
          collection: "Production adapter awaits ticket 28",
        },
      ],
      registry: registry.map((row) => ({
        sourceKey: row.source_key,
        permission: row.permission_status,
        termsVersion: row.terms_version,
        termsInformational: true,
        operations: row.allowed_operations,
        domains: row.permitted_domains,
        cadence: row.cadence,
      })),
      disk: {
        databaseBytes: Number(bytes.rows[0]?.bytes ?? 0),
        backupBytes,
        logBytes,
        dataBytes,
        warning: dataBytes >= 10_000_000_000,
        warningThresholdBytes: 10_000_000_000,
        availableBytes: filesystem
          ? filesystem.bavail * filesystem.bsize
          : null,
      },
      destinationCooldowns: cooldowns.map((row) => ({
        sourceKey: row.source_key,
        hostname: row.hostname,
        retryAt: row.retry_at?.toISOString() ?? null,
        unsupported: row.unsupported,
      })),
      backups,
      backupRunning: Boolean(backupActive),
      backupRetryAt: nextBackupAttempt
        ? new Date(nextBackupAttempt).toISOString()
        : null,
      logWarning: logFailed ? "Operational logging unavailable" : null,
      backupWarning: backupFailed
        ? "Daily backup failed; previous verified backups remain available"
        : backups.length === 0
          ? "No disposable-restore-verified backup is available"
          : Date.parse(backups[0].restoredAt) < Date.now() - 36 * 3_600_000
            ? "Latest verified backup is older than 36 hours"
            : null,
    };
  }
  async function reprocess(key: LiveSourceKey) {
    let changed = 0;
    await withSourceLock(database, key, async (connection) => {
      let cursor: string | undefined;
      while (true) {
        options.signal?.throwIfAborted();
        const entry = await source(key, connection);
        let query = connection
          .selectFrom("job_listing")
          .selectAll()
          .where("source_key", "=", key)
          .where("original_values", "is not", null);
        if (cursor) query = query.where("id", ">", cursor);
        const rows = await query.orderBy("id").limit(500).execute();
        if (!rows.length) break;
        await connection.transaction().execute(async (tx) => {
          await lockGrouping(tx);
          await source(key, tx);
          for (const row of rows) {
            options.signal?.throwIfAborted();
            const original = row.original_values as Record<string, unknown>;
            const domains = entry.permitted_domains
              .split(",")
              .map((value) => value.trim());
            const applications = Array.isArray(original.applicationUrls)
              ? original.applicationUrls
              : [];
            const policy: PreparationPolicy =
              key === "france-travail"
                ? franceTravailPolicy
                : {
                    permittedApplicationHostnames: domains,
                    permittedOriginalHostnames: domains,
                    applicationUrlRules: applications.flatMap((raw) =>
                      exactRule(raw, domains),
                    ),
                    originalUrlRules: exactRule(original.originalUrl, domains),
                  };
            const prepared = prepareObservation(
              {
                kind: "listing",
                sourceListingId: row.source_listing_id,
                values: original,
              },
              policy,
            );
            if (prepared.kind !== "listing") continue;
            const date = (field: string) =>
              prepared.normalization[field]?.status === "known"
                ? (prepared.normalization[field].value ?? null)
                : null;
            await tx
              .updateTable("job_listing")
              .set({
                normalized_values: JSON.stringify({
                  publishedAt: date("publishedAt"),
                  updatedAt: date("updatedAt"),
                  expiresAt: date("expiresAt"),
                  workLocationMode: prepared.originals.workLocationMode,
                }),
                normalization_metadata: JSON.stringify(prepared.normalization),
                transformation_version: "prepare-v2",
                published_at: date("publishedAt"),
                expires_at: date("expiresAt"),
              })
              .where("id", "=", row.id)
              .execute();
            await tx
              .deleteFrom("location_claim")
              .where("job_listing_id", "=", row.id)
              .execute();
            await writeResolvedLocationClaim<DatabaseSchema>(
              tx,
              row.id,
              prepared.originals.location,
            );
            changed++;
          }
        });
        cursor = rows.at(-1)!.id;
        if (rows.length < 500) break;
      }
    });
    await refreshListingLifecycle(database, key);
    return { updated: changed };
  }
  async function perform(input: z.infer<typeof systemActionSchema>) {
    const key = input.sourceKey;
    if (input.action === "rebuild-search")
      return withExclusiveMaintenance(database, async (connection) => {
        await sql`select search_rebuild_projection()`.execute(connection);
        return { status: "completed" };
      });
    if (input.action === "restore-backup")
      return withExclusiveMaintenance(database, async () => {
        await restoreApplicationBackup(
          config.DATABASE_URL,
          config.BACKUP_DIR,
          input.backup!,
        );
        return { status: "completed" };
      });
    if (!key) throw new RangeError("Choose a Source");
    if (input.action === "pause-source")
      return database.transaction().execute(async (tx) => {
        await lockGrouping(tx);
        const entry = await source(key, tx);
        await tx
          .updateTable("source_registry")
          .set({ permission_status: "paused" })
          .where("source_key", "=", entry.source_key)
          .execute();
        return { status: "completed" };
      });
    if (input.action === "resume-source")
      return withSourceLock(database, key, async (connection) => {
        const entry = await connection
          .selectFrom("source_registry")
          .selectAll()
          .where("source_key", "=", key)
          .executeTakeFirst();
        if (
          !entry ||
          entry.permission_status !== "paused" ||
          !isValidSourceRegistryEntry(entry)
        )
          throw new RangeError(
            "Only an explicitly paused approved Source can resume",
          );
        await connection
          .updateTable("source_registry")
          .set({ permission_status: "approved" })
          .where("source_key", "=", key)
          .execute();
        return { status: "completed" };
      });
    await source(key);
    if (input.action === "reprocess-normalization") return reprocess(key);
    if (key !== "france-travail")
      throw new RangeError(
        "Production La bonne alternance collection awaits ticket 28",
      );
    if (input.action === "dry-run") return sourceOperations.dryRun();
    // A reset reuses the full bounded-day traversal; it never discards canonical data or nationwide evidence.
    return sourceOperations.runNow({ mode: "manual", scope: "incremental" });
  }
  function action(value: unknown) {
    const parsed = systemActionSchema.safeParse(value);
    if (!parsed.success)
      throw new RangeError("Invalid local maintenance action");
    const slot = parsed.data.sourceKey ?? "global";
    if (
      active.has(slot) ||
      active.has("global") ||
      (slot === "global" && active.size > 0)
    )
      throw new RangeError("Local maintenance busy");
    const pending = perform(parsed.data).then(
      async (result) => {
        await log({
          event: "action-completed",
          source: parsed.data.sourceKey,
          action: parsed.data.action,
        });
        return result;
      },
      async (error) => {
        await log({
          event: "action-failed",
          source: parsed.data.sourceKey,
          action: parsed.data.action,
        });
        if (error instanceof RangeError) throw error;
        if (
          error instanceof Error &&
          ["Source busy", "FRANCE_TRAVAIL_BUSY"].includes(error.message)
        )
          throw new RangeError("Source busy");
        throw new Error("Local maintenance unavailable; inspect System status");
      },
    );
    active.set(slot, pending);
    void pending
      .finally(() => {
        if (active.get(slot) === pending) active.delete(slot);
      })
      .catch(() => undefined);
    return pending;
  }
  return {
    status,
    action,
    dailyBackup,
    log,
    afterSync: async (report: OperationReport) => {
      if (report.committed) {
        await log({ event: "sync-committed", source: "france-travail" });
        await dailyBackup(report);
      }
    },
    close: async () => {
      await Promise.all([
        ...[...active.values()].map((pending) =>
          pending.catch(() => undefined),
        ),
        backupActive?.catch(() => undefined),
      ]);
    },
  };
}
