import React, { useCallback, useEffect, useRef, useState } from "react";
import type { FranceTravailStatus } from "../modules/local-operations/france-travail-operations.js";
import type { CoverageFailureDetails } from "../modules/source-ingestion/adapter.js";

const date = (value: string | null) => value ?? "Not yet recorded";
export const healthMessage: Record<FranceTravailStatus["health"], string> = {
  healthy: "France Travail synchronization is healthy.",
  degraded: "France Travail nationwide coverage is incomplete. Individually current listings with checked application links remain searchable.",
  stale: "France Travail freshness deadline has passed. Stale listings are excluded from the catalog.",
  unconfigured: "France Travail credentials are not configured. Sample and offline datasets remain available.",
  denied: "France Travail Source approval or permitted domains do not allow synchronization.",
};
const failureMessage: Record<string, string> = {
  FRANCE_TRAVAIL_AUTHENTICATION_FAILED: "France Travail rejected authentication. Check the client credentials and application access to the job-offers API.",
  FRANCE_TRAVAIL_API_ACCESS_DENIED: "France Travail denied API access. Check that the application is authorized for the job-offers API.",
  FRANCE_TRAVAIL_REQUEST_REJECTED: "France Travail rejected the synchronization request.",
  FRANCE_TRAVAIL_CONFIGURATION_INVALID: "France Travail synchronization configuration is invalid.",
  FRANCE_TRAVAIL_CREDENTIALS_INVALID: "France Travail credentials could not be read or validated.",
  FRANCE_TRAVAIL_REQUEST_TIMEOUT: "France Travail did not respond before the request deadline.",
  FRANCE_TRAVAIL_NETWORK_FAILED: "France Travail could not be reached.",
  FRANCE_TRAVAIL_REDIRECT_REJECTED: "France Travail returned an unexpected redirect. Synchronization stopped safely.",
  FRANCE_TRAVAIL_RESPONSE_INVALID: "France Travail returned a response the collector could not validate. Previous catalog data is preserved.",
  FRANCE_TRAVAIL_HTTP_FAILED: "France Travail returned an unsuccessful HTTP status. See the last synchronization run for the status.",
  FRANCE_TRAVAIL_COVERAGE_INCOMPLETE: "The France Travail view changed or could not be collected completely. Previous catalog data is preserved.",
  FRANCE_TRAVAIL_DESTINATION_CHECK_FAILED: "An application destination could not be checked. Previous catalog data is preserved.",
};

const coverageMessage: Record<CoverageFailureDetails["check"], string> = {
  "page-format": "A search page had an invalid response format or missing pagination evidence.",
  "page-range": "A search page did not match the requested result range.",
  "page-length": "A search page contained a different number of listings than its pagination header reported.",
  "invalid-listing": "A listing lacked a valid identity or required title.",
  "duplicate-id": "A search page repeated the same listing identity.",
  "page-total-changed": "The result count changed while paging through a search.",
  "date-filter-count": "The date-filtered search count differed from the nationwide search count.",
  "partition-count": "The collected unique listings did not match a partition's reported count.",
  "partition-sample": "A partition did not preserve the listings observed in its parent search.",
  "record-changed": "The same listing changed between overlapping search pages.",
  "traversals-differ": "The two nationwide traversals returned different listings or listing content.",
  "partition-unsplittable": "A search partition remained too large for the API's pagination window after all supported splits.",
  "reference-invalid": "A partition reference list could not be validated.",
  "previous-detail-invalid": "A previously stored listing's detail response could not be validated.",
  "resource-limit": "Collection exceeded its bounded record or storage limit.",
  "checkpoint-invalid": "The saved synchronization checkpoint could not be validated.",
  "transport-unavailable": "The exhaustive collector's required retrieval operations were unavailable.",
};

