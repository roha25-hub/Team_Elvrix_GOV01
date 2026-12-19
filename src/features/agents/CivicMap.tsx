import { useState, useEffect, useRef, useMemo } from "react";
import { MapContainer, Marker, Popup, TileLayer, useMap } from "react-leaflet";
import { LocateFixed } from "lucide-react";
import { useReducedMotion } from "motion/react";
import {
  divIcon,
  latLngBounds,
  type Map as LeafletMap,
  type Marker as LeafletMarker,
} from "leaflet";
import "leaflet/dist/leaflet.css";
import { Link } from "react-router";
import type { Grievance } from "@/types/grievance";
import { categories } from "@/utils/categories";
import { demo } from "@/hooks/useGrievances";
import { coordinates } from "./model";
const tileUrl =
  import.meta.env.VITE_MAP_TILE_URL ||
  (demo ? "https://tile.openstreetmap.org/{z}/{x}/{y}.png" : "");
const pin = divIcon({ className: "cc-pin", iconSize: [30, 30] });
function Fit({ points }: { points: [number, number][] }) {
  const map = useMap();
  useEffect(() => {
    const fit = () => {
      map.invalidateSize({ pan: false });
      map.fitBounds(latLngBounds(points), {
        padding: [42, 42],
        maxZoom: 15,
        animate: false,
      });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map, points]);
  return null;
}
export default function CivicMap({ cases }: { cases: Grievance[] }) {
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const refs = useRef(new Map<string, LeafletMarker>());
  const map = useRef<LeafletMap>(null);
  const origin = useRef<HTMLElement | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  useEffect(() => {
    if (!tileUrl || state !== "loading") return;
    const timer = window.setTimeout(() => setState("failed"), 7000);
    return () => clearTimeout(timer);
  }, [state]);
  const reduced = useReducedMotion();
  const filtered = useMemo(
    () =>
      cases.filter(
        (g) =>
          (!category || g.category === category) &&
          (!status || g.status === status),
      ),
    [cases, category, status],
  );
  const markers = useMemo(
    () =>
      filtered.flatMap((g) => {
        const point = coordinates(g);
        return point ? [{ g, point }] : [];
      }),
    [filtered],
  );
  const points = useMemo(() => markers.map((m) => m.point), [markers]);
  return (
    <section className="cc-panel cc-geo">
      <div className="cc-filter">
        <h2>Civic intelligence map</h2>
        <select
          aria-label="Category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="">All categories</option>
          {Object.entries(categories).map(([key, [name]]) => (
            <option value={key} key={key}>
              {name}
            </option>
          ))}
        </select>
        <select
          aria-label="Status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">All statuses</option>
          {[...new Set(cases.map((g) => g.status))].map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        {(category || status) && (
          <button
            className="cc-link"
            onClick={() => {
              setCategory("");
              setStatus("");
            }}
          >
            Clear filters
          </button>
        )}
      </div>
      <p>
        {markers.length} of {filtered.length} matching cases mapped.{" "}
        {demo ? "Sample locations are approximate." : ""} Cases without
        coordinates remain listed.
      </p>
      {markers.length > 0 && (
        <>
          {!tileUrl && (
            <div className="cc-tile-warning">
              No basemap configured. Showing relative marker positions.
            </div>
          )}
          {state === "failed" && (
            <div className="cc-tile-warning" role="status">
              Map tiles unavailable. Markers and case links remain available.{" "}
              <button onClick={() => setState("loading")}>Retry tiles</button>
            </div>
          )}
        </>
      )}
      <div
        className="cc-map-layout"
        onKeyDownCapture={(e) => {
          if (
            e.key === "Escape" &&
            map.current?.getContainer().querySelector(".leaflet-popup")
          ) {
            e.stopPropagation();
            map.current.closePopup();
            origin.current?.focus();
            origin.current = null;
          }
        }}
      >
        {markers.length ? (
          <MapContainer
            ref={map}
            center={markers[0].point}
            zoom={12}
            scrollWheelZoom={false}
            className="cc-map"
            attributionControl
          >
            <Fit points={points} />
            {tileUrl && state !== "failed" && (
              <TileLayer
                url={tileUrl}
                attribution={
                  import.meta.env.VITE_MAP_ATTRIBUTION ||
                  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                }
                eventHandlers={{
                  tileload: () => setState("ready"),
                  tileerror: () => setState("failed"),
                }}
              />
            )}
            {markers.map(({ g, point }) => (
              <Marker
                ref={(marker) => {
                  if (marker) refs.current.set(g.id, marker);
                  else refs.current.delete(g.id);
                }}
                key={g.id}
                position={point}
                icon={pin}
                title={g.title}
                alt={g.title}
                eventHandlers={{
                  click: (e) => {
                    origin.current = e.target.getElement();
                  },
                  add: (e) =>
                    e.target.getElement()?.setAttribute("aria-label", g.title),
                }}
              >
                <Popup maxWidth={210} maxHeight={205}>
                  <strong>{g.title}</strong>
                  <p>
                    {g.location} · {g.status}
                  </p>
                  <Link to={"/officer/" + encodeURIComponent(g.id)}>
                    Open case {g.id}
                  </Link>
                </Popup>
              </Marker>
            ))}
          </MapContainer>
        ) : (
          <p className="state" role="status">
            {filtered.length
              ? "No coordinates supplied for these cases."
              : "No matching cases."}
          </p>
        )}
        <div className="cc-map-list">
          {filtered.map((g) => (
            <div key={g.id}>
              <Link to={"/officer/" + encodeURIComponent(g.id)}>
                <small>
                  {g.id} · {g.status}
                </small>
                <strong>{g.title}</strong>
                <p>
                  {g.location}
                  {!coordinates(g) ? " · Unmapped" : ""}
                </p>
              </Link>
              {coordinates(g) && (
                <button
                  aria-label={"Locate " + g.title}
                  onClick={(e) => {
                    origin.current = e.currentTarget;
                    const marker = refs.current.get(g.id);
                    const current = map.current;
                    if (!marker || !current) return;
                    current.getContainer().scrollIntoView({
                      block: "nearest",
                      behavior: reduced ? "instant" : "smooth",
                    });
                    current.setView(
                      marker.getLatLng(),
                      Math.max(14, current.getZoom()),
                      { animate: false },
                    );
                    marker.openPopup();
                    marker.getElement()?.focus({ preventScroll: true });
                  }}
                >
                  <LocateFixed size={18} />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
