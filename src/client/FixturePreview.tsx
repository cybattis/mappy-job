import React, { useEffect, useState } from "react";

type PreviewItem = {
  id: string;
  source: { key: "fixture"; name: string; attribution: string };
  title: string;
  employerName: string | null;
  location: string | null;
  publishedAt: string | null;
};

const isPreviewItem = (value: unknown): value is PreviewItem => {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  const source = item.source as Record<string, unknown> | null;
  return typeof item.id === "string" && typeof item.title === "string" &&
    (item.employerName === null || typeof item.employerName === "string") &&
    (item.location === null || typeof item.location === "string") &&
    (item.publishedAt === null || typeof item.publishedAt === "string") &&
    source?.key === "fixture" && typeof source.name === "string" && typeof source.attribution === "string";
};

export const FixturePreview: React.FC = () => {
  const [items, setItems] = useState<PreviewItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const refresh = () => setAttempt((value) => value + 1);
    const onVisibility = () => { if (document.visibilityState === "visible") refresh(); };
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", onVisibility);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisibility); };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetch("/api/fixture-preview", { credentials: "same-origin", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Fixture preview unavailable");
        const body: unknown = await response.json();
        if (!body || typeof body !== "object" || !("items" in body) ||
          !Array.isArray(body.items) || body.items.length > 20 || !body.items.every(isPreviewItem)) {
          throw new Error("Invalid fixture preview response");
        }
        if (!controller.signal.aborted) setItems(body.items);
      })
      .catch(() => { if (!controller.signal.aborted) { setItems([]); setError("Fixture preview unavailable. Try again."); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [attempt]);

  return <main className="app-shell fixture-shell">
    <header className="masthead"><div><p className="eyebrow">Owner inspection / offline only</p>
      <h1>Fixture preview.</h1>
      <p className="intro">Ingested synthetic records only. Not verified live jobs. No application links or Apply actions.</p></div>
      <strong className="demo-stamp">OFFLINE FIXTURE<br />NOT LIVE JOBS</strong></header>
    <section className="fixture-panel" aria-labelledby="fixture-heading">
      <div className="panel-heading"><div><p className="eyebrow">Inspect / up to 20</p>
        <h2 id="fixture-heading">Stored fixture listings</h2></div></div>
      {loading && <p role="status">Loading offline fixture preview...</p>}
      {error && <div role="alert" className="catalog-alert"><p>{error}</p>
        <button type="button" onClick={() => setAttempt((value) => value + 1)}>Retry preview</button></div>}
      {!loading && !error && items.length === 0 && <p>No current suppressed fixture listings available.</p>}
      {!loading && !error && <ul className="fixture-list">{items.map((item) => <li key={item.id}>
        <p className="sample-label">Offline synthetic fixture · {item.source.name}</p>
        <h3>{item.title}</h3>
        <p>{item.employerName ?? "Employer unspecified"} · {item.location ?? "Location unspecified"}</p>
        <p className="catalog-provenance">{item.source.attribution} · Published: {item.publishedAt ?? "Unknown"}</p>
      </li>)}</ul>}
    </section>
  </main>;
};
