import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { Map as MapLibre, Marker, NavigationControl } from "maplibre-gl";
import type { SearchCard } from "../modules/search/types.js";
import { clusterCards, fanOffset } from "./map-clusters.js";
export const IGN_STYLE =
  "https://data.geopf.fr/annexes/ressources/vectorTiles/styles/PLAN.IGN/standard.json";
export type SearchMapHandle = { focusCard: (id: string) => void };
type NavigationBounds = [[number, number], [number, number]];
// Viewport envelopes, not administrative borders or listing-location evidence.
const mainlandBounds: NavigationBounds = [[-5.6, 41.2], [10, 51.6]];
const overseasBounds: NavigationBounds[] = [
  [[-61.9, 15.7], [-60.9, 16.6]], // Guadeloupe
  [[-61.3, 14.3], [-60.7, 14.95]], // Martinique
  [[-54.7, 2], [-51.5, 5.9]], // French Guiana
  [[55.1, -21.5], [55.95, -20.8]], // Réunion
  [[44.95, -13.1], [45.4, -12.5]], // Mayotte
];
const navigationBounds = (longitude: number, latitude: number) =>
  overseasBounds.find(([[west, south], [east, north]]) =>
    longitude >= west && longitude <= east && latitude >= south && latitude <= north,
  ) ?? mainlandBounds;
export const SearchMap = forwardRef<
  SearchMapHandle,
  {
    cards: SearchCard[];
    selectedId: string | null;
    onSelect: (id: string) => void;
    onViewport: (center: { latitude: number; longitude: number }) => void;
    visible: boolean;
  }
