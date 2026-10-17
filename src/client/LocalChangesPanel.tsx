import React, { useEffect, useState } from "react";
import type {
  LocalChange,
  CorrectionField,
} from "../modules/local-changes/local-changes.js";
import type { CatalogListing } from "../modules/catalog/read-catalog.js";
import { localJson } from "./local-json.js";

export const ListingCorrections: React.FC<{
  listing: CatalogListing;
  onChange?: () => void;
}> = ({ listing, onChange }) => {
  const [kind, setKind] = useState<"hide" | "correct">("correct");
  const [field, setField] = useState<CorrectionField>("title");
  const [value, setValue] = useState(listing.title);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState(false);
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      await localJson("/api/local-changes", {
        listingId: listing.id,
        kind,
        reason,
        ...(kind === "correct"
          ? { correction: { field, value: value || null } }
          : {}),
      });
      setSaved(true);
      setMessage("Private change saved. Reverse it in Local changes.");
      onChange?.();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Private change unavailable",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="owner-controls" aria-label={`Private changes for ${listing.title}`}>
      <h3>Private owner changes</h3>
      <p>
        Changes affect this Source listing only. Source facts, dates, links and
        availability remain separate.{" "}
        <a href="#local-changes">Review or reverse local changes</a>.
      </p>
      {!!listing.localCorrections?.length && (
        <ul>
          {listing.localCorrections.map((change) => (
            <li key={change.id}>
              Local {change.correction?.field}:{" "}
              {change.correction?.value ?? "Not specified"}. Reason:{" "}
              {change.reason}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={(event) => void save(event)}>
        <fieldset disabled={busy || saved}>
          <legend>Hide listing or correct locally</legend>
          <label>
            Private action{" "}
            <select
              value={kind}
              onChange={(event) =>
                setKind(event.target.value as "hide" | "correct")
              }
            >
              <option value="correct">Correct locally</option>
              <option value="hide">Hide listing</option>
            </select>
          </label>
          {kind === "correct" && (
            <>
              <label>
                Field{" "}
                <select
                  value={field}
                  onChange={(event) => {
                    const next = event.target.value as CorrectionField;
                    setField(next);
                    setValue(listing[next] ?? "");
                  }}
                >
                  <option value="title">Title</option>
                  <option value="employerName">Employer display name</option>
                  <option value="description">Description</option>
                </select>
              </label>
              <label>
                Private value{" "}
                <textarea
                  value={value}
                  required={field === "title"}
                  maxLength={field === "description" ? 32768 : 512}
                  onChange={(event) => setValue(event.target.value)}
                />
              </label>
            </>
          )}
          <label>
            Reason{" "}
            <textarea
              required
              maxLength={500}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <button type="submit">
            {busy
              ? "Saving…"
              : kind === "hide"
                ? "Hide listing"
                : "Save local correction"}
          </button>
        </fieldset>
      </form>
      {message && <p role="status">{message}</p>}
    </section>
  );
};

export const LocalChangesPanel: React.FC = () => {
  const [items, setItems] = useState<LocalChange[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    localJson<{ items: LocalChange[]; nextCursor: string | null }>(
      "/api/local-changes",
      undefined,
      abort.signal,
    )
      .then((page) => {
        if (!abort.signal.aborted) {
          setItems(page.items);
          setCursor(page.nextCursor);
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) setError("Local changes unavailable");
      });
    return () => abort.abort();
  }, []);
  const more = async () => {
    if (!cursor) return;
    setBusy(true);
    try {
      const page = await localJson<{
        items: LocalChange[];
        nextCursor: string | null;
      }>(`/api/local-changes?cursor=${encodeURIComponent(cursor)}`);
      setItems((current) => [...current, ...page.items]);
      setCursor(page.nextCursor);
    } catch {
      setError("Local changes unavailable");
    } finally {
      setBusy(false);
    }
  };
  const reverse = async (id: string) => {
    setBusy(true);
    setError("");
    try {
      await localJson<LocalChange>(
        `/api/local-changes/${encodeURIComponent(id)}/reverse`,
        {},
      );
      const page = await localJson<{
        items: LocalChange[];
        nextCursor: string | null;
      }>("/api/local-changes");
      setItems(page.items);
      setCursor(page.nextCursor);
    } catch {
      setError("Reversal unavailable");
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="app-shell catalog-shell owner-controls">
      <h1>Local changes</h1>
      <p>
        Private owner choices show their listing or opportunity scope. Reversing
        a hide reveals it only if Source permission, freshness and application
        checks allow it. Source facts remain unchanged. Reversing an opportunity
        hide also clears its copies retained through regrouping.
      </p>
      {error && <p role="alert">{error}</p>}
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <h2>
              {item.kind === "hide"
                ? item.opportunityId
                  ? "Hidden opportunity"
                  : "Hidden listing"
                : `Local ${item.correction?.field ?? "correction"}`}
            </h2>
            <p>
              {item.opportunityId
                ? `Scope: whole opportunity ${item.opportunityId}`
                : `Scope: one Source listing · ${item.sourceKey} · ${item.sourceListingId ?? "Unknown"}`}
            </p>
            {item.correction && (
              <p>{item.correction.value ?? "Not specified"}</p>
            )}
            <p>Reason: {item.reason}</p>
            <p>
              Origin: private owner · Created {item.createdAt} ·{" "}
              {item.clearedAt ? `Reversed ${item.clearedAt}` : "Active"}
            </p>
            {!item.clearedAt && (
              <button disabled={busy} onClick={() => void reverse(item.id)}>
                Reverse private change
              </button>
            )}
          </li>
        ))}
      </ul>
      {cursor && (
        <button disabled={busy} onClick={() => void more()}>
          Load more local changes
        </button>
      )}
    </main>
  );
};
