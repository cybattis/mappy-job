import React, { useEffect, useRef, useState } from "react";
import type { CatalogDetail } from "../modules/catalog/read-catalog.js";
import type { PossibleDuplicate } from "../modules/grouping/grouping.js";
import {
  CONTRACT_GROUPS,
  WORK_LOCATION_MODES,
  SEARCH_RADII,
  type SearchCard,
  type SearchRequest,
  type SearchResponse,
  type SearchSection,
} from "../modules/search/types.js";
import { SourceDetailView } from "./CatalogPanel.js";
import { FocusSheet } from "./FocusSheet.js";
import { SearchMap, type SearchMapHandle } from "./SearchMap.js";
import "./search.css";
type Category = { code: string; label: string; parentCode: string | null };
type AnchorChoice = {
  communeCode: string;
  postalCode: string;
  name: string;
  latitude: number;
  longitude: number;
};
const label = (value: string) =>
  value.replace(/-/g, " ").replace(/^./, (first) => first.toUpperCase());
const clearFacets: Pick<
  SearchRequest,
  "categories" | "contracts" | "workLocationModes" | "ageDays" | "sources"
> = {};
const age = (value: string | null) => {
  if (!value) return "Unknown";
  const elapsed = Math.max(0, Date.now() - Date.parse(value));
  return elapsed < 3600000
    ? `${Math.floor(elapsed / 60000)} min ago`
    : `${Math.floor(elapsed / 3600000)} hours ago`;
};
const date = (value: string | null) => (
  <>
    {value ? (
      <time dateTime={value}>
        {new Date(value).toLocaleDateString()} ({age(value)})
      </time>
    ) : (
      "Unknown"
    )}
  </>
);
async function api<T>(
  url: string,
  options: RequestInit = {},
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options,
    signal,
  });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const body = await response.json();
      if (typeof body.error === "string") message = body.error;
    } catch {
      /* Keep bounded status message. */
    }
    throw new Error(message);
  }
  return response.json() as Promise<T>;
}
const post = (body: unknown): RequestInit => ({
  method: "POST",
  headers: {
    "content-type": "application/json",
  },
  body: JSON.stringify(body),
});
const emptySection = () => ({
  items: [] as SearchCard[],
  total: 0,
  nextCursor: null as string | null,
});
export const RealSearchPanel: React.FC = () => {
  const [query, setQuery] = useState<SearchRequest>({ radiusKm: 10 }),
    [applied, setApplied] = useState<SearchRequest | null>(null),
    [results, setResults] = useState<SearchResponse | null>(null);
  const [text, setText] = useState(""),
    [place, setPlace] = useState(""),
    [anchors, setAnchors] = useState<AnchorChoice[]>([]),
    [categories, setCategories] = useState<Category[]>([]);
  const [filterOpen, setFilterOpen] = useState(false),
    [draft, setDraft] = useState<SearchRequest>({}),
    [categoryText, setCategoryText] = useState("");
  const [loading, setLoading] = useState(false),
    [error, setError] = useState<string | null>(null),
    [selected, setSelected] = useState<string | null>(null),
    [view, setView] = useState<"list" | "map">("list");
  const [pending, setPending] = useState<{
      latitude: number;
      longitude: number;
    } | null>(null),
    [broadOpen, setBroadOpen] = useState(false),
    [showBroad, setShowBroad] = useState(false);
  const [detail, setDetail] = useState<CatalogDetail | null>(null),
    [detailOpen, setDetailOpen] = useState(false),
    [detailError, setDetailError] = useState<string | null>(null),
    [detailRevision, setDetailRevision] = useState(0);
  const [status, setStatus] = useState<{
      pending: number;
      failed: number;
    } | null>(null),
    [reviewOpen, setReviewOpen] = useState(false),
    [pairs, setPairs] = useState<PossibleDuplicate[]>([]),
    [pairCursor, setPairCursor] = useState<string | null>(null),
    [reason, setReason] = useState(""),
    [reviewBusy, setReviewBusy] = useState(false),
    [reviewError, setReviewError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null),
    detailController = useRef<AbortController | null>(null),
    map = useRef<SearchMapHandle>(null),
    buttons = useRef(new Map<string, HTMLButtonElement>());
  useEffect(() => {
    const controller = new AbortController();
    api<Category[]>("/api/search/categories", {}, controller.signal)
      .then(setCategories)
      .catch(() => {});
    api<{ pending: number; failed: number }>(
      "/api/geography/status",
      {},
      controller.signal,
    )
      .then(setStatus)
      .catch(() => {});
    return () => {
      controller.abort();
      request.current?.abort();
      detailController.current?.abort();
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    if (place.trim() && !query.anchor) {
      const timer = window.setTimeout(
        () =>
          api<AnchorChoice[]>(
            `/api/geography/anchors?q=${encodeURIComponent(place)}`,
            {},
            controller.signal,
          )
            .then(setAnchors)
            .catch(() => setAnchors([])),
        200,
      );
      return () => {
        window.clearTimeout(timer);
        controller.abort();
      };
    }
    setAnchors([]);
    return () => controller.abort();
  }, [place, query.anchor]);
  useEffect(() => {
    if (!selected) {
      setDetail(null);
      return;
    }
    detailController.current?.abort();
    const controller = new AbortController();
    detailController.current = controller;
    setDetail(null);
    setDetailError(null);
    api<CatalogDetail>(
      `/api/opportunities/${encodeURIComponent(selected)}`,
      {},
      controller.signal,
    )
      .then((value) => {
        if (!controller.signal.aborted) setDetail(value);
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          setDetailError(
            cause instanceof Error
              ? cause.message
              : "Source detail unavailable",
          );
      });
    return () => controller.abort();
  }, [selected, detailRevision]);
  useEffect(() => {
    if (!selected) return;
    const refresh = () => {
      setDetail(null);
      setDetailRevision((value) => value + 1);
    };
    const visibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [selected]);
  const cards = results
    ? Object.values(results.sections).flatMap((section) => section.items)
    : [];
  const primary = cards.find((card) => card.id === selected);
  async function run(
    next: SearchRequest,
    section?: SearchSection,
    cursor?: string,
  ) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError(null);
    const body = {
      ...next,
      text: next.text?.trim() || undefined,
      radiusKm: next.anchor ? (next.radiusKm ?? 10) : undefined,
      sort: next.sort === "nearest" && !next.anchor ? undefined : next.sort,
      section,
      cursor,
      limit: 50,
    };
    if (!cursor) {
      setDetail(null);
      setDetailOpen(false);
      setSelected(null);
      setResults(null);
      setApplied(body);
    }
    try {
      const response = await api<SearchResponse>(
        "/api/search",
        post(body),
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (cursor && section)
        setResults((current) =>
          current
            ? {
                ...response,
                sections: {
                  ...current.sections,
                  [section]: {
                    ...response.sections[section],
                    items: [
                      ...current.sections[section].items,
                      ...response.sections[section].items,
                    ].filter(
                      (card, index, list) =>
                        list.findIndex((other) => other.id === card.id) ===
                        index,
                    ),
                  },
                },
              }
            : response,
        );
      else {
        setResults(response);
        setPending(null);
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : "Search unavailable");
        if (cursor) {
          setResults(null);
          setDetail(null);
          setDetailOpen(false);
        }
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }
  function select(id: string, fromMap = false) {
    setSelected(id);
    if (fromMap) {
      setView("list");
      requestAnimationFrame(() => {
        buttons.current.get(id)?.scrollIntoView?.({ block: "nearest" });
        buttons.current.get(id)?.focus();
      });
    } else map.current?.focusCard(id);
  }
  function checkbox(
    key: "categories" | "contracts" | "workLocationModes" | "sources",
    value: string,
    checked: boolean,
  ) {
    setDraft((current) => ({
      ...current,
      [key]: checked
        ? [...new Set([...(current[key] ?? []), value])]
        : current[key]?.filter((item) => item !== value),
    }));
  }
  function removeChip(key: keyof SearchRequest, value?: string) {
    const next = { ...query };
    if (value && Array.isArray(next[key]))
      (next as Record<string, unknown>)[key] = (next[key] as string[]).filter(
        (item) => item !== value,
      );
    else delete next[key];
    setQuery(next);
    if (key === "anchor") setPlace("");
  }
  async function loadPairs(cursor?: string) {
    setReviewError(null);
    setReviewBusy(true);
    try {
      const response = await api<{
        items: PossibleDuplicate[];
        nextCursor: string | null;
      }>(
        `/api/possible-duplicates?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
      );
      setPairs((current) =>
        cursor ? [...current, ...response.items] : response.items,
      );
      setPairCursor(response.nextCursor);
    } catch (cause) {
      setReviewError(
        cause instanceof Error ? cause.message : "Duplicate review unavailable",
      );
    } finally {
      setReviewBusy(false);
    }
  }
  async function review(
    pair: PossibleDuplicate,
    action: "merge" | "keep-separate",
  ) {
    if (!reason.trim()) return;
    setReviewBusy(true);
    setReviewError(null);
    try {
      await api(
        "/api/possible-duplicates/review",
        post({
          leftListingId: pair.leftListingId,
          rightListingId: pair.rightListingId,
          action,
          reason: reason.trim(),
        }),
      );
      setReason("");
      setDetail(null);
      setDetailRevision((value) => value + 1);
      await loadPairs();
      if (applied)
        await run({ ...applied, section: undefined, cursor: undefined });
    } catch (cause) {
      setReviewError(cause instanceof Error ? cause.message : "Review failed");
    } finally {
      setReviewBusy(false);
    }
  }
  const chips: React.ReactNode[] = [];
  for (const key of [
    "categories",
    "contracts",
    "workLocationModes",
    "sources",
  ] as const)
    for (const value of query[key] ?? [])
      chips.push(
        <button
          type="button"
          key={`${key}:${value}`}
          onClick={() => removeChip(key, value)}
          aria-label={`Remove ${key} ${value}`}
        >
          {key === "categories"
            ? (categories.find((category) => category.code === value)?.label ??
              label(value))
            : label(value)}{" "}
          ×
        </button>,
      );
  if (query.ageDays)
    chips.push(
      <button type="button" key="age" onClick={() => removeChip("ageDays")}>
        Published within {query.ageDays} days ×
      </button>,
    );
  if (query.anchor)
    chips.push(
      <button type="button" key="anchor" onClick={() => removeChip("anchor")}>
        {query.anchor.kind === "map"
          ? "Map center"
          : place || query.anchor.communeCode}{" "}
        ×
      </button>,
    );
  const signature = (value: SearchRequest) =>
    JSON.stringify({
      text: value.text?.trim() ?? "",
      anchor: value.anchor ?? null,
      radiusKm: value.anchor ? (value.radiusKm ?? 10) : null,
      sort: value.sort ?? null,
      categories: value.categories ?? [],
      contracts: value.contracts ?? [],
      workLocationModes: value.workLocationModes ?? [],
      ageDays: value.ageDays ?? null,
      sources: value.sources ?? [],
    });
  const changed =
    applied !== null && signature({ ...query, text }) !== signature(applied);
  const mapCards = results
    ? [
        ...results.sections.local.items,
        ...(showBroad ? results.sections.broad.items : []),
      ]
    : [];
  return (
    <main className="app-shell real-search-shell">
      <header className="masthead">
        <div>
          <p className="eyebrow">Current Source evidence / France</p>
          <h1>Find your next place.</h1>
          <p className="intro">
            Search current Source listings. One listing must match every selected
            condition. Source dates and location precision remain visible.
          </p>
        </div>
      </header>
      <form
        className="search-bar"
        onSubmit={(event) => {
          event.preventDefault();
          void run({ ...query, text });
        }}
      >
        <label>
          Role, employer or keywords
          <input
            value={text}
            maxLength={256}
            onChange={(event) => setText(event.target.value)}
            placeholder="Développeur, infirmier…"
          />
        </label>
        <div className="anchor-field">
          <label>
            Commune or postal code
            <input
              value={place}
              maxLength={100}
              onChange={(event) => {
                setPlace(event.target.value);
                setQuery((current) => ({ ...current, anchor: undefined }));
              }}
              placeholder="Select a commune / postal pair"
            />
          </label>
          {anchors.length > 0 && (
            <ul
              className="anchor-options"
              aria-label="Choose commune and postal code"
            >
              {anchors.map((anchor) => (
                <li key={`${anchor.communeCode}:${anchor.postalCode}`}>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery((current) => ({
                        ...current,
                        anchor: {
                          kind: "commune",
                          communeCode: anchor.communeCode,
                          postalCode: anchor.postalCode,
                        },
                      }));
                      setPlace(
                        `${anchor.name} · ${anchor.postalCode} · INSEE ${anchor.communeCode}`,
                      );
                      setAnchors([]);
                    }}
                  >
                    {anchor.name} · {anchor.postalCode} · INSEE{" "}
                    {anchor.communeCode}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <label>
          Radius
          <select
            value={query.radiusKm ?? 10}
            onChange={(event) =>
              setQuery((current) => ({
                ...current,
                radiusKm: Number(
                  event.target.value,
                ) as SearchRequest["radiusKm"],
              }))
            }
          >
            {SEARCH_RADII.map((radius) => (
              <option key={radius} value={radius}>
                {radius} km
              </option>
            ))}
          </select>
        </label>
        <label>
          Sort
          <select
            value={
              query.sort ??
              (text.trim() ? "best-match" : query.anchor ? "nearest" : "newest")
            }
            onChange={(event) =>
              setQuery((current) => ({
                ...current,
                sort: event.target.value as SearchRequest["sort"],
              }))
            }
          >
            <option value="best-match">Best match</option>
            <option value="newest">Newest</option>
            {query.anchor && <option value="nearest">Nearest</option>}
          </select>
        </label>
        <button
          type="button"
          onClick={() => {
            setDraft({ ...query });
            setFilterOpen(true);
          }}
        >
          Filters ({chips.length})
        </button>
        <button type="submit" disabled={loading}>
          Search
        </button>
      </form>
      <div className="search-chips" aria-label="Selected search constraints">
        {chips}
      </div>
      <p className="search-state" role="status">
        {loading
          ? "Searching stored Source evidence…"
          : results
            ? `${Object.values(results.sections).reduce((total, section) => total + section.total, 0)} opportunities. ${results.anchor?.kind === "map" ? "Map center" : results.anchor ? "Selected commune" : "France-wide"} · ${results.sort.replace("-", " ")}.`
            : "Enter text, select a commune, category or filter, then Search. No unconstrained France-wide listing is loaded."}
      </p>
      {changed && results && (
        <p className="unapplied-search" role="status">
          Edits are not applied. Results still show the previous search; select
          Search to apply changes.
        </p>
      )}
      {query.anchor?.kind === "map" && (
        <p>
          Map center: {query.anchor.latitude.toFixed(5)},{" "}
          {query.anchor.longitude.toFixed(5)} · {query.radiusKm ?? 10} km.
        </p>
      )}
      {status && (
        <p className="geo-status">
          Location resolution: {status.pending} pending · {status.failed}{" "}
          failed. Unresolved locations stay broad.
        </p>
      )}
      {error && (
        <p role="alert">
          {error}{" "}
          {applied && (
            <button
              type="button"
              onClick={() =>
                void run({ ...applied, cursor: undefined, section: undefined })
              }
            >
              Restart search
            </button>
          )}
        </p>
      )}
      <div
        className="mobile-switch real-view-switch"
        role="group"
        aria-label="Search result view"
      >
        <button
          type="button"
          aria-pressed={view === "list"}
          onClick={() => setView("list")}
        >
          List
        </button>
        <button
          type="button"
          aria-pressed={view === "map"}
          onClick={() => setView("map")}
        >
          Map
        </button>
      </div>
      <div className={`real-search-layout mobile-view-${view}`}>
        <section className="real-results" aria-label="Matching opportunities">
          {results &&
            (["local", "remote", "broad"] as const).map((section) => {
              const page = results.sections[section] ?? emptySection(),
                open = section !== "broad" || broadOpen;
              return (
                <section
                  className={`result-section result-${section}`}
                  key={section}
                  aria-label={`${label(section)} opportunities`}
                >
                  <h2>
                    {section === "local"
                      ? "Local opportunities"
                      : section === "remote"
                        ? "Fully remote"
                        : "Broad or unresolved location"}{" "}
                    <span>({page.total})</span>
                  </h2>
                  {section === "remote" && (
                    <p>
                      Explicitly fully remote. Ranked separately; no
                      local-radius assumption.
                    </p>
                  )}
                  {section === "broad" && (
                    <>
                      <p>
                        These claims cannot establish a precise radius match.
                        Distances are not invented.
                      </p>
                      <button
                        type="button"
                        aria-expanded={broadOpen}
                        onClick={() => setBroadOpen((value) => !value)}
                      >
                        {broadOpen
                          ? "Collapse broad results"
                          : "Reveal broad results"}
                      </button>
                      <label>
                        <input
                          type="checkbox"
                          checked={showBroad}
                          onChange={(event) =>
                            setShowBroad(event.target.checked)
                          }
                        />
                        Show broad claims on map when Source coordinates exist
                      </label>
                    </>
                  )}
                  {open && (
                    <>
                      <ul className="real-card-list">
                        {page.items.map((card) => (
                          <li
                            key={card.id}
                            className={
                              selected === card.id ? "selected-result" : ""
                            }
                          >
                            <button
                              type="button"
                              className="search-card"
                              ref={(element) => {
                                if (element)
                                  buttons.current.set(card.id, element);
                                else buttons.current.delete(card.id);
                              }}
                              aria-pressed={selected === card.id}
                              onClick={() => select(card.id)}
                            >
                              <strong>{card.title}</strong>
                              <span>
                                {card.employerName ?? "Employer not specified"}{" "}
                                · Provided by {card.source.name}
                                {card.upstreamPublisher ? ` · Publisher: ${card.upstreamPublisher.name}` : ""}
                              </span>
                              <small>
                                {card.memberCount} listing
                                {card.memberCount === 1 ? "" : "s"} ·{" "}
                                {card.sourceCount} Source
                                {card.sourceCount === 1 ? "" : "s"} ·{" "}
                                {card.qualifyingMemberCount} qualifying
                              </small>
                              <span>
                                Published {date(card.publishedAt)} · Last
                                checked {date(card.destinationCheckedAt)}
                              </span>
                              <span>
                                {card.location?.label ?? "Location unspecified"}{" "}
                                · {card.location?.precision ?? "unknown"}
                                {card.location?.precision === "commune"
                                  ? " (approximate)"
                                  : ""}
                                {card.location?.distanceMeters != null
                                  ? ` · ${(card.location.distanceMeters / 1000).toFixed(1)} km`
                                  : ""}
                              </span>
                              {card.locallyCorrected && <small>Private owner correction · Source originals in detail</small>}
                              <small>{card.rankingReasons.join(" · ")}</small>
                            </button>
                            <button
                              type="button"
                              className="review-source"
                              onClick={() => {
                                setSelected(card.id);
                                setDetail(null);
                                setDetailRevision((value) => value + 1);
                                setDetailOpen(true);
                              }}
                            >
                              Review Sources and apply
                            </button>
                          </li>
                        ))}
                      </ul>
                      {page.nextCursor && (
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() =>
                            applied &&
                            void run(applied, section, page.nextCursor!)
                          }
                        >
                          Load 50 more {section} opportunities
                        </button>
                      )}
                      {!page.total && (
                        <p>
                          No matching {section} opportunities in current Source
                          evidence.
                        </p>
                      )}
                    </>
                  )}
                </section>
              );
            })}
        </section>
        <div className="real-map-column">
          <SearchMap
            ref={map}
            cards={mapCards}
            selectedId={selected}
            onSelect={(id) => select(id, true)}
            visible={view === "map"}
            onViewport={setPending}
          />
          {pending && (
            <button
              type="button"
              className="search-area"
              onClick={() => {
                const next = {
                  ...query,
                  text,
                  anchor: { kind: "map" as const, ...pending },
                };
                setQuery(next);
                setPlace("Map center");
                void run(next);
              }}
            >
              Search this area · {query.radiusKm ?? 10} km
            </button>
          )}
          <p>
            Panning and zooming do not change results. Select “Search this area”
            to apply the map center.
          </p>
        </div>
      </div>
      {results?.suggestions.length ? (
        <aside>
          Suggestions only:{" "}
          {results.suggestions.map((suggestion) => (
            <button
              type="button"
              key={suggestion}
              onClick={() => setText(suggestion)}
            >
              {suggestion}
            </button>
          ))}
          . Select a suggestion, then Search.
        </aside>
      ) : null}
      <button
        type="button"
        className="duplicate-review-trigger"
        onClick={() => {
          setReviewOpen(true);
          void loadPairs();
        }}
      >
        Review possible duplicates
      </button>
      {filterOpen && (
        <FocusSheet title="Search filters" onClose={() => setFilterOpen(false)}>
          <p>
            OR within a facet; AND between facets and text. Draft changes apply
            only when you select Apply filters and Search.
          </p>
          <fieldset>
            <legend>Occupation categories and descendants</legend>
            <label>
              Find a category
              <input
                value={categoryText}
                onChange={(event) => setCategoryText(event.target.value)}
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={draft.categories?.includes("unspecified") ?? false}
                onChange={(event) =>
                  checkbox("categories", "unspecified", event.target.checked)
                }
              />
              Unspecified occupation
            </label>
            {categories
              .filter(
                (category) =>
                  !categoryText ||
                  `${category.code} ${category.label}`
                    .toLowerCase()
                    .includes(categoryText.toLowerCase()),
              )
              .slice(0, 50)
              .map((category) => (
                <label key={category.code}>
                  <input
                    type="checkbox"
                    checked={draft.categories?.includes(category.code) ?? false}
                    onChange={(event) =>
                      checkbox(
                        "categories",
                        category.code,
                        event.target.checked,
                      )
                    }
                  />
                  {category.code} · {category.label}
                  {category.parentCode
                    ? ` / ${categories.find((parent) => parent.code === category.parentCode)?.label ?? category.parentCode}`
                    : ""}
                </label>
              ))}
            <p>
              Showing up to 50 categories. Narrow the category finder for all
              other labels; parent selections include descendants.
            </p>
          </fieldset>
          <fieldset>
            <legend>Contract groups</legend>
            {CONTRACT_GROUPS.map((value) => (
              <label key={value}>
                <input
                  type="checkbox"
                  checked={draft.contracts?.includes(value) ?? false}
                  onChange={(event) =>
                    checkbox("contracts", value, event.target.checked)
                  }
                />
                {label(value)}
              </label>
            ))}
          </fieldset>
          <fieldset>
            <legend>Work-Location Mode</legend>
            {WORK_LOCATION_MODES.map((value) => (
              <label key={value}>
                <input
                  type="checkbox"
                  checked={draft.workLocationModes?.includes(value) ?? false}
                  onChange={(event) =>
                    checkbox("workLocationModes", value, event.target.checked)
                  }
                />
                {label(value)}
              </label>
            ))}
          </fieldset>
          <fieldset>
            <legend>Publication age</legend>
            <select
              aria-label="Publication age"
              value={draft.ageDays ?? ""}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  ageDays: event.target.value
                    ? (Number(event.target.value) as SearchRequest["ageDays"])
                    : undefined,
                }))
              }
            >
              <option value="">Any available date</option>
              {[1, 3, 7, 14, 30].map((days) => (
                <option key={days} value={days}>
                  {days === 1 ? "24 hours" : `${days} days`}
                </option>
              ))}
            </select>
          </fieldset>
          <fieldset>
            <legend>Delivery Sources</legend>
            {["france-travail", "la-bonne-alternance"].map((value) => (
              <label key={value}>
                <input
                  type="checkbox"
                  checked={
                    draft.sources?.includes(
                      value as "france-travail" | "la-bonne-alternance",
                    ) ?? false
                  }
                  onChange={(event) =>
                    checkbox("sources", value, event.target.checked)
                  }
                />
                {value === "france-travail"
                  ? "France Travail"
                  : "La bonne alternance"}
              </label>
            ))}
          </fieldset>
          <footer>
            <button
              type="button"
              onClick={() => {
                setDraft({
                  ...draft,
                  ...clearFacets,
                  categories: undefined,
                  contracts: undefined,
                  workLocationModes: undefined,
                  ageDays: undefined,
                  sources: undefined,
                  anchor: undefined,
                });
              }}
            >
              Clear all draft filters
            </button>
            <button
              type="button"
              onClick={() => {
                setQuery({ ...draft, radiusKm: query.radiusKm ?? 10 });
                setFilterOpen(false);
              }}
            >
              Apply filters
            </button>
          </footer>
        </FocusSheet>
      )}
      {detailOpen && selected && (
        <FocusSheet
          title="Opportunity Sources and application"
          onClose={() => setDetailOpen(false)}
        >
          {detailError && (
            <p role="alert">
              {detailError} Application links remain unavailable until current
              evidence returns.
            </p>
          )}
          {!detail && !detailError && (
            <p role="status">Refreshing trusted Source evidence…</p>
          )}
          {detail?.id === selected && (
            <SourceDetailView
              detail={detail}
              primaryListingId={primary?.listingId}
              onLocalChange={() => {setDetailOpen(false); if(applied) void run(applied);}}
            />
          )}
        </FocusSheet>
      )}
      {reviewOpen && (
        <FocusSheet
          title="Possible duplicate review"
          onClose={() => setReviewOpen(false)}
        >
          <p>
            {pairs.length} loaded possible pairs. Similarity is not proof; no
            automatic merge occurs here.
          </p>
          <label>
            Required short reason
            <textarea
              value={reason}
              maxLength={500}
              onChange={(event) => setReason(event.target.value)}
              required
            />
          </label>
          {reviewError && <p role="alert">{reviewError}</p>}
          {pairs.map((pair) => (
            <article key={`${pair.leftListingId}:${pair.rightListingId}`}>
              <h3>
                {pair.left.title} / {pair.right.title}
              </h3>
              <p>
                {pair.left.employerName} · {pair.left.sourceKey} /{" "}
                {pair.right.sourceKey}
              </p>
              <p>{pair.reasons.join(" · ")}</p>
              <button
                type="button"
                disabled={reviewBusy || !reason.trim()}
                onClick={() => void review(pair, "merge")}
              >
                Merge this pair
              </button>
              <button
                type="button"
                disabled={reviewBusy || !reason.trim()}
                onClick={() => void review(pair, "keep-separate")}
              >
                Keep this pair separate
              </button>
            </article>
          ))}
          {pairCursor && (
            <button
              type="button"
              disabled={reviewBusy}
              onClick={() => void loadPairs(pairCursor)}
            >
              Load 50 more possible pairs
            </button>
          )}
          {!reviewBusy && !pairs.length && <p>No pending possible pairs.</p>}
        </FocusSheet>
      )}
    </main>
  );
};