>(function SearchMap(
  { cards, selectedId, onSelect, onViewport, visible },
  ref,
) {
  const container = useRef<HTMLDivElement>(null),
    map = useRef<MapLibre | null>(null),
    markers = useRef<Marker[]>([]),
    pendingMarkerFocus = useRef<string | null>(null),
    callbacks = useRef({ onSelect, onViewport });
  callbacks.current = { onSelect, onViewport };
  const [warning, setWarning] = useState(false),
    [fallback, setFallback] = useState(false),
    [revision, setRevision] = useState(0),
    [expanded, setExpanded] = useState<string[]>([]);
  const programmatic = useRef(false),
    allCards = useRef(cards);
  allCards.current = cards;
  useEffect(() => {
    if (!container.current) return;
    let instance: MapLibre;
    try {
      instance = new MapLibre({
        container: container.current,
        style: IGN_STYLE,
        center: [2.35, 46.6],
        zoom: 5,
        minZoom: 5,
        maxBounds: mainlandBounds,
        renderWorldCopies: false,
        attributionControl: false,
      });
    } catch {
      setWarning(true);
      return;
    }
    map.current = instance;
    instance.addControl(new NavigationControl(), "top-right");
    instance.on("error", () => setWarning(true));
    instance.on("load", () => {
      setWarning(false);
      setRevision((value) => value + 1);
    });
    instance.on("moveend", () => {
      setRevision((value) => value + 1);
      if (programmatic.current) {
        programmatic.current = false;
        return;
      }
      const center = instance.getCenter();
      callbacks.current.onViewport({
        latitude: center.lat,
        longitude: center.lng,
      });
    });
    return () => {
      markers.current.forEach((marker) => marker.remove());
      instance.remove();
      map.current = null;
    };
  }, []);
  useEffect(() => {
    if (visible) map.current?.resize();
  }, [visible]);
  useImperativeHandle(
    ref,
    () => ({
      focusCard(id) {
        const instance = map.current,
          card = allCards.current.find((item) => item.id === id),
          location = card?.location;
        if (
          !instance ||
          location?.latitude == null ||
          location.longitude == null
        )
          return;
        programmatic.current = true;
        instance.setMaxBounds(navigationBounds(location.longitude, location.latitude));
        // Changing bounds may itself emit moveend before the focus movement.
        programmatic.current = true;
        const options = {
          center: [location.longitude, location.latitude] as [number, number],
          zoom: Math.max(instance.getZoom(), 10),
        };
        if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
          instance.jumpTo(options);
        else instance.easeTo({ ...options, duration: 400 });
        setExpanded([id]);
        setRevision((value) => value + 1);
        pendingMarkerFocus.current =
          window.matchMedia?.("(max-width: 760px)").matches && !visible
            ? null
            : id;
      },
    }),
    [visible],
  );
  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const activeId = markers.current
      .find((marker) => marker.getElement() === document.activeElement)
      ?.getElement().dataset.opportunityId;
    const focusId = pendingMarkerFocus.current ?? activeId;
    markers.current.forEach((marker) => marker.remove());
    markers.current = [];
    const project = (point: [number, number]) => instance.project(point);
    for (const cluster of clusterCards(cards, project)) {
      const fan =
        cluster.coincident &&
        cluster.cards.some((card) => expanded.includes(card.id));
      if (cluster.cards.length > 1 && !fan) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "search-cluster";
        button.textContent = String(cluster.cards.length);
        button.setAttribute(
          "aria-label",
          `${cluster.cards.length} opportunities ${cluster.coincident ? "at the same point; choose individual" : "nearby; zoom in"}`,
        );
        button.addEventListener("click", () => {
          if (cluster.coincident)
            setExpanded(cluster.cards.map((card) => card.id));
          else {
            programmatic.current = true;
            instance.easeTo({
              center: cluster.coordinate,
              zoom: Math.min(22, instance.getZoom() + 2),
              duration: window.matchMedia?.("(prefers-reduced-motion: reduce)")
                .matches
                ? 0
                : 400,
            });
            setExpanded(cluster.cards.map((card) => card.id));
          }
        });
        markers.current.push(
          new Marker({ element: button })
            .setLngLat(cluster.coordinate)
            .addTo(instance),
        );
      } else
        for (const [index, card] of cluster.cards.entries()) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = `map-pin ${card.id === selectedId ? "selected" : ""}`;
          button.dataset.opportunityId = card.id;
          button.setAttribute(
            "aria-label",
            `Select opportunity: ${card.title}`,
          );
          button.textContent = String(index + 1);
          button.addEventListener("click", () =>
            callbacks.current.onSelect(card.id),
          );
          markers.current.push(
            new Marker({
              element: button,
              offset: fan ? fanOffset(index, cluster.cards.length) : [0, 0],
            })
              .setLngLat([card.location!.longitude!, card.location!.latitude!])
              .addTo(instance),
          );
        }
    }
    if (
      focusId &&
      !(window.matchMedia?.("(max-width: 760px)").matches && !visible)
    ) {
      const target = markers.current.find(
        (marker) => marker.getElement().dataset.opportunityId === focusId,
      );
      target?.getElement().focus();
      if (target) pendingMarkerFocus.current = null;
    }
  }, [cards, selectedId, expanded, revision, visible]);
  function useFallback() {
    if (!map.current) return;
    map.current.setStyle({
      version: 8,
      sources: {
        osm: {
          type: "raster",
          tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
          tileSize: 256,
          attribution: "© OpenStreetMap contributors",
        },
      },
      layers: [{ id: "osm", type: "raster", source: "osm" }],
    });
    setFallback(true);
    setWarning(false);
  }
  return (
    <section className="real-map" aria-label="Map of matching opportunities">
      <div
        ref={container}
        className="map-canvas"
        aria-label="Interactive results map"
      />
      {warning && (
        <p role="status" className="map-warning">
          Map unavailable. Search, list and Source details remain usable.
          <button type="button" onClick={useFallback} disabled={!map.current}>
            Use OpenStreetMap Standard fallback
          </button>
        </p>
      )}
      {expanded.length > 1 && (
        <div
          className="coincident-choices"
          aria-label="Choose individual mapped opportunity"
        >
          <p>
            Choose an opportunity. Marker offsets separate buttons; job
            coordinates do not change.
          </p>
          {cards
            .filter((card) => expanded.includes(card.id))
            .map((card) => (
              <button
                type="button"
                key={card.id}
                onClick={() => onSelect(card.id)}
              >
                {card.title} · {card.source.name}
              </button>
            ))}
        </div>
      )}
      <p className="map-credit">
        {fallback ? (
          <>
            ©{" "}
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noopener noreferrer"
            >
              OpenStreetMap contributors
            </a>{" "}
            · Standard tiles
          </>
        ) : (
          <>
            ©{" "}
            <a
              href="https://data.geopf.fr/tms/1.0.0/PLAN.IGN/metadata.json"
              target="_blank"
              rel="noopener noreferrer"
            >
              IGN / PLAN IGN
            </a>
          </>
        )}{" "}
        · External network tiles use normal browser caching. No offline download
        or prefetch.
      </p>
    </section>
  );
});
