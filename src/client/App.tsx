import React, { useCallback, useEffect, useRef, useState } from "react";
import { Map as MapLibre, Marker, NavigationControl } from "maplibre-gl";
import { sampleJobs, type SampleJob } from "./sample-jobs.js";
import { RealSearchPanel } from "./RealSearchPanel.js";
import { SourceStatusPanel } from "./SourceStatusPanel.js";
import { LocalChangesPanel } from "./LocalChangesPanel.js";
import { SystemPanel } from "./SystemPanel.js";
import "./owner-controls.css";
import { AboutData } from "./AboutData.js";
import { FixturePreview } from "./FixturePreview.js";

const styleUrl =
  "https://data.geopf.fr/annexes/ressources/vectorTiles/styles/PLAN.IGN/standard.json";

type Page = "sample" | "catalog" | "fixture" | "france-travail" | "local-changes" | "about" | "system";
const currentPage = (): Page => {
  const page = window.location.hash.slice(1);
  return page === "catalog" || page === "fixture" || page === "france-travail" || page === "local-changes" || page === "about" || page === "system"
    ? page
    : "sample";
};

export const App: React.FC = () => {
  const [view, setView] = useState<Page>(currentPage);
  const [catalogRevision, setCatalogRevision] = useState(0);
  const refreshCatalog = useCallback(
    () => setCatalogRevision((value) => value + 1),
    [],
  );
  useEffect(() => {
    const restorePage = () => setView(currentPage());
    window.addEventListener("popstate", restorePage);
    window.addEventListener("hashchange", restorePage);
    return () => {
      window.removeEventListener("popstate", restorePage);
      window.removeEventListener("hashchange", restorePage);
    };
  }, []);
  const navigate = (page: Page) => {
    if (page === view) return;
    window.history.pushState(
      null,
      "",
      `${window.location.pathname}${window.location.search}${page === "sample" ? "" : `#${page}`}`,
    );
    setView(page);
  };
  return (
    <>
      <nav className="source-nav" aria-label="Application pages">
        <button
          type="button"
          aria-pressed={view === "sample"}
          onClick={() => navigate("sample")}
        >
          Sample atlas
        </button>
        <button
          type="button"
          aria-pressed={view === "catalog"}
          onClick={() => navigate("catalog")}
        >
          Job catalog
        </button>
        <button
          type="button"
          aria-pressed={view === "fixture"}
          onClick={() => navigate("fixture")}
        >
          Offline fixture preview
        </button>
        <button
          type="button"
          aria-pressed={view === "france-travail"}
          onClick={() => navigate("france-travail")}
        >
          France Travail synchronization
        </button>
        <button type="button" aria-pressed={view === "local-changes"} onClick={() => navigate("local-changes")}>Local changes</button>
        <button type="button" aria-pressed={view === "about"} onClick={() => navigate("about")}>About the data</button>
        <button type="button" aria-pressed={view === "system"} onClick={() => navigate("system")}>System status</button>
      </nav>
      <SourceStatusPanel
        mode={
          view === "france-travail"
            ? "page"
            : view === "catalog" ? "banner" : "hidden"
        }
        onChange={refreshCatalog}
      />
      {view !== "sample" && view !== "fixture" && <SystemPanel mode={view === "system" ? "page" : "banner"} />}
      {view === "catalog" ? (
        <RealSearchPanel key={catalogRevision} />
      ) : view === "fixture" ? (
        <FixturePreview />
      ) : view === "local-changes" ? (
        <LocalChangesPanel />
      ) : view === "about" ? (
        <AboutData />
      ) : view === "sample" ? (
        <SampleAtlas />
      ) : null}
    </>
  );
};

