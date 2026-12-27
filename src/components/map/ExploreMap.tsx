"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import "./map.css";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import type { ExpressionSpecification, GeoJSONSource, Map as MapLibreMap, Marker, PaddingOptions } from "maplibre-gl";
import { ButtonLink } from "@/components/ButtonLink";
import { Icon } from "@/components/Icon";
import { Cover, RatingPill, VerifiedBadge } from "@/components/ui";
import { KOCHI, NEARBY_KM, NO_FILTERS, distanceM, externalDirectionsUrl, filterForMap, fmtDistance, fmtDuration, type LatLng, type MapFilters, type MapPoint } from "@/lib/logic/geo";

export interface MapRestaurant {
  id: string;
  name: string;
  cuisines: string;
  area: string;
  address: string;
  fullAddress: string;
  imageUrl: string;
  rating: number;
  ratingCount: number;
  priceLevel: number;
  price: string;
  hours: string;
  openNow: boolean;
  verified: boolean;
  accepting: boolean;
  point: MapPoint | null;
  freeSlots: number;
  slots: { time: string; label: string }[];
}

type Mode = "drive" | "walk";
type Origin = LatLng & { kind: "gps" | "picked"; accuracy?: number };
type RouteInfo = { id: string; mode: Mode; distanceM: number; durationS: number; line: [number, number][]; exact: boolean };
type RouteState = { status: "idle" } | { status: "loading" } | { status: "error"; text: string } | { status: "ready"; route: RouteInfo };
type Sheet = "peek" | "half" | "full";

const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
const BUILDINGS = "sd-buildings-3d";
const PITCH_3D = 58;
const PIN = '<svg viewBox="0 0 36 44" aria-hidden="true"><path class="map-pin-body" d="M18 1.5C8.9 1.5 1.5 8.8 1.5 17.8 1.5 30 18 42.5 18 42.5S34.5 30 34.5 17.8C34.5 8.8 27.1 1.5 18 1.5Z"/><path class="map-pin-icon" d="M13 10v5a2 2 0 0 0 2 2 2 2 0 0 0 2-2v-5M15 10v15M22.5 17.5V10c-1.7.6-2.7 2.4-2.7 5v2.5h2.7Zm0 0V25"/></svg>';

const LOCATION_ERRORS: Record<number, string> = {
  1: "Location is blocked for SmartDine. Allow it in your browser settings, or set a starting point on the map.",
  2: "Your device could not find its location. Try again, or set a starting point on the map.",
  3: "Finding your location took too long. Try again, or set a starting point on the map.",
};

