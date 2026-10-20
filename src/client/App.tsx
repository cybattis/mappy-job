import React, { useCallback, useEffect, useState } from "react";
import { RealSearchPanel } from "./RealSearchPanel.js";
import { SourceStatusPanel } from "./SourceStatusPanel.js";
import { LocalChangesPanel } from "./LocalChangesPanel.js";
import { SystemPanel } from "./SystemPanel.js";
import "./owner-controls.css";
import { AboutData } from "./AboutData.js";
import { ThemeToggle } from "./ThemeToggle.js";

type Page = "catalog" | "france-travail" | "local-changes" | "about" | "system";
const currentPage = (): Page => {
  const page = window.location.hash.slice(1);
  return page === "catalog" || page === "france-travail" || page === "local-changes" || page === "about" || page === "system"
    ? page
    : "catalog";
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
      `${window.location.pathname}${window.location.search}#${page}`,
    );
    setView(page);
  };
  return (
    <>
      <nav className={`source-nav${view === "catalog" ? " catalog-nav" : ""}`} aria-label="Application pages">
        <button
          type="button"
          aria-pressed={view === "catalog"}
          onClick={() => navigate("catalog")}
        >
          Job catalog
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
        <div className="nav-utilities">
          {view !== "system" && <SystemPanel mode="banner" />}
          <ThemeToggle />
        </div>
      </nav>
      <SourceStatusPanel
        mode={
          view === "france-travail"
            ? "page"
            : "hidden"
        }
        onChange={refreshCatalog}
      />
      {view === "system" && <SystemPanel mode="page" />}
      {view === "catalog" ? (
        <RealSearchPanel key={catalogRevision} />
      ) : view === "local-changes" ? (
        <LocalChangesPanel />
      ) : view === "about" ? (
        <AboutData />
      ) : null}
    </>
  );
};
