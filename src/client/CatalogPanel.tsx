import { ListingCorrections } from "./LocalChangesPanel.js";
import lbaLogo from "./assets/la-bonne-alternance.svg";
import franceTravailLogo from "./assets/france-travail.svg";
import React, { useEffect, useRef, useState } from "react";

import type { ListingDetails } from "../modules/source-ingestion/listing-details.js";
import type {
  CatalogCard,
  CatalogDetail,
} from "../modules/catalog/read-catalog.js";

const detailLabels: Record<ListingDetails["sections"][number]["key"], string> =
  {
    employer: "Employer",
    occupation: "Occupation",
    contract: "Contract",
    experience: "Experience",
    training: "Training",
    languages: "Languages",
    licences: "Licences",
    skills: "Skills",
    salary: "Salary",
    "working-time": "Working time",
    "working-conditions": "Working conditions",
    accessibility: "Accessibility",
    industry: "Industry",
    positions: "Positions",
    publisher: "Publisher",
  };
const omissionLabels: Record<ListingDetails["omitted"][number], string> = {
  contacts: "Contact details",
  "external-images": "External images",
  "external-links": "External links",
  "unknown-fields": "Unsupported Source fields",
};

type CatalogPage = { items: CatalogCard[]; nextCursor: string | null };

const catalogDate = (value: string | null | undefined): React.ReactNode => {
  if (!value) return "Unknown";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? (
    "Unknown"
  ) : (
    <time dateTime={date.toISOString()}>{date.toISOString()} (UTC)</time>
  );
};

const readJson = async <T,>(url: string, signal: AbortSignal): Promise<T> => {
  const response = await fetch(url, { signal, credentials: "same-origin" });
  if (!response.ok)
    throw new Error(`Catalog request failed (${response.status})`);
  return response.json() as Promise<T>;
};