export function ExploreMap({ restaurants, date, today, party, initialId, inAppRoutes }: { restaurants: MapRestaurant[]; date: string; today: string; party: number; initialId: string | null; /** false: no route key on the server, so directions open Google Maps */ inAppRoutes: boolean }) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [filters, setFilters] = useState<MapFilters>(NO_FILTERS);
  const [selectedId, setSelectedId] = useState<string | null>(() => (restaurants.some((r) => r.id === initialId) ? initialId : null));
  const [origin, setOrigin] = useState<Origin | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [mode, setMode] = useState<Mode>("drive");
  const [route, setRoute] = useState<RouteState>({ status: "idle" });
  const [sheet, setSheet] = useState<Sheet>(selectedId ? "half" : "peek");
  const [mapState, setMapState] = useState<"loading" | "ready" | "failed" | "unsupported">("loading");
  const [attempt, setAttempt] = useState(0);
  const [is3D, setIs3D] = useState(false);
  const [bearing, setBearing] = useState(0);
  const [note3D, setNote3D] = useState<string | null>(null);

  const box = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const routeCard = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const lib = useRef<typeof import("maplibre-gl") | null>(null);
  const markers = useRef(new Map<string, { marker: Marker; el: HTMLButtonElement }>());
  const youMarker = useRef<Marker | null>(null);
  const request = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const pickedFor = useRef<string | null>(null);
  const pickingRef = useRef(false);

  const cuisines = useMemo(() => [...new Set(restaurants.flatMap((r) => r.cuisines.split(",").map((c) => c.trim())).filter(Boolean))].sort(), [restaurants]);
  const shown = useMemo(() => filterForMap(restaurants, filters, origin), [restaurants, filters, origin]);
  const selected = restaurants.find((r) => r.id === selectedId) ?? null;
  const activeFilters = [filters.cuisine, filters.minRating, filters.maxPrice, filters.available, filters.nearby].filter(Boolean).length;

  /** Room taken by the panel (desktop) or the sheet (phones), so the map centres on what is visible. */
  const padding = useCallback((): PaddingOptions => {
    const h = root.current?.clientHeight ?? 600;
    if (window.matchMedia("(min-width: 900px)").matches) return { top: 72, right: 88, bottom: 56, left: 460 };
    // The half-open sheet is 50% plus half the bottom navigation (map.css); the rest clears the attribution line.
    const nav = document.querySelector<HTMLElement>(".bottom-nav")?.offsetHeight ?? 0;
    return { top: 136, right: 64, bottom: Math.round((h + nav) / 2) + 32, left: 32 };
  }, []);

  /** The same room as a camera offset. (Padding given to easeTo stays on the map and would be added again by fitBounds.) */
  const offset = useCallback((): [number, number] => {
    const p = padding();
    return [((p.left ?? 0) - (p.right ?? 0)) / 2, ((p.top ?? 0) - (p.bottom ?? 0)) / 2];
  }, [padding]);

  const clearRoute = useCallback(() => {
    request.current?.abort();
    setRoute({ status: "idle" });
  }, []);

  const select = useCallback(
    (id: string | null) => {
      setSelectedId(id);
      clearRoute();
      setSheet(id ? "half" : "peek");
      const url = new URL(window.location.href);
      if (id) url.searchParams.set("r", id);
      else url.searchParams.delete("r");
      window.history.replaceState(null, "", url);
      requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
    },
    [clearRoute],
  );

  // ---------- map ----------

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      request.current?.abort();
    };
  }, []);

  useEffect(() => {
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pins = markers.current;
    setMapState("loading");
    void import("maplibre-gl")
      .then((ml) => {
        if (gone || !box.current) return;
        lib.current = ml;
        ml.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString());
        const points = restaurants.flatMap((r) => (r.point ? [r.point] : []));
        const first = restaurants.find((r) => r.id === initialId)?.point;
        let m: MapLibreMap;
        try {
          m = new ml.Map({ container: box.current, style: STYLE_URL, center: [KOCHI.lng, KOCHI.lat], zoom: 11.5, maxPitch: 70, attributionControl: false });
        } catch (err) {
          setMapState(err instanceof ml.GPUInitializationError ? "unsupported" : "failed");
          return;
        }
        map.current = m;
        m.addControl(new ml.AttributionControl({ compact: false }), "bottom-right");
        if (first) m.easeTo({ center: [first.lng, first.lat], zoom: first.exact ? 16 : 14, offset: offset(), duration: 0 });
        else if (points.length) {
          const b = new ml.LngLatBounds();
          points.forEach((p) => b.extend([p.lng, p.lat]));
          m.fitBounds(b, { padding: padding(), maxZoom: 14, animate: false });
        }
        timer = setTimeout(() => setMapState((s) => (s === "loading" ? "failed" : s)), 20_000);
        m.on("load", () => {
          clearTimeout(timer);
          prepareStyle(m);
          setMapState("ready");
        });
        m.on("error", () => {
          // Before the style is in, nothing can be drawn. Later errors are single tiles, which MapLibre retries.
          if (!m.isStyleLoaded() && !m.getSource("sd-route")) setMapState((s) => (s === "loading" ? "failed" : s));
        });
        m.on("rotate", () => setBearing(m.getBearing()));
        m.on("click", (e) => {
          if (!pickingRef.current) return;
          setOrigin({ lat: e.lngLat.lat, lng: e.lngLat.lng, kind: "picked" });
          setPicking(false);
          setLocationError(null);
        });
      })
      .catch(() => !gone && setMapState("failed"));
    return () => {
      gone = true;
      clearTimeout(timer);
      pins.clear();
      youMarker.current = null;
      map.current?.remove(); // also removes its listeners, markers and worker
      map.current = null;
    };
    // Built once per attempt; later changes are applied by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  // Restaurant markers. Places that only have an area share its centre, so they are fanned out on screen.
  useEffect(() => {
    const m = map.current;
    const ml = lib.current;
    if (!m || !ml || mapState !== "ready") return;
    const visible = new Set(shown.map((r) => r.id));
    const stacked = new Map<string, string[]>();
    for (const r of restaurants) if (r.point && !r.point.exact) stacked.set(`${r.point.lat},${r.point.lng}`, [...(stacked.get(`${r.point.lat},${r.point.lng}`) ?? []), r.id]);
    for (const r of restaurants) {
      if (!r.point) continue;
      let pin = markers.current.get(r.id);
      if (!pin) {
        const el = document.createElement("button");
        el.type = "button";
        el.innerHTML = PIN;
        const label = document.createElement("span");
        label.className = "map-pin-name";
        label.textContent = r.name;
        el.append(label);
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          select(r.id);
        });
        const group = stacked.get(`${r.point.lat},${r.point.lng}`) ?? [r.id];
        const x = (group.indexOf(r.id) - (group.length - 1) / 2) * 44;
        pin = { el, marker: new ml.Marker({ element: el, anchor: "bottom", offset: [r.point.exact ? 0 : x, 0] }).setLngLat([r.point.lng, r.point.lat]).addTo(m) };
        markers.current.set(r.id, pin);
      }
      const on = r.id === selectedId;
      pin.el.classList.add("map-pin");
      pin.el.classList.toggle("is-area", !r.point.exact);
      pin.el.classList.toggle("is-selected", on);
      pin.el.hidden = !visible.has(r.id) && !on;
      pin.el.setAttribute("aria-label", `${r.name}, ${r.cuisines}${r.point.exact ? "" : `. Approximate: ${r.area}`}`);
      pin.el.setAttribute("aria-pressed", String(on));
    }
  }, [restaurants, shown, selectedId, mapState, select]);

  useEffect(() => {
    const p = selected?.point;
    if (!p || mapState !== "ready") return;
    map.current?.easeTo({ center: [p.lng, p.lat], zoom: Math.max(map.current.getZoom(), p.exact ? 15.5 : 14), offset: offset(), duration: 900 });
    // Only when another restaurant is chosen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, mapState]);

  useEffect(() => {
    const m = map.current;
    if (!m || !lib.current || mapState !== "ready") return;
    youMarker.current?.remove();
    youMarker.current = null;
    if (!origin) return;
    const el = document.createElement("div");
    el.className = `map-you${origin.kind === "picked" ? " is-picked" : ""}`;
    el.setAttribute("role", "img");
    el.setAttribute("aria-label", origin.kind === "gps" ? "Your location" : "Your starting point");
    youMarker.current = new lib.current.Marker({ element: el }).setLngLat([origin.lng, origin.lat]).addTo(m);
  }, [origin, mapState]);

  useEffect(() => {
    pickingRef.current = picking;
    const canvas = map.current?.getCanvas();
    if (canvas) canvas.style.cursor = picking ? "crosshair" : "";
  }, [picking]);

  useEffect(() => {
    const m = map.current;
    if (!m || !lib.current || mapState !== "ready") return;
    const line = route.status === "ready" ? route.route.line : [];
    (m.getSource("sd-route") as GeoJSONSource | undefined)?.setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: line } });
    if (line.length < 2) return;
    const b = new lib.current.LngLatBounds();
    line.forEach((c) => b.extend(c));
    m.fitBounds(b, { padding: padding(), maxZoom: 17, duration: 900 });
  }, [route, mapState, padding]);

  // The answer can be below the fold of the panel or sheet.
  useEffect(() => {
    if (route.status !== "ready" && route.status !== "error") return;
    const card = routeCard.current;
    const scroller = card?.closest(".map-scroll");
    if (card && scroller) scroller.scrollTop += card.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8;
  }, [route.status]);

  // 2D / 3D: the camera tilts while the buildings fade, then the note checks what was actually drawn.
  useEffect(() => {
    const m = map.current;
    if (!m || mapState !== "ready") return;
    setNote3D(null);
    m.setPaintProperty(BUILDINGS, "fill-extrusion-opacity", is3D ? 0.85 : 0);
    if (m.getLayer("building")) m.setLayerZoomRange("building", 13, is3D ? 14 : 24);
    const p = selected?.point;
    if (is3D) m.easeTo({ ...(p ? { center: [p.lng, p.lat] as [number, number], offset: offset() } : {}), pitch: PITCH_3D, bearing: m.getBearing() || -18, zoom: Math.max(m.getZoom(), 15.4), duration: 1100 });
    else if (m.getPitch() > 0) m.easeTo({ pitch: 0, bearing: 0, duration: 900 });
    if (!is3D) return;
    const check = () => {
      if (m.getZoom() < 14) setNote3D("Zoom in to see buildings in 3D.");
      else setNote3D(m.queryRenderedFeatures({ layers: [BUILDINGS] }).length ? null : "There is no building data for this spot, so it stays flat.");
    };
    m.on("idle", check);
    return () => void m.off("idle", check);
    // Reacts to the switch only, not to the next restaurant chosen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [is3D, mapState]);

  // ---------- location and directions ----------

  /** Asks for the position once. Nothing is watched or polled. */
  const locate = useCallback(
    () =>
      new Promise<Origin | null>((resolve) => {
        setLocationError(null);
        const failWith = (text: string) => {
          if (alive.current) {
            setLocating(false);
            setLocationError(text);
          }
          resolve(null);
        };
        if (!window.isSecureContext || !navigator.geolocation) return failWith("Location needs a secure (https) connection. Set a starting point on the map instead.");
        setLocating(true);
        navigator.geolocation.getCurrentPosition(
          (p) => {
            if (!alive.current) return resolve(null);
            const o: Origin = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, kind: "gps" };
            setLocating(false);
            setPicking(false);
            setOrigin(o);
            resolve(o);
          },
          (e) => failWith(LOCATION_ERRORS[e.code] ?? LOCATION_ERRORS[2]),
          { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 },
        );
      }),
    [],
  );

  const fetchRoute = useCallback(async (r: MapRestaurant, from: LatLng, by: Mode) => {
    request.current?.abort();
    const ctl = new AbortController();
    request.current = ctl;
    setRoute({ status: "loading" });
    try {
      const res = await fetch("/api/directions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ restaurantId: r.id, mode: by, from: { lat: Number(from.lat.toFixed(5)), lng: Number(from.lng.toFixed(5)) } }),
        signal: ctl.signal,
      });
      const body = await res.json();
      if (ctl.signal.aborted) return;
      if (!res.ok) setRoute({ status: "error", text: body.error ?? "No route could be calculated." });
      else setRoute({ status: "ready", route: { ...body, id: r.id, mode: by } });
    } catch {
      if (!ctl.signal.aborted) setRoute({ status: "error", text: "The route could not be loaded. Check your connection, or open Google Maps." });
    }
  }, []);

  async function directions(r: MapRestaurant, by: Mode = mode) {
    setMode(by);
    pickedFor.current = r.id;
    setSheet("half");
    const from = origin ?? (await locate());
    if (from) await fetchRoute(r, from, by);
  }

  function pickStart() {
    if (selected) pickedFor.current = selected.id;
    setLocationError(null);
    setPicking(true);
    setSheet("peek");
  }

  // A starting point tapped on the map continues the directions that asked for it.
  useEffect(() => {
    if (origin?.kind !== "picked" || !selected || pickedFor.current !== selected.id) return;
    setSheet("half");
    void fetchRoute(selected, origin, mode);
    // Runs for a new starting point only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origin]);

  async function goToMe() {
    const o = await locate();
    if (o) map.current?.easeTo({ center: [o.lng, o.lat], zoom: Math.max(map.current.getZoom(), 14), offset: offset(), duration: 900 });
  }

  async function toggleNearby() {
    if (filters.nearby) return setFilters((f) => ({ ...f, nearby: false }));
    if (origin || (await locate())) setFilters((f) => ({ ...f, nearby: true }));
  }

  function refresh(change: { date?: string; party?: string }) {
    const p = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(change)) p.set(k, v);
    startRefresh(() => router.replace(`/map?${p}`, { scroll: false }));
  }

  // ---------- phone sheet ----------

  const drag = useRef<{ y: number; moved: boolean } | null>(null);
  const step = (dir: 1 | -1) => setSheet((s) => (["peek", "half", "full"] as const)[Math.max(0, Math.min(2, ["peek", "half", "full"].indexOf(s) + dir))]);

  const away = (r: MapRestaurant) => (origin && r.point ? `${r.point.exact ? "" : "about "}${fmtDistance(distanceM(origin, r.point))} away` : null);
  const bookHref = (r: MapRestaurant, time?: string) => `/restaurants/${r.id}?party=${party}${date !== today ? `&date=${date}` : ""}${time ? `&time=${time}` : ""}#book`;
  const dayLabel = date === today ? "today" : new Date(`${date}T12:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });

  const locationHelp = locationError ? (
    <div className="map-note is-warn" role="alert">
      <p>{locationError}</p>
      {mapState === "ready" ? (
        <button type="button" className="btn btn-ghost btn-sm" onClick={pickStart}>
          Set starting point on map
        </button>
      ) : null}
    </div>
  ) : null;

  return (
    <div ref={root} className={`map-page sheet-${sheet}`}>
      <h1 className="sr-only">Explore restaurants on the map</h1>
      <div className="map-canvas" ref={box} role="region" aria-label="Map of restaurants. The same restaurants are in the list." />

      {mapState === "loading" ? (
        <div className="map-cover skeleton" role="status">
          <span>Loading the map…</span>
        </div>
      ) : mapState !== "ready" ? (
        <div className="map-cover" role="alert">
          <div>
            <strong>{mapState === "unsupported" ? "This browser cannot draw the map" : "The map did not load"}</strong>
            <p>{mapState === "unsupported" ? "It needs WebGL 2. Try an up-to-date browser." : "The map service may be unreachable."} The restaurant list still works.</p>
            {mapState === "failed" ? (
              <button type="button" className="btn btn-sm" onClick={() => setAttempt((n) => n + 1)}>
                Try again
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="map-side">
        <div className="map-search" role="search" aria-label="Find a restaurant on the map">
          <div className="input-icon">
            <Icon name="search" />
            <input type="search" value={filters.q} maxLength={80} placeholder="Restaurant, cuisine or area" aria-label="Restaurant, cuisine or area" autoComplete="off" onChange={(e) => { setFilters((f) => ({ ...f, q: e.target.value })); if (selectedId) select(null); }} />
          </div>
          <div className="map-filters" role="group" aria-label="Filters">
            <button type="button" className="map-chip" aria-pressed={filters.nearby} aria-busy={locating} disabled={locating} onClick={() => void toggleNearby()}>
              Within {NEARBY_KM} km
            </button>
            <button type="button" className="map-chip" aria-pressed={filters.available} onClick={() => setFilters((f) => ({ ...f, available: !f.available }))}>
              Free table
            </button>
            <select className="map-chip" aria-label="Cuisine" data-on={Boolean(filters.cuisine)} value={filters.cuisine} onChange={(e) => setFilters((f) => ({ ...f, cuisine: e.target.value }))}>
              <option value="">Cuisine</option>
              {cuisines.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <select className="map-chip" aria-label="Rating" data-on={Boolean(filters.minRating)} value={filters.minRating} onChange={(e) => setFilters((f) => ({ ...f, minRating: Number(e.target.value) }))}>
              <option value={0}>Rating</option>
              <option value={4.5}>4.5 and up</option>
              <option value={4}>4.0 and up</option>
              <option value={3.5}>3.5 and up</option>
            </select>
            <select className="map-chip" aria-label="Price" data-on={Boolean(filters.maxPrice)} value={filters.maxPrice} onChange={(e) => setFilters((f) => ({ ...f, maxPrice: Number(e.target.value) }))}>
              <option value={0}>Price</option>
              <option value={1}>₹</option>
              <option value={2}>Up to ₹₹</option>
              <option value={3}>Up to ₹₹₹</option>
            </select>
          </div>
        </div>

        <section className="map-panel" aria-label="Restaurants" aria-busy={refreshing}>
          <button
            type="button"
            className="map-handle"
            aria-expanded={sheet !== "peek"}
            aria-label={sheet === "peek" ? "Show more" : "Show less"}
            onPointerDown={(e) => {
              drag.current = { y: e.clientY, moved: false };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerUp={(e) => {
              const dy = e.clientY - (drag.current?.y ?? e.clientY);
              if (Math.abs(dy) < 12) return;
              if (drag.current) drag.current.moved = true;
              step(dy < 0 ? 1 : -1);
            }}
            onClick={() => {
              if (!drag.current?.moved) setSheet((s) => (s === "peek" ? "half" : "peek"));
              drag.current = null;
            }}
          />
          <div className="map-scroll">
            {selected ? (
              <article className="map-card">
                <button type="button" className="map-back" onClick={() => select(null)}>
                  <Icon name="chevronLeft" width={16} height={16} /> All restaurants
                </button>
                <div className="map-card-head">
                  <div className="map-card-media">
                    <Cover src={selected.imageUrl} alt="" name={selected.name} eager />
                  </div>
                  <div className="map-card-title">
                    <h2 ref={heading} tabIndex={-1}>
                      {selected.name}
                    </h2>
                    <p>{selected.cuisines}</p>
                    <p className="row-tight">
                      <RatingPill rating={selected.rating} count={selected.ratingCount} />
                      <span>{selected.price}</span>
                      {selected.verified ? <VerifiedBadge compact /> : null}
                    </p>
                  </div>
                </div>
                <div className="map-actions">
                  {selected.accepting ? (
                    <ButtonLink className="btn map-book" href={bookHref(selected)}>
                      Book table
                    </ButtonLink>
                  ) : null}
                  <ButtonLink className="btn btn-ghost" href={`/restaurants/${selected.id}?party=${party}`}>
                    View restaurant
                  </ButtonLink>
                  {inAppRoutes ? (
                    <button type="button" className="btn btn-ghost" disabled={locating || route.status === "loading"} aria-busy={locating || route.status === "loading"} onClick={() => void directions(selected)}>
                      {locating ? "Finding you…" : "Get directions"}
                    </button>
                  ) : (
                    <a className="btn btn-ghost" href={externalDirectionsUrl(selected, origin)} target="_blank" rel="noreferrer">
                      Get directions<span className="sr-only"> in Google Maps (opens a new tab)</span>
                    </a>
                  )}
                </div>

                {locationHelp}
                {route.status !== "idle" ? (
                  <div ref={routeCard} className="map-route" aria-live="polite">
                    <div className="map-modes" role="group" aria-label="Travel by">
                      {(["drive", "walk"] as const).map((k) => (
                        <button key={k} type="button" aria-pressed={mode === k} disabled={route.status === "loading"} onClick={() => void directions(selected, k)}>
                          {k === "drive" ? "Drive" : "Walk"}
                        </button>
                      ))}
                    </div>
                    {route.status === "loading" ? <p>Working out the route…</p> : null}
                    {route.status === "error" ? <p className="map-route-error">{route.text}</p> : null}
                    {route.status === "ready" ? (
                      <>
                        <p className="map-route-sum">
                          <strong>{fmtDuration(route.route.durationS)}</strong> {fmtDistance(route.route.distanceM)}
                        </p>
                        {route.route.exact ? null : <p>This restaurant has no exact pin yet. The route ends at the centre of {selected.area}.</p>}
                        <p className="hint">
                          Calculated route, not turn-by-turn navigation. The time does not include live traffic. Route ©{" "}
                          <a href="https://openrouteservice.org/" target="_blank" rel="noreferrer">
                            openrouteservice.org by HeiGIT
                          </a>
                          , map data © OpenStreetMap contributors.
                        </p>
                      </>
                    ) : null}
                    <div className="map-actions">
                      {mapState === "ready" ? (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={pickStart}>
                          Change start
                        </button>
                      ) : null}
                      <button type="button" className="btn btn-ghost btn-sm" onClick={clearRoute}>
                        Clear route
                      </button>
                    </div>
                  </div>
                ) : null}
                {inAppRoutes ? (
                  <p className="map-external">
                    <a href={externalDirectionsUrl(selected, origin)} target="_blank" rel="noreferrer">
                      Open in Google Maps <Icon name="external" width={14} height={14} />
                    </a>
                  </p>
                ) : (
                  <p className="hint">Directions open in Google Maps.</p>
                )}

                <h3>Free tables {dayLabel}</h3>
                {!selected.accepting ? (
                  <p>Online bookings are paused.</p>
                ) : selected.slots.length ? (
                  <div className="map-slots">
                    {selected.slots.map((s, i) => (
                      <ButtonLink key={i} className="btn btn-ghost btn-sm" href={bookHref(selected, s.time)} aria-label={`Book ${s.label} at ${selected.name}`}>
                        {s.label}
                      </ButtonLink>
                    ))}
                    {selected.freeSlots > selected.slots.length ? <span>and {selected.freeSlots - selected.slots.length} later</span> : null}
                  </div>
                ) : (
                  <p>No free table for {party} {dayLabel}. Try another day or party size.</p>
                )}
                <dl className="map-facts">
                  <div>
                    <dt>Hours</dt>
                    <dd>
                      {selected.hours}, {selected.openNow ? <span className="is-open">open now</span> : "closed now"}
                    </dd>
                  </div>
                  <div>
                    <dt>Address</dt>
                    <dd>{selected.fullAddress}</dd>
                  </div>
                  <div>
                    <dt>Distance</dt>
                    <dd>
                      {away(selected) ? `${away(selected)} in a straight line` : selected.point ? (
                        <button type="button" className="map-link" disabled={locating} onClick={() => void locate()}>
                          Use my location
                        </button>
                      ) : "Not on the map yet"}
                    </dd>
                  </div>
                </dl>
                {selected.point && !selected.point.exact ? <p className="hint">The pin shows the area only. The restaurant has not set its exact location.</p> : null}
              </article>
            ) : (
              <>
                <div className="map-list-head">
                  <h2 ref={heading} tabIndex={-1} aria-live="polite">
                    {shown.length} {shown.length === 1 ? "restaurant" : "restaurants"}
                  </h2>
                  {activeFilters || filters.q ? (
                    <button type="button" className="map-link" onClick={() => setFilters(NO_FILTERS)}>
                      Clear filters
                    </button>
                  ) : null}
                </div>
                {locationHelp}
                <div className="map-when">
                  <label>
                    <span>Day</span>
                    <input type="date" value={date} min={today} onChange={(e) => e.target.value && refresh({ date: e.target.value })} />
                  </label>
                  <label>
                    <span>Guests</span>
                    <select value={party} onChange={(e) => refresh({ party: e.target.value })}>
                      {Array.from({ length: 20 }, (_, i) => (
                        <option key={i} value={i + 1}>
                          {i + 1}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {shown.length === 0 ? (
                  <p className="map-empty">{restaurants.length ? "Nothing matches. Clear a filter, or search another area." : "No restaurants are listed yet."}</p>
                ) : (
                  <ul className="map-list">
                    {shown.map((r) => (
                      <li key={r.id}>
                        <button type="button" onClick={() => select(r.id)}>
                          <span className="map-thumb">
                            <Cover src={r.imageUrl} alt="" name={r.name} />
                          </span>
                          <span className="map-row">
                            <strong>{r.name}</strong>
                            <span>{r.cuisines}</span>
                            <span>
                              {r.ratingCount ? `${r.rating.toFixed(1)} ★ · ` : ""}
                              {r.price} · {r.area}
                              {away(r) ? ` · ${away(r)}` : ""}
                            </span>
                            <span className={r.freeSlots ? "is-open" : "is-full"}>
                              {!r.accepting ? "Bookings paused" : r.freeSlots ? `Next table ${r.slots[0].label}` : `No free table ${dayLabel}`}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {shown.some((r) => r.point && !r.point.exact) ? <p className="hint">Dashed pins mark the area only. Those restaurants have not set an exact location.</p> : null}
              </>
            )}
          </div>
        </section>
      </div>

      {picking ? (
        <div className="map-banner" role="status">
          Tap the map to set your starting point
          <button type="button" className="map-link" onClick={() => { setPicking(false); setSheet(selected ? "half" : "peek"); }}>
            Cancel
          </button>
        </div>
      ) : note3D && is3D ? (
        <div className="map-banner" role="status">{note3D}</div>
      ) : origin?.accuracy && origin.accuracy > 500 ? (
        <div className="map-banner" role="status">Your location is only accurate to about {fmtDistance(origin.accuracy)}.</div>
      ) : null}

      {mapState === "ready" ? (
        <div className="map-controls" role="group" aria-label="Map controls">
          <button type="button" className="map-3d" aria-pressed={is3D} aria-label="3D buildings" onClick={() => setIs3D((v) => !v)}>
            {is3D ? "2D" : "3D"}
          </button>
          <button type="button" aria-label="Show my location" aria-busy={locating} disabled={locating} onClick={() => void goToMe()}>
            <Icon name="locate" />
          </button>
          <button type="button" aria-label="Face north" onClick={() => map.current?.easeTo({ bearing: 0, duration: 500 })}>
            <svg viewBox="0 0 24 24" aria-hidden style={{ transform: `rotate(${-bearing}deg)` }}>
              <path d="M12 3 16 12H8Z" fill="var(--ember)" />
              <path d="M12 21 8 12h8Z" fill="var(--faint)" />
            </svg>
          </button>
          <span className="map-zoom">
            <button type="button" aria-label="Zoom in" onClick={() => map.current?.zoomIn()}>
              <Icon name="plus" />
            </button>
            <button type="button" aria-label="Zoom out" onClick={() => map.current?.zoomOut()}>
              <Icon name="minus" />
            </button>
          </span>
        </div>
      ) : null}
    </div>
  );
}

/** Our own building and route layers, placed under the map's text so street names stay readable. */
function prepareStyle(m: MapLibreMap) {
  const layers = m.getStyle().layers;
  const firstLabel = layers.find((l) => l.type === "symbol" && l.id.includes("name"))?.id ?? layers.find((l) => l.type === "symbol")?.id;
  if (m.getLayer("building-3d")) m.setLayoutProperty("building-3d", "visibility", "none");
  // Other places' names compete with the restaurant pins.
  for (const id of ["poi_r20", "poi_r7"]) if (m.getLayer(id)) m.setLayoutProperty(id, "visibility", "none");
  const height: ExpressionSpecification = ["coalesce", ["get", "render_height"], 5];
  m.addLayer(
    {
      id: BUILDINGS,
      type: "fill-extrusion",
      source: "openmaptiles",
      "source-layer": "building",
      minzoom: 14,
      filter: ["!", ["has", "hide_3d"]],
      paint: {
        "fill-extrusion-color": ["interpolate", ["linear"], height, 0, "#efe4d8", 20, "#e3cdb9", 80, "#cfa98d"],
        "fill-extrusion-height": height,
        "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
        "fill-extrusion-opacity": 0,
        "fill-extrusion-opacity-transition": { duration: 700, delay: 0 },
      },
    },
    firstLabel,
  );
  m.addSource("sd-route", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [] } } });
  const layout = { "line-cap": "round", "line-join": "round" } as const;
  const width = (a: number, b: number): ExpressionSpecification => ["interpolate", ["linear"], ["zoom"], 10, a, 17, b];
  m.addLayer({ id: "sd-route-edge", type: "line", source: "sd-route", layout, paint: { "line-color": "#ffffff", "line-width": width(7, 13) } }, firstLabel);
  m.addLayer({ id: "sd-route-line", type: "line", source: "sd-route", layout, paint: { "line-color": "#2467d6", "line-width": width(4, 8) } }, firstLabel);
}
