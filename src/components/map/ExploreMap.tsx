"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import "./map.css";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import type { GeoJSONSource, Map as MapLibreMap, Marker, PaddingOptions } from "maplibre-gl";
import { ButtonLink } from "@/components/ButtonLink";
import { Icon } from "@/components/Icon";
import { Cover, RatingPill, VerifiedBadge } from "@/components/ui";
import { BUILDINGS, STYLE_URL, prepareStyle } from "./mapStyle";
import { KOCHI, NEARBY_KM, NO_FILTERS, distanceM, externalDirectionsUrl, filterForMap, fmtDistance, fmtDuration, offRouteLimitM, routeProgress, type LatLng, type MapFilters, type MapPoint } from "@/lib/logic/geo";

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
/** A started trip. "lost": no position right now. "off": away from the route, a new one is being found. */
type Trip = { status: "waiting" | "moving" | "off" | "stuck" | "lost" | "arrived"; leftM: number; leftS: number };

const TRIP_TEXT: Record<Trip["status"], string> = {
  waiting: "Finding your position…",
  moving: "Following your position. Keep this page open.",
  off: "You left the route. Finding a new one…",
  stuck: "You are off the route and no new one is available yet. Trying again shortly.",
  lost: "No position right now. Waiting for your device…",
  arrived: "",
};
const REROUTE_MS = 30_000;