const SampleAtlas: React.FC = () => {
  const [selectedId, setSelectedId] = useState(sampleJobs[0].id);
  const [view, setView] = useState<"list" | "map">("list");
  const [mapWarning, setMapWarning] = useState(false);
  const mapElement = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibre | null>(null);
  const markersRef = useRef(new Map<string, Marker>());
  const listButtons = useRef(new Map<string, HTMLButtonElement>());

  useEffect(() => {
    if (!mapElement.current) return;
    let map: MapLibre;
    try {
      map = new MapLibre({
        container: mapElement.current,
        style: styleUrl,
        center: [2.35, 46.6],
        zoom: 5,
        maxBounds: [
          [-6, 40],
          [12, 52],
        ],
        attributionControl: false,
      });
    } catch {
      setMapWarning(true);
      return;
    }
    mapRef.current = map;
    map.addControl(new NavigationControl(), "top-right");
    map.on("error", () => setMapWarning(true));
    map.on("load", () => setMapWarning(false));

    for (const job of sampleJobs) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "map-pin";
      button.setAttribute(
        "aria-label",
        `Select sample job: ${job.title} in ${job.city}`,
      );
      button.addEventListener("click", () => {
        setSelectedId(job.id);
        const focusCard = () => {
          listButtons.current.get(job.id)?.focus();
          listButtons.current
            .get(job.id)
            ?.scrollIntoView?.({ block: "nearest" });
        };
        if (window.matchMedia?.("(max-width: 760px)").matches) {
          setView("list");
          requestAnimationFrame(focusCard);
        } else {
          focusCard();
        }
      });
      markersRef.current.set(
        job.id,
        new Marker({ element: button })
          .setLngLat([job.longitude, job.latitude])
          .addTo(map),
      );
    }

    return () => {
      markersRef.current.forEach((marker) => marker.remove());
      markersRef.current.clear();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    for (const [id, marker] of markersRef.current) {
      marker.getElement().classList.toggle("selected", id === selectedId);
    }
  }, [selectedId]);

  useEffect(() => {
    if (view === "map") mapRef.current?.resize();
  }, [view]);

  function selectJob(job: SampleJob) {
    setSelectedId(job.id);
    const map = mapRef.current;
    if (!map) return;
    const center: [number, number] = [job.longitude, job.latitude];
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      map.jumpTo({ center, zoom: Math.max(map.getZoom(), 6) });
    } else {
      map.easeTo({ center, zoom: Math.max(map.getZoom(), 6), duration: 650 });
    }
  }

  return (
    <main className="app-shell">
      <header className="masthead">
        <div>
          <p className="eyebrow">An atlas of possibilities / France</p>
          <h1>Work has a place.</h1>
          <p className="intro">
            Explore a handful of imagined roles across France. This is a map
            demo, not a directory of open positions.
          </p>
        </div>
        <strong className="demo-stamp">
          SYNTHETIC DATA
          <br />
          NOT LIVE JOBS
        </strong>
      </header>
      <div className="mobile-switch" role="group" aria-label="Choose view">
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
      <div className="atlas-layout">
        <section
          className={`jobs-panel ${view === "map" ? "mobile-hidden" : ""}`}
          aria-labelledby="jobs-heading"
        >
          <div className="panel-heading">
            <div>
              <p className="eyebrow">01 / Browse</p>
              <h2 id="jobs-heading">
                Sample jobs <span>({sampleJobs.length})</span>
              </h2>
            </div>
            <p>Choose a card to locate it on the map.</p>
          </div>
          <ul className="job-list">
            {sampleJobs.map((job, index) => (
              <li
                key={job.id}
                className={selectedId === job.id ? "active-job" : ""}
              >
                <button
                  type="button"
                  ref={(element) => {
                    if (element) listButtons.current.set(job.id, element);
                    else listButtons.current.delete(job.id);
                  }}
                  aria-pressed={selectedId === job.id}
                  onClick={() => selectJob(job)}
                >
                  <span className="job-index">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="job-copy">
                    <span className="sample-label">Sample job</span>
                    <strong>{job.title}</strong>
                    <span>
                      {job.city} · {job.region}
                    </span>
                    <small>{job.note}</small>
                  </span>
                  <span className="job-arrow" aria-hidden="true">
                    ↗
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
        <section
          className={`map-panel ${view === "list" ? "mobile-hidden" : ""}`}
          aria-label="Map of sample jobs"
        >
          <div className="map-topline">
            <span>02 / Locate</span>
            <span>France · approximate city centers</span>
          </div>
          <div
            ref={mapElement}
            className="map-canvas"
            aria-label="Interactive France map"
          />
          {mapWarning && (
            <p className="map-warning" role="status">
              Map unavailable (tiles or browser graphics). Sample job list
              remains available.
            </p>
          )}
          <div className="map-credit">
            Map data ©{" "}
            <a
              href="https://data.geopf.fr/tms/1.0.0/PLAN.IGN/metadata.json"
              target="_blank"
              rel="noopener noreferrer"
            >
              IGN / PLAN IGN
            </a>{" "}
            · External tiles use network access
          </div>
        </section>
      </div>
      <footer className="footnote">
        A local prototype. All job titles and descriptions are fictional;
        locations mark approximate city centers.
      </footer>
    </main>
  );
};