export const CatalogPanel: React.FC = () => {
  const [items, setItems] = useState<CatalogCard[]>([]);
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
      .then((page) => {
        if (!controller.signal.aborted) {
          setItems(page.items);
          setNextCursor(page.nextCursor);
          setLoading(false);
        }
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(
          cause instanceof Error ? cause.message : "Catalog unavailable",
        );
        setLoading(false);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    const refresh = () => {
      setDetail(null);
      setError(null);
      setDetailRequest((value) => value + 1);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [selectedId]);

  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();
    readJson<CatalogDetail>(
      `/api/opportunities/${encodeURIComponent(selectedId)}`,
      controller.signal,
    )
      .then((result) => {
        if (!controller.signal.aborted) setDetail(result);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setDetail(null);
          setError(
            cause instanceof Error ? cause.message : "Listing unavailable",
          );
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
      const page = await readJson<CatalogPage>(
        `/api/opportunities?limit=20&cursor=${encodeURIComponent(nextCursor)}`,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setItems((current) => [...current, ...page.items]);
      setNextCursor(page.nextCursor);
    } catch (cause) {
      if (!controller.signal.aborted)
        setError(
          cause instanceof Error ? cause.message : "Catalog unavailable",
        );
    } finally {
      if (!controller.signal.aborted) setLoading(false);
      if (pageRequest.current === controller) pageRequest.current = null;
    }
  }

  const visibleDetail = detail?.id === selectedId && !error ? detail : null;
  return (
    <main className="app-shell catalog-shell">
      <header className="masthead">
        <div>
          <p className="eyebrow">Private catalog / Source listings</p>
          <h1>Employment opportunities.</h1>
          <p className="intro">
            Current Source listings appear with destination check dates. Offline
            fixtures and their destination checks are synthetic. Empty does not
            mean no opportunities exist.
          </p>
        </div>
      </header>
      <div className="catalog-layout">
        <section className="jobs-panel" aria-labelledby="catalog-heading">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">01 / Explore</p>
              <h2 id="catalog-heading">
                Catalog <span>({items.length})</span>
              </h2>
            </div>
          </div>
          {error && (
            <p role="alert" className="catalog-alert">
              {error}
            </p>
          )}
          {loading && items.length === 0 && (
            <p role="status">Loading catalog...</p>
          )}
          {!loading && items.length === 0 && (
            <p role="status">
              {nextCursor
                ? "No verified listings in this page. Load more to continue searching."
                : "No verified listings available. Sample atlas remains open without Source credentials."}
            </p>
          )}
          <ul className="job-list">
            {items.map((item, index) => (
              <li
                key={item.id}
                className={selectedId === item.id ? "active-job" : ""}
              >
                <button
                  type="button"
                  aria-pressed={selectedId === item.id}
                  onClick={() => {
                    setDetail(null);
                    setError(null);
                    setSelectedId(item.id);
                    setDetailRequest((current) => current + 1);
                  }}
                >
                  <span className="job-index">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="job-copy">
                    <strong>{item.title}</strong>
                    <span>{item.employerName ?? "Employer not specified"}</span>
                  </span>
                  <span className="job-arrow" aria-hidden="true">
                    ↗
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {nextCursor && (
            <button
              className="catalog-more"
              type="button"
              onClick={() => void loadMore()}
              disabled={loading}
            >
              Load more
            </button>
          )}
        </section>
        <section className="catalog-detail" aria-label="Selected opportunity">
          {!selectedId && (
            <p>Select position to review Source and application destination.</p>
          )}
          {selectedId && !visibleDetail && !error && (
            <p role="status">Loading position...</p>
          )}
          {visibleDetail && <SourceDetailView detail={visibleDetail} />}
        </section>
      </div>
    </main>
  );
};

export const SourceDetailView: React.FC<{
  detail: CatalogDetail;
  primaryListingId?: string;
  onLocalChange?: () => void;
}> = ({ detail, primaryListingId, onLocalChange }) => {
  const listings = [...detail.listings].sort(
    (left, right) =>
      Number(right.id === primaryListingId) -
      Number(left.id === primaryListingId),
  );
  const claims = (listing: CatalogDetail["listings"][number]) => ({
    title: listing.title,
    description: listing.description,
    employer: listing.employerName,
    publication: listing.publishedAt,
    update: listing.updatedAt ?? null,
    contract: listing.normalized?.contractCode ?? null,
    occupation: listing.normalized?.occupationCodes ?? [],
    "work-location mode": listing.normalized?.workLocationMode ?? null,
    location: listing.location ?? null,
    "Source details": listing.details ?? null,
  });
  const fields = Object.keys(
    listings[0] ? claims(listings[0]) : {},
  ) as (keyof ReturnType<typeof claims>)[];
  const differences = fields.filter(
    (field) =>
      new Set(listings.map((listing) => JSON.stringify(claims(listing)[field])))
        .size > 1,
  );
  return (
    <>
      {listings.length > 1 && (
        <p className="source-differences">
          {listings.length} Source listings.{" "}
          {differences.length
            ? `Sources differ: ${differences.join(", ")}.`
            : "Shown values agree; each Source retains its own evidence."}{" "}
          Review each Source below.
        </p>
      )}
      {listings.map((listing) => {
        const fixture = listing.source.key === "fixture";
        return (
          <article key={listing.id}>
            <p className="eyebrow">
              {listing.source.key === "france-travail" && (
                <img
                  src={franceTravailLogo}
                  alt="France Travail logo"
                  width="36"
                  height="36"
                />
              )}{" "}
              Source: {listing.source.name}
              {fixture && " · Synthetic fixture"}
            </p>
            {listing.source.key === "la-bonne-alternance" && <img src={lbaLogo} alt="La bonne alternance logo" width="120" />}
            <h2>{listing.title}</h2>
            <p>
              {listing.employerName ?? "Employer not specified"}
              {listing.location?.label ? ` · ${listing.location.label}` : ""}
            </p>
            {listing.description ? (
              <p className="catalog-description">{listing.description}</p>
            ) : (
              <p>Description not provided.</p>
            )}
            {listing.details && (
              <section aria-label="Source listing details">
                {listing.details.sections.map((section) => (
                  <div key={section.key}>
                    <h3>{detailLabels[section.key]}</h3>
                    <ul>
                      {section.values.map((value, index) => (
                        <li key={index} className="catalog-description">
                          {value}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                {listing.details.omitted.length > 0 && (
                  <p>
                    Omitted from Source display:{" "}
                    {listing.details.omitted
                      .map((key) => omissionLabels[key])
                      .join(", ")}
                    .
                  </p>
                )}
              </section>
            )}
            {fixture && (
              <p>
                Synthetic fixture. Simulated destination check. This is not a
                verified live job.
              </p>
            )}
            {!fixture && <p>Source reports available. The Source website may require sign-in to apply.</p>}
            <dl className="catalog-provenance">
              <dt>Lifecycle</dt>
              <dd>{listing.lifecycle ?? "Unknown"}</dd>
              <dt>Source listing ID</dt>
              <dd>{listing.sourceListingId ?? "Unknown"}</dd>
              <dt>Source</dt>
              <dd>
                {listing.source.name} ({listing.source.key})
              </dd>
              <dt>Publisher</dt>
              <dd>
                {listing.upstreamPublisher
                  ? `Published by ${listing.upstreamPublisher.name}`
                  : "Not specified"}
              </dd>
              <dt>Publisher listing ID</dt>
              <dd>{listing.upstreamPublisher?.listingId ?? "Not specified"}</dd>
              <dt>Publication date</dt>
              <dd>{catalogDate(listing.publishedAt)}</dd>
              <dt>Update date</dt>
              <dd>{catalogDate(listing.updatedAt)}</dd>
              <dt>Last observed</dt>
              <dd>{catalogDate(listing.lastObservedAt)}</dd>
              <dt>
                {fixture
                  ? "Simulated destination check"
                  : "Destination checked"}
              </dt>
              <dd>{catalogDate(listing.destinationCheckedAt)}</dd>
              <dt>Location Precision</dt>
              <dd>{listing.location?.precision ?? "Unknown"}</dd>
              <dt>Commune code</dt>
              <dd>{listing.location?.communeCode ?? "Not specified"}</dd>
              <dt>Postal code</dt>
              <dd>{listing.location?.postalCode ?? "Not specified"}</dd>
              <dt>Geography reference</dt>
              <dd>{listing.location?.referenceVersion ?? "Not specified"}</dd>
              <dt>Location transformation version</dt>
              <dd>
                {listing.location?.transformationVersion ?? "Not specified"}
              </dd>
              <dt>Normalized location coordinates</dt>
              <dd>
                {listing.location?.latitude != null &&
                listing.location.longitude != null
                  ? `${listing.location.latitude}, ${listing.location.longitude}`
                  : "Not specified"}
              </dd>
              <dt>Original Source coordinates</dt>
              <dd>
                {listing.location?.sourceCoordinates?.latitude != null &&
                listing.location.sourceCoordinates.longitude != null
                  ? `${listing.location.sourceCoordinates.latitude}, ${listing.location.sourceCoordinates.longitude} (${listing.location.sourceCoordinates.precision ?? "unknown precision"})`
                  : "Not supplied"}
              </dd>
              <dt>Contract code</dt>
              <dd>{listing.normalized?.contractCode ?? "Not specified"}</dd>
              <dt>Occupation codes</dt>
              <dd>
                {listing.normalized?.occupationCodes?.join(", ") ||
                  "Not specified"}
              </dd>
              <dt>Work-Location Mode</dt>
              <dd>{listing.normalized?.workLocationMode ?? "Not specified"}</dd>
              <dt>Transformation version</dt>
              <dd>{listing.transformationVersion ?? "Unknown"}</dd>
              <dt>Transformation disclosures</dt>
              <dd>
                {Object.keys(listing.normalizationMetadata ?? {}).length ? (
                  <ul>
                    {Object.entries(listing.normalizationMetadata).map(
                      ([field, disclosure]) => (
                        <li key={field}>
                          {field}:{" "}
                          {typeof disclosure === "object" && disclosure !== null
                            ? Object.entries(disclosure)
                                .filter(
                                  ([, value]) => typeof value === "string",
                                )
                                .map(([key, value]) => `${key}: ${value}`)
                                .join("; ")
                            : "No disclosure provided"}
                        </li>
                      ),
                    )}
                  </ul>
                ) : (
                  "No transformations disclosed"
                )}
              </dd>
              {listing.sourceDates && <><dt>Original date evidence</dt><dd><ul>{Object.entries(listing.sourceDates).map(([field,evidence])=><li key={field}>{field}: {evidence.original ?? "Not supplied"} · UTC: {evidence.utc ?? "Unknown"} · Timezone: {evidence.timezone ?? "Not supplied"} · {evidence.status}</li>)}</ul></dd></>}
              <dt>Attribution</dt>
              <dd>{listing.source.attribution}</dd>
              <dt>Source terms</dt>
              <dd>Source terms version: {listing.source.termsVersion}</dd>
              <dt>License</dt>
              <dd>
                {listing.source.license ? (
                  <a
                    href={listing.source.license.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {listing.source.license.label}
                  </a>
                ) : fixture ? (
                  "Synthetic fixture; no upstream license"
                ) : (
                  "No separate license specified"
                )}
              </dd>
            </dl>
            {!fixture && listing.originalUrl && <p><a href={`/api/listings/${encodeURIComponent(listing.id)}/original`} target="_blank" rel="noopener noreferrer">Original Source listing</a></p>}
            <a
              className="catalog-apply"
              href={fixture ? listing.applicationDestination.url : `/api/listings/${encodeURIComponent(listing.id)}/apply`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {fixture ? "Open synthetic fixture destination at" : "Apply on"}{" "}
              {listing.applicationDestination.domain} ↗
            </a>
            {!fixture && <ListingCorrections key={listing.id} listing={listing} onChange={onLocalChange} />}
          </article>
        );
      })}
    </>
  );
};