export const SourceStatusPanel: React.FC<{ mode?: "page" | "banner" | "hidden"; onChange?: () => void }> = ({ mode = "page", onChange }) => {
  const [status, setStatus] = useState<FranceTravailStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const fingerprint = useRef<string | null>(null);
  const active = useRef(true);
  const requestSequence = useRef(0);
  const submittingRef = useRef(false);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    const sequence = ++requestSequence.current;
    try {
      const response = await fetch("/api/sources/france-travail/status", { credentials: "same-origin", signal });
      if (!response.ok) throw new Error("Status unavailable");
      const next = await response.json() as FranceTravailStatus;
      if (!active.current || signal?.aborted || sequence !== requestSequence.current) return;
      const key = JSON.stringify([next.health, next.lastCompleteAt, next.lastRun, next.counts]);
      if (fingerprint.current !== null && fingerprint.current !== key) onChange?.();
      fingerprint.current = key;
      setStatus(next);
      setError(null);
    } catch {
      if (active.current && !signal?.aborted && sequence === requestSequence.current) {
        if (fingerprint.current !== "unavailable") onChange?.();
        fingerprint.current = "unavailable";
        setError("France Travail status is unavailable. Freshness cannot be confirmed.");
      }
    }
  }, [onChange]);
  useEffect(() => {
    active.current = true;
    const controller = new AbortController();
    void refresh(controller.signal);
    const timer = window.setInterval(() => void refresh(controller.signal), 30_000);
    return () => { active.current = false; controller.abort(); window.clearInterval(timer); };
  }, [refresh]);
  const retryUnsupported = status?.lastError === "FRANCE_TRAVAIL_RATE_LIMIT_UNSUPPORTED" || status?.lastRun?.retryAfterUnsupported === true;
  const rateLimited = status?.lastError === "FRANCE_TRAVAIL_RATE_LIMITED" && status.nextRunAt !== null &&
    Date.parse(status.nextRunAt) > Date.now();
  const runBlocked = !status || status.running || status.health === "unconfigured" || status.health === "denied" || retryUnsupported || rateLimited;
  const run = async () => {
    if (submittingRef.current || runBlocked) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const response = await fetch("/api/sources/france-travail/run-now", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: "{}",
      });
      if (!response.ok) throw new Error("Run unavailable");
      await refresh();
    } catch {
      if (active.current) setError("France Travail synchronization could not be started. Check Source status and try again.");
    } finally {
      submittingRef.current = false;
      if (active.current) setSubmitting(false);
    }
  };
  const message = error ?? (status ? healthMessage[status.health] : "Checking France Travail Source status…");
  if (mode === "hidden") return null;
  if (mode === "banner") return error || (status && status.health !== "healthy") ?
    <aside className="app-shell" aria-label="France Travail Source warning">
      <p className="catalog-alert" role="alert">{message}</p>
      <a href="#france-travail">View France Travail synchronization</a>
    </aside> : null;
  return <main className="app-shell source-status" aria-labelledby="source-status-heading">
    <h1 id="source-status-heading">France Travail Source status</h1>
    <p>Synchronization fetches listings published yesterday, from midnight to midnight in Europe/Paris. A successful run is complete for that day; it does not withdraw older stored listings or claim nationwide reconciliation.</p>
    <p role={error || (status && status.health !== "healthy") ? "alert" : "status"}>
      {message}
    </p>
    {status?.lastError && failureMessage[status.lastError] && <p role="alert">{failureMessage[status.lastError]}</p>}
    {status?.running && status.lastRun?.status === "running" && <p role="status">
      {status.lastRun.progress?.phase === "committing" ? "Saving validated listings." : "Collecting and validating listings."}
      {" "}Attempt {status.lastRun.attempts}: {status.lastRun.counts.fetched} fetched, {status.lastRun.counts.accepted} accepted, {status.lastRun.counts.quarantined} quarantined.
      {status.lastRun.progress ? <> Last activity: {status.lastRun.progress.updatedAt}.</> : " Live progress is unavailable for this run."}
      {" "}Counts restart on each attempt. Coverage validation can continue without increasing them. Listings are saved when the attempt finishes.
    </p>}
    {status?.lastRun?.status === "incomplete" && status.lastRun.committed && <p role="status">
      Observed listings were saved with partial coverage. Validated listings with current, checked application links remain searchable. Missing listings were not withdrawn, and the last complete reconciliation was not changed.
    </p>}
    {status?.lastRun?.status === "completed" && status.lastRun.creationWindow && <p role="status">
      Day collection completed. Listings with current, checked application links are searchable. Listings awaiting an application-link check remain suppressed. Nationwide reconciliation was not advanced.
    </p>}
    {status?.lastRun?.failure?.coverage && <p role="alert">Coverage check: {coverageMessage[status.lastRun.failure.coverage.check]}</p>}
    {retryUnsupported ? <p role="alert">France Travail requested a retry delay that cannot be scheduled safely. Synchronization is paused.</p> :
      rateLimited && <p role="alert">France Travail limits requests until {status?.nextRunAt}. Run now becomes available after that time.</p>}
    {status && <>
      <dl>
        <dt>Health</dt><dd>{status.health}{status.running ? " · Synchronization running" : ""}</dd>
        <dt>Last complete reconciliation</dt><dd>{date(status.lastCompleteAt)}</dd>
        <dt>Complete reconciliation deadline</dt><dd>{date(status.nextFreshnessDeadline)}</dd>
        <dt>Next scheduled run</dt><dd>{date(status.nextRunAt)}</dd>
        <dt>Job Listings</dt><dd>{status.counts.available} available · {status.counts.stale} stale · {status.counts.withdrawn} withdrawn · {status.counts.suppressed} suppressed</dd>
        <dt>Last sanitized error</dt><dd>{status.lastError ?? "None recorded"}</dd>
      </dl>
      {status.lastRun && <details><summary>Last synchronization run</summary><dl>
        {Object.entries(status.lastRun).map(([key, value]) => <React.Fragment key={key}><dt>{key}</dt><dd>{value === null ? "Not recorded" : typeof value === "object" ? JSON.stringify(value) : String(value)}</dd></React.Fragment>)}
      </dl></details>}
    </>}
    <button className="catalog-more" type="button" disabled={submitting || runBlocked} onClick={() => void run()}>
      {submitting || status?.running ? "Synchronization running" : "Run now"}
    </button>
  </main>;
};
