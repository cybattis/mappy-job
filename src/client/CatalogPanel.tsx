import React, { useEffect, useRef, useState } from "react";

type CatalogItem = { id: string; title: string; employerName: string | null; publishedAt: string | null };
type CatalogPage = { items: CatalogItem[]; nextCursor: string | null };
type CatalogListing = {
  id: string;
  source: { key: string; name: string; attribution: string; termsVersion: string };
  upstreamPublisher: { name: string; listingId: string | null } | null;
  title: string;
  description: string | null;
  employerName: string | null;
  publishedAt: string | null;
  lastObservedAt: string;
  destinationCheckedAt: string;
  location: { label: string | null; precision: string } | null;
  applicationDestination: { url: string; domain: string };
};
type CatalogDetail = { id: string; listings: CatalogListing[] };

const readJson = async <T,>(url: string, signal: AbortSignal): Promise<T> => {
  const response = await fetch(url, { signal, credentials: "same-origin" });
  if (!response.ok) throw new Error(`Catalog request failed (${response.status})`);
  return response.json() as Promise<T>;
};

export const CatalogPanel: React.FC = () => {
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailRequest, setDetailRequest] = useState(0);
  const [detail, setDetail] = useState<CatalogDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const pageRequest = useRef<AbortController | null>(null);

  useEffect(() => () => pageRequest.current?.abort(), []);

  useEffect(() => {
    const controller = new AbortController();
    readJson<CatalogPage>("/api/opportunities?limit=20", controller.signal)
      .then((page) => { if (!controller.signal.aborted) { setItems(page.items); setNextCursor(page.nextCursor); setLoading(false); } })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(cause instanceof Error ? cause.message : "Catalog unavailable");
        setLoading(false);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    const refresh = () => { setDetail(null); setError(null); setDetailRequest((value) => value + 1); };
    const onVisibility = () => { if (document.visibilityState === "visible") refresh(); };
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", onVisibility);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisibility); };
  }, [selectedId]);

  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();
    readJson<CatalogDetail>(`/api/opportunities/${encodeURIComponent(selectedId)}`, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setDetail(result); })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setDetail(null);
          setError(cause instanceof Error ? cause.message : "Listing unavailable");
        }
      });
    return () => controller.abort();
  }, [selectedId, detailRequest]);

  async function loadMore() {
    if (!nextCursor || loading) return;
    const controller = new AbortController();
    pageRequest.current = controller;
    setLoading(true);
    setError(null);
    try {
      const page = await readJson<CatalogPage>(`/api/opportunities?limit=20&cursor=${encodeURIComponent(nextCursor)}`, controller.signal);
      if (controller.signal.aborted) return;
      setItems((current) => [...current, ...page.items]);
      setNextCursor(page.nextCursor);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Catalog unavailable");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
      if (pageRequest.current === controller) pageRequest.current = null;
    }
  }

  const visibleDetail = detail?.id === selectedId && !error ? detail : null;
  return <main className="app-shell catalog-shell">
    <header className="masthead"><div><p className="eyebrow">Private catalog / verified destinations only</p>
      <h1>Employment opportunities.</h1><p className="intro">Only current Source listings with checked application destinations appear here. Offline fixtures are synthetic. Empty does not mean no opportunities exist.</p></div></header>
    <div className="catalog-layout">
      <section className="jobs-panel" aria-labelledby="catalog-heading">
        <div className="panel-heading"><div><p className="eyebrow">01 / Explore</p><h2 id="catalog-heading">Catalog <span>({items.length})</span></h2></div></div>
        {error && <p role="alert" className="catalog-alert">{error}</p>}
        {loading && items.length === 0 && <p role="status">Loading catalog...</p>}
        {!loading && items.length === 0 && <p role="status">{nextCursor
          ? "No verified listings in this page. Load more to continue searching."
          : "No verified listings available. Sample atlas remains open without Source credentials."}</p>}
        <ul className="job-list">{items.map((item, index) => <li key={item.id} className={selectedId === item.id ? "active-job" : ""}>
          <button type="button" aria-pressed={selectedId === item.id} onClick={() => { setDetail(null); setError(null); setSelectedId(item.id); setDetailRequest((current) => current + 1); }}>
            <span className="job-index">{String(index + 1).padStart(2, "0")}</span><span className="job-copy"><strong>{item.title}</strong>
              <span>{item.employerName ?? "Employer not specified"}</span></span><span className="job-arrow" aria-hidden="true">↗</span>
          </button></li>)}</ul>
        {nextCursor && <button className="catalog-more" type="button" onClick={() => void loadMore()} disabled={loading}>Load more</button>}
      </section>
      <section className="catalog-detail" aria-label="Selected opportunity">
        {!selectedId && <p>Select position to review Source and application destination.</p>}
        {selectedId && !visibleDetail && !error && <p role="status">Loading position...</p>}
        {visibleDetail?.listings.map((listing) => <article key={listing.id}>
          <p className="eyebrow">{listing.source.name}</p><h2>{listing.title}</h2>
          <p>{listing.employerName ?? "Employer not specified"}{listing.location?.label ? ` · ${listing.location.label}` : ""}</p>
          {listing.description && <p className="catalog-description">{listing.description}</p>}
          <p className="catalog-provenance">{listing.source.attribution} · Source terms version: {listing.source.termsVersion}
            {listing.upstreamPublisher && <> · Published by {listing.upstreamPublisher.name}</>}</p>
          <a className="catalog-apply" href={listing.applicationDestination.url} target="_blank" rel="noopener noreferrer">Apply at {listing.applicationDestination.domain} ↗</a>
        </article>)}
      </section>
    </div>
  </main>;
};
