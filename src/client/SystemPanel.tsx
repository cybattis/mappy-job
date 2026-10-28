import React, { useEffect, useState } from "react";
import type { createSystemOperations } from "../modules/local-operations/system-operations.js";
import type { MaintenanceAction } from "../modules/local-operations/operational-log.js";
import { localJson } from "./local-json.js";
import { healthMessage } from "./SourceStatusPanel.js";

type Status = Awaited<
  ReturnType<ReturnType<typeof createSystemOperations>["status"]>
>;
const readStatus = async (signal?: AbortSignal) => {
  const value = await localJson<Status>("/api/system", undefined, signal);
  if (
    !value ||
    !Array.isArray(value.sources) ||
    !Array.isArray(value.registry) ||
    !value.disk ||
    !Array.isArray(value.backups)
  )
    throw new Error("System status unavailable");
  return value;
};
const readable = (bytes: number) => `${(bytes / 1_000_000_000).toFixed(3)} GB`;
export const SystemPanel: React.FC<{ mode: "page" | "banner" }> = ({
  mode,
}) => {
  const [status, setStatus] = useState<Status | null>(null);
  const [geography, setGeography] = useState<{ pending: number; failed: number } | null>(null);
  const [geographyError, setGeographyError] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const [backup, setBackup] = useState("");
  const [confirmation, setConfirmation] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    const refresh = () =>
      readStatus(abort.signal)
        .then((value) => {
          if (!abort.signal.aborted) {
            setStatus(value);
            setError("");
          }
        })
        .catch(() => {
          if (!abort.signal.aborted) setError("System status unavailable");
        });
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30_000);
    return () => {
      abort.abort();
      window.clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    if (mode !== "page") return;
    const abort = new AbortController();
    const refresh = async () => {
      try {
        const value = await localJson<{ pending: number; failed: number }>(
          "/api/geography/status", undefined, abort.signal,
        );
        if (!value || !Number.isSafeInteger(value.pending) || value.pending < 0 ||
            !Number.isSafeInteger(value.failed) || value.failed < 0) {
          throw new Error("Location resolution unavailable");
        }
        if (!abort.signal.aborted) {
          setGeography(value);
          setGeographyError(false);
        }
      } catch {
        if (!abort.signal.aborted) setGeographyError(true);
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30_000);
    return () => {
      abort.abort();
      window.clearInterval(timer);
    };
  }, [mode]);
  async function action(
    action: MaintenanceAction,
    sourceKey?: "france-travail" | "la-bonne-alternance",
  ) {
    setBusy(true);
    setError("");
    setResult("");
    try {
      const outcome = await localJson<{ status?: string }>(
        "/api/system/actions",
        {
          action,
          ...(sourceKey ? { sourceKey } : {}),
          ...(action === "restore-backup" ? { backup, confirmation } : {}),
        },
      );
      setStatus(await readStatus());
      setResult(
        outcome.status === "failed"
          ? "Source run failed. Review the sanitized error and report below."
          : "Action completed. Review the current Source report below.",
      );
      setConfirmation("");
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Local action unavailable",
      );
    } finally {
      setBusy(false);
    }
  }
  const warnings =
    status?.sources.filter((source) => source.health !== "healthy") ?? [];
  if (mode === "banner") {
    const state = error ? "unavailable" : !status ? "checking" :
      warnings.length || status.logWarning || status.backupWarning || status.disk.warning
        ? "attention" : status.running ? "updating" : "healthy";
    const labels = {
      unavailable: "Unavailable", checking: "Checking", attention: "Needs attention",
      updating: "Updating", healthy: "Up to date",
    };
    return (
      <a
        className={`catalog-status-pill catalog-status-${state}`}
        href="#system"
        aria-label={`Catalog status: ${labels[state]}. Open System status`}
      >
        <span className="catalog-status-dot" aria-hidden="true" />
        <span className="catalog-status-label">Status · {labels[state]}</span>
      </a>
    );
  }
  return (
    <main className="app-shell catalog-shell owner-controls">
      <h1>System status</h1>
      <p>
        Private Source operations. Source permission, freshness and link checks
        remain enforced for every action. France Travail collection covers
        yesterday in Europe/Paris.
      </p>
      {error && <p role="alert">{error}</p>}
      {result && <p role="status">{result}</p>}
      {!status && <p>Loading current state…</p>}
      {status && (
        <>
          {status.sources.map((source) => (
            <section
              key={source.sourceKey}
              aria-label={`${source.sourceKey} operations`}
            >
              <h2>{source.sourceKey}</h2>
              <p>
                Health: {source.health} · {source.running ? "Running" : "Idle"}
              </p>
              {source.sourceKey === "france-travail" && (
                <p>{Object.entries(healthMessage).find(([health]) => health === source.health)?.[1] ?? "Source health is unavailable."}</p>
              )}
              <dl>
                <dt>Last complete reconciliation</dt>
                <dd>{source.lastCompleteAt ?? "Not recorded"}</dd>
                <dt>Freshness deadline</dt>
                <dd>
                  {source.nextFreshnessDeadline ??
                    "No complete reconciliation recorded"}
                </dd>
                <dt>Next scheduled run</dt>
                <dd>{source.nextRunAt ?? "Not scheduled"}</dd>
                <dt>Counts</dt>
                <dd>
                  {source.counts.available} available · {source.counts.stale}{" "}
                  stale · {source.counts.withdrawn} withdrawn ·{" "}
                  {source.counts.suppressed} suppressed
                </dd>
                <dt>Last sanitized error</dt>
                <dd>{source.lastError ?? "None"}</dd>
              </dl>
              {source.sourceKey === "france-travail" && (
                <div className="source-actions">
                  {(
                    [
                      ["run-now", "Run now"],
                      ["dry-run", "Dry run"],
                      ["retry", "Retry Source"],
                      ["reset-source", "Reset previous-day collection"],
                    ] as const
                  ).map(([name, label]) => (
                    <button
                      key={name}
                      disabled={busy || source.running || source.health === "unconfigured" || source.health === "denied" || source.lastError === "FRANCE_TRAVAIL_RATE_LIMIT_UNSUPPORTED" || source.lastError === "FRANCE_TRAVAIL_RATE_LIMITED" && source.nextRunAt !== null && Date.parse(source.nextRunAt) > Date.now()}
                      onClick={() => void action(name, "france-travail")}
                    >
                      {label}
                    </button>
                  ))}
                  <p>
                    Dry run validates without saving. Reset starts yesterday
                    from the first page; saved listings, owner choices and
                    nationwide reconciliation evidence remain intact.
                  </p>
                </div>
              )}
              {source.sourceKey === "la-bonne-alternance" && (
                <p>
                  Production collection is not configured. Stored approved
                  listings can still be maintained independently.
                </p>
              )}
              <button
                disabled={busy || source.running}
                onClick={() =>
                  void action(
                    "reprocess-normalization",
                    source.sourceKey as
                      "france-travail" | "la-bonne-alternance",
                  )
                }
              >
                Reprocess normalization
              </button>
              {status.registry.find((row) => row.sourceKey === source.sourceKey)
                ?.permission === "paused" ? (
                <button
                  disabled={busy || source.running}
                  onClick={() =>
                    void action(
                      "resume-source",
                      source.sourceKey as
                        "france-travail" | "la-bonne-alternance",
                    )
                  }
                >
                  Resume Source
                </button>
              ) : (
                <button
                  disabled={busy}
                  onClick={() =>
                    void action(
                      "pause-source",
                      source.sourceKey as
                        "france-travail" | "la-bonne-alternance",
                    )
                  }
                >
                  Pause Source
                </button>
              )}
              {source.lastRun && (
                <details>
                  <summary>Last synchronization run</summary>
                  <pre>{JSON.stringify(source.lastRun, null, 2)}</pre>
                </details>
              )}
            </section>
          ))}
          <h2>Source approval and limits</h2>
          <ul>
            {status.registry.map((row) => (
              <li key={row.sourceKey}>
                {row.sourceKey}: {row.permission}. Operations: {row.operations}.
                Domains: {row.domains}. Cadence: {row.cadence}. Terms version{" "}
                {row.termsVersion} is informational.
              </li>
            ))}
          </ul>
          <h2>Location resolution</h2>
          {geographyError ? <p role="status">Location resolution unavailable.</p> :
            geography ? <p>{geography.pending} pending · {geography.failed} failed.
              Unresolved locations stay broad.</p> : <p>Loading location resolution…</p>}
          <h2>Application host cooldowns</h2>
          {status.destinationCooldowns.length ? (
            <ul>
              {status.destinationCooldowns.map((item) => (
                <li key={`${item.sourceKey}:${item.hostname}`}>
                  {item.sourceKey} · {item.hostname}:{" "}
                  {item.unsupported
                    ? "Unsupported retry hint; operator review required"
                    : `Do not retry before ${item.retryAt}`}
                </li>
              ))}
            </ul>
          ) : (
            <p>No active destination-host cooldown.</p>
          )}
          <h2>Disk usage</h2>
          <p>
            Database {readable(status.disk.databaseBytes)} · Backups{" "}
            {readable(status.disk.backupBytes)} · Logs{" "}
            {readable(status.disk.logBytes)}. Total{" "}
            {readable(status.disk.dataBytes)}. Soft warning at 10 GB.
            {status.disk.warning ? " Warning threshold reached." : ""}
          </p>
          <h2>Search and recovery</h2>
          <p>
            Use Rebuild search first when only search results are damaged. It
            rebuilds derived data without replacing Source or owner records.
          </p>
          <button
            disabled={busy || status.running}
            onClick={() => void action("rebuild-search")}
          >
            Rebuild search
          </button>
          {status.logWarning && <p role="status">{status.logWarning}</p>}
          {status.backupWarning && <p role="status">{status.backupWarning}</p>}
          <p>
            {status.backups.length} backups passed a real disposable database
            restore. Daily successful synchronization creates a backup; seven
            accepted copies are retained.
          </p>
          <p>
            Restore replaces all Source data and private owner changes with the
            selected snapshot. A verified pre-restore backup is created first.
            Older schema versions require offline recovery.
          </p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void action("restore-backup");
            }}
          >
            <label>
              Verified backup{" "}
              <select
                value={backup}
                onChange={(event) => {
                  setBackup(event.target.value);
                  setConfirmation("");
                }}
              >
                <option value="">Choose a backup</option>
                {status.backups.map((item) => (
                  <option key={item.name} value={item.name}>
                    {item.name} · Restored {item.restoredAt}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Type RESTORE followed by the selected backup name{" "}
              <input
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                autoComplete="off"
              />
            </label>
            <button
              type="submit"
              disabled={
                busy ||
                status.running ||
                !backup ||
                confirmation !== `RESTORE ${backup}`
              }
            >
              Restore backup
            </button>
          </form>
        </>
      )}
    </main>
  );
};