const PITCH_3D = 58;
// The "utensils" icon from Icon.tsx on a map pin. The logo has too much detail to read at this size.
const PIN = `<svg viewBox="0 0 36 44" aria-hidden="true"><path class="map-pin-body" d="M18 42.5C13 37.5 3 28.5 3 17a15 15 0 0 1 30 0C33 28.5 23 37.5 18 42.5Z"/><path class="map-pin-icon" transform="translate(9 8) scale(.75)" d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>`;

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
  const [trip, setTrip] = useState<Trip | null>(null);
  const [following, setFollowing] = useState(true);
  const onTrip = trip !== null;
  const tracking = onTrip && trip.status !== "arrived";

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
  const onTripRef = useRef(false);
  const followRef = useRef(true);
  const routeRef = useRef<RouteInfo | null>(null);

  const cuisines = useMemo(() => [...new Set(restaurants.flatMap((r) => r.cuisines.split(",").map((c) => c.trim())).filter(Boolean))].sort(), [restaurants]);
  const shown = useMemo(() => filterForMap(restaurants, filters, origin), [restaurants, filters, origin]);
  const selected = restaurants.find((r) => r.id === selectedId) ?? null;
  const activeFilters = [filters.cuisine, filters.minRating, filters.maxPrice, filters.available, filters.nearby].filter(Boolean).length;

  /** Room taken by the panel (desktop) or the sheet (phones), so the map centres on what is visible. */
  const padding = useCallback((): PaddingOptions => {
    const h = root.current?.clientHeight ?? 600;
    if (window.matchMedia("(min-width: 900px)").matches) return { top: 72, right: 88, bottom: 56, left: 460 };
    // The trip panel has a fixed height on phones (--trip in map.css), and the search box is gone.
    if (onTripRef.current) return { top: 40, right: 64, bottom: 220 + (document.querySelector<HTMLElement>(".bottom-nav")?.offsetHeight ?? 0) + 32, left: 32 };
    // The half-open sheet is 50% plus half the bottom navigation (map.css); the rest clears the attribution line.
    const nav = document.querySelector<HTMLElement>(".bottom-nav")?.offsetHeight ?? 0;
    return { top: 136, right: 64, bottom: Math.round((h + nav) / 2) + 32, left: 32 };
  }, []);

  /** Room for the first view of all pins. On phones the sheet is still low (112px in map.css), and whole pins, 36 by 44px, must clear the filters, the map buttons and a two-line attribution. */
  const startPadding = useCallback((): PaddingOptions => {
    if (window.matchMedia("(min-width: 900px)").matches) return padding();
    const nav = document.querySelector<HTMLElement>(".bottom-nav")?.offsetHeight ?? 0;
    return { top: 168, right: 76, bottom: 112 + nav + 52, left: 44 };
  }, [padding]);

  /** The same room as a camera offset. (Padding given to easeTo stays on the map and would be added again by fitBounds.) */
  const offset = useCallback((): [number, number] => {
    const p = padding();
    return [((p.left ?? 0) - (p.right ?? 0)) / 2, ((p.top ?? 0) - (p.bottom ?? 0)) / 2];
  }, [padding]);

  const clearRoute = useCallback(() => {
    request.current?.abort();
    routeRef.current = null;
    setRoute({ status: "idle" });
  }, []);

  const follow = useCallback((on: boolean) => {
    followRef.current = on;
    setFollowing(on);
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
      requestAnimationFrame(() => {
        // The list and the card share one scroller, so each starts at its top.
        root.current?.querySelector(".map-scroll")?.scrollTo({ top: 0, behavior: "instant" });
        heading.current?.focus({ preventScroll: true });
      });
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
          m.fitBounds(b, { padding: startPadding(), maxZoom: 14, animate: false });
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
        // Moving the map by hand stops it from following the trip, until "Follow me".
        const letGo = (e: { originalEvent?: unknown }) => {
          if (e.originalEvent && onTripRef.current && followRef.current) follow(false);
        };
        m.on("dragstart", letGo);
        m.on("rotatestart", letGo);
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
          if (!onTripRef.current) select(r.id);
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
      pin.el.hidden = !on && (onTrip || !visible.has(r.id));
      pin.el.setAttribute("aria-label", `${r.name}, ${r.cuisines}${r.point.exact ? "" : `. Approximate: ${r.area}`}`);
      pin.el.setAttribute("aria-pressed", String(on));
    }
  }, [restaurants, shown, selectedId, mapState, select, onTrip]);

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
    // During a trip the same marker moves along.
    if (origin?.kind === "gps" && youMarker.current && !youMarker.current.getElement().classList.contains("is-picked")) {
      youMarker.current.setLngLat([origin.lng, origin.lat]);
      return;
    }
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

  const drawRoute = useCallback((line: [number, number][]) => {
    (map.current?.getSource("sd-route") as GeoJSONSource | undefined)?.setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: line } });
  }, []);

  const fitRoute = useCallback(
    (line: [number, number][], camera: { pitch?: number; bearing?: number } = {}) => {
      if (!map.current || !lib.current || line.length < 2) return;
      const b = new lib.current.LngLatBounds();
      line.forEach((c) => b.extend(c));
      map.current.fitBounds(b, { padding: padding(), maxZoom: 17, duration: 900, ...camera });
    },
    [padding],
  );

  // The whole route, before a trip and again after it. During a trip the camera follows the position instead.
  const wasOnTrip = useRef(false);
  useEffect(() => {
    if (mapState !== "ready") return;
    const line = route.status === "ready" ? route.route.line : [];
    drawRoute(line);
    if (!onTrip) fitRoute(line, wasOnTrip.current ? { pitch: is3D ? PITCH_3D : 0, bearing: 0 } : {});
    wasOnTrip.current = onTrip;
    // is3D has its own effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, mapState, onTrip, drawRoute, fitRoute]);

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
    const p = onTripRef.current ? null : selected?.point;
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

  /** Asks for the position once. It is only watched during a trip that was started (below). */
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

  /** quiet: during a trip the old route stays until the new one is there. Answers whether there is a new route. */
  const fetchRoute = useCallback(async (r: MapRestaurant, from: LatLng, by: Mode, quiet = false): Promise<boolean> => {
    request.current?.abort();
    const ctl = new AbortController();
    request.current = ctl;
    if (!quiet) setRoute({ status: "loading" });
    try {
      const res = await fetch("/api/directions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ restaurantId: r.id, mode: by, from: { lat: Number(from.lat.toFixed(5)), lng: Number(from.lng.toFixed(5)) } }),
        signal: ctl.signal,
      });
      const body = await res.json();
      if (ctl.signal.aborted) return false;
      if (!res.ok) {
        if (!quiet) setRoute({ status: "error", text: body.error ?? "No route could be calculated." });
        return false;
      }
      routeRef.current = { ...body, id: r.id, mode: by } as RouteInfo;
      setRoute({ status: "ready", route: routeRef.current });
      return true;
    } catch {
      if (!ctl.signal.aborted && !quiet) setRoute({ status: "error", text: "The route could not be loaded. Check your connection, or open Google Maps." });
      return false;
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

  // ---------- trip ----------

  function startTrip() {
    const r = routeRef.current;
    if (!r) return;
    setLocationError(null);
    if (!window.isSecureContext || !navigator.geolocation) return setLocationError("Following your position needs a secure (https) connection.");
    setPicking(false);
    onTripRef.current = true;
    follow(true);
    setTrip({ status: "waiting", leftM: r.distanceM, leftS: r.durationS });
    showTop();
  }

  const endTrip = useCallback(() => {
    onTripRef.current = false;
    setTrip(null);
    setSheet("half");
    showTop();
  }, []);

  /** The trip panel and the card share one scroller. */
  function showTop() {
    requestAnimationFrame(() => {
      root.current?.querySelector(".map-scroll")?.scrollTo({ top: 0, behavior: "instant" });
      heading.current?.focus({ preventScroll: true });
    });
  }

  // Watches the position only while a trip is running. Leaving the page or ending the trip stops it.
  useEffect(() => {
    const r = selected;
    if (!tracking || !r) return;
    let current = routeRef.current;
    let along = 0;
    let strayed = 0;
    let first = true;
    let asking = false;
    let failed = false;
    let askedAt = -Infinity;
    let zoomed = false;
    let over = false;

    const onFix = (p: GeolocationPosition) => {
      if (over || !routeRef.current) return;
      const accuracy = p.coords.accuracy;
      const here: Origin = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy, kind: "gps" };
      setOrigin(here);
      if (routeRef.current !== current) {
        current = routeRef.current;
        along = 0;
      }
      const at = routeProgress(current!.line, here, along);
      if (!at) return;
      const off = at.offM > offRouteLimitM(accuracy);
      const share = at.leftM / Math.max(1, at.leftM + at.alongM);
      const left = { leftM: current!.distanceM * share, leftS: current!.durationS * share };

      const [lng, lat] = current!.line[current!.line.length - 1];
      // Without an exact pin the route ends at the centre of an area, so close is close enough.
      const reach = current!.exact ? 40 : 150;
      if (accuracy <= 100 && (distanceM(here, { lat, lng }) <= reach || (!off && at.leftM <= reach))) {
        drawRoute([]);
        map.current?.easeTo({ center: [here.lng, here.lat], zoom: 16, offset: offset(), duration: 900 });
        setTrip({ status: "arrived", leftM: 0, leftS: 0 });
        return;
      }

      if (off) {
        // One stray fix is common. The first fix counts at once: the route may start somewhere else.
        strayed++;
        if ((first || strayed >= 3) && !asking && Date.now() - askedAt > REROUTE_MS) {
          asking = true;
          failed = false;
          askedAt = Date.now();
          void fetchRoute(r, here, current!.mode, true).then((ok) => {
            asking = false;
            failed = !ok;
            if (ok) strayed = 0;
            if (!over) setTrip((t) => (t && t.status !== "arrived" ? { ...t, status: ok ? "moving" : "stuck", ...(ok && routeRef.current ? { leftM: routeRef.current.distanceM, leftS: routeRef.current.durationS } : {}) } : t));
          });
        }
        if (asking) setTrip((t) => t && { ...t, status: "off" });
        else if (failed) setTrip((t) => t && { ...t, status: "stuck" });
        else setTrip((t) => t && { ...t, status: "moving" });
      } else {
        strayed = 0;
        failed = false;
        along = at.alongM;
        drawRoute(at.rest);
        setTrip({ status: "moving", ...left });
      }
      first = false;

      if (followRef.current) {
        // The zoom is set once, so a pinch by the person travelling is kept.
        map.current?.easeTo({ center: [here.lng, here.lat], offset: offset(), duration: 900, ...(off ? {} : { bearing: at.bearing }), ...(zoomed ? {} : { zoom: 16.5, pitch: 45 }) });
        zoomed = true;
      } else zoomed = false;
    };
    const onError = (e: GeolocationPositionError) => {
      if (over) return;
      if (e.code !== 1) return setTrip((t) => t && { ...t, status: "lost" });
      endTrip();
      setLocationError("Location is blocked for SmartDine, so the trip cannot follow you. Allow it in your browser settings and press Start again.");
      // After showTop, once the message is on the page.
      setTimeout(() => root.current?.querySelector(".map-note")?.scrollIntoView({ block: "nearest" }), 60);
    };
    const watch = navigator.geolocation.watchPosition(onFix, onError, { enableHighAccuracy: true, timeout: 30_000, maximumAge: 2_000 });

    // Browsers stop sending positions when the screen locks, so it is kept on where that is supported.
    let lock: WakeLockSentinel | null = null;
    const keepOn = () => {
      if (document.visibilityState !== "visible" || !("wakeLock" in navigator)) return;
      navigator.wakeLock.request("screen").then(
        (l) => {
          if (over) void l.release();
          else lock = l;
        },
        () => {}, // refused, for example on low battery
      );
    };
    keepOn();
    document.addEventListener("visibilitychange", keepOn);
    return () => {
      over = true;
      navigator.geolocation.clearWatch(watch);
      document.removeEventListener("visibilitychange", keepOn);
      void lock?.release();
      request.current?.abort();
    };
    // The restaurant cannot change during a trip.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracking]);

  function toggleFollow() {
    if (following) {
      follow(false);
      const left = origin && routeRef.current ? routeProgress(routeRef.current.line, origin)?.rest : null;
      fitRoute(left ?? routeRef.current?.line ?? [], { pitch: 0, bearing: 0 });
    } else recentre();
  }

  function recentre() {
    follow(true);
    if (origin) map.current?.easeTo({ center: [origin.lng, origin.lat], zoom: 16.5, pitch: 45, offset: offset(), duration: 900 });
  }

  async function goToMe() {
    if (tracking) return recentre();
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
    <div ref={root} className={`map-page sheet-${sheet}${onTrip ? " is-trip" : ""}`}>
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
            {selected && trip ? (
              <article className="map-trip">
                <h2 ref={heading} tabIndex={-1}>
                  {trip.status === "arrived" ? (route.status === "ready" && !route.route.exact ? `You have reached ${selected.area}` : "You have arrived") : `To ${selected.name}`}
                </h2>
                {trip.status === "arrived" ? (
                  <p>{route.status === "ready" && !route.route.exact ? `${selected.name} has not set its exact pin. Its address is ${selected.fullAddress}.` : `${selected.name}, ${selected.fullAddress}`}</p>
                ) : (
                  <p className="map-route-sum">
                    <strong>{fmtDuration(trip.leftS)}</strong> {fmtDistance(trip.leftM)} left
                  </p>
                )}
                <p role="status">{TRIP_TEXT[trip.status]}</p>
                <div className="map-actions">
                  {trip.status === "arrived" ? (
                    <button type="button" className="btn" onClick={() => { endTrip(); clearRoute(); }}>
                      Done
                    </button>
                  ) : (
                    <>
                      <button type="button" className="btn" onClick={endTrip}>
                        End trip
                      </button>
                      <button type="button" className="btn btn-ghost" disabled={!origin} onClick={toggleFollow}>
                        {following ? "Whole route" : "Follow me"}
                      </button>
                    </>
                  )}
                </div>
              </article>
            ) : selected ? (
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
                        <p>
                          {route.route.exact ? "" : `Ends at the centre of ${selected.area}, as the exact pin is not set. `}
                          Planned route, without live traffic.
                        </p>
                        {mapState === "ready" ? (
                          <button type="button" className="btn map-start" onClick={startTrip}>
                            Start
                          </button>
                        ) : null}
                        <p className="hint">
                          ©{" "}
                          <a href="https://openrouteservice.org/" target="_blank" rel="noreferrer">
                            openrouteservice.org by HeiGIT
                          </a>
                          , map data © OpenStreetMap contributors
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
                    <a href={externalDirectionsUrl(selected, origin, mode)} target="_blank" rel="noreferrer">
                      {route.status === "ready" ? "Spoken directions in Google Maps" : "Open in Google Maps"} <Icon name="external" width={14} height={14} />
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
                              {r.ratingCount ? (
                                <>
                                  <Icon name="star" className="map-star" /> {r.rating.toFixed(1)} ·{" "}
                                </>
                              ) : null}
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
                {shown.some((r) => r.point && !r.point.exact) ? <p className="hint">Outlined pins show the area only. Those restaurants have not set an exact location.</p> : null}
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
