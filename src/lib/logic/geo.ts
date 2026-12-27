import { parseHM } from "./time";

export interface LatLng {
  lat: number;
  lng: number;
}

export const KOCHI: LatLng = { lat: 9.9816, lng: 76.2999 };

/** Same range as the partner form and the database check: India. */
export function validPin(lat: unknown, lng: unknown): boolean {
  return typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng) && lat >= 6 && lat <= 38 && lng >= 68 && lng <= 98;
}

/**
 * Centres of Kochi localities, from OpenStreetMap (Nominatim, looked up 27 December 2026).
 * Used only for a restaurant without a pin of its own, and always shown as approximate.
 */
const AREA_CENTRES: Record<string, LatLng> = {
  kakkanad: { lat: 10.01657, lng: 76.34275 },
  "fort kochi": { lat: 9.96757, lng: 76.24219 },
  edappally: { lat: 10.02516, lng: 76.31136 },
  "mg road": { lat: 9.95439, lng: 76.29268 },
  "panampilly nagar": { lat: 9.95556, lng: 76.29651 },
  mattancherry: { lat: 9.95891, lng: 76.25883 },
  palarivattom: { lat: 10.00253, lng: 76.30621 },
  vyttila: { lat: 9.96734, lng: 76.31753 },
  kaloor: { lat: 9.99512, lng: 76.29204 },
  kadavanthra: { lat: 9.95568, lng: 76.30783 },
  "marine drive": { lat: 9.97848, lng: 76.27577 },
  aluva: { lat: 10.10777, lng: 76.35685 },
  thrippunithura: { lat: 9.94403, lng: 76.34899 },
};

export interface MapPoint extends LatLng {
  /** false: only the centre of the restaurant's area is known. */
  exact: boolean;
}

export function mapPoint(r: { latitude: number | null; longitude: number | null; area: string }): MapPoint | null {
  if (validPin(r.latitude, r.longitude)) return { lat: r.latitude!, lng: r.longitude!, exact: true };
  const centre = AREA_CENTRES[r.area.trim().toLowerCase().replace(/\s+/g, " ")];
  return centre ? { ...centre, exact: false } : null;
}

/** Straight-line distance in metres. */
export function distanceM(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function fmtDistance(m: number): string {
  if (m < 950) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  const km = m / 1000;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}

export function fmtDuration(seconds: number): string {
  const min = Math.max(1, Math.round(seconds / 60));
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} hr${min % 60 ? ` ${min % 60} min` : ""}`;
}

/** Whether `now` (server timezone, like all opening hours) is inside the hours, including past midnight. */
export function isOpenAt(openTime: string, closeTime: string, now: Date): boolean {
  const open = parseHM(openTime);
  const close = parseHM(closeTime);
  const t = now.getHours() * 60 + now.getMinutes();
  return close > open ? t >= open && t < close : t >= open || t < close;
}

export const NEARBY_KM = 5;

export interface MapFilters {
  q: string;
  cuisine: string;
  minRating: number;
  maxPrice: number; // 0 = any, otherwise priceLevel 1..4
  available: boolean;
  nearby: boolean;
}
export const NO_FILTERS: MapFilters = { q: "", cuisine: "", minRating: 0, maxPrice: 0, available: false, nearby: false };

export interface Filterable {
  name: string;
  cuisines: string;
  area: string;
  address: string;
  rating: number;
  ratingCount: number;
  priceLevel: number;
  freeSlots: number;
  point: MapPoint | null;
}

/** Every word must match the name, cuisine, area or address. "Nearby" needs an origin and sorts by distance. */
export function filterForMap<T extends Filterable>(list: T[], f: MapFilters, origin: LatLng | null): T[] {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  const out = list.filter((r) => {
    const text = `${r.name} ${r.cuisines} ${r.area} ${r.address}`.toLowerCase();
    if (!words.every((w) => text.includes(w))) return false;
    if (f.cuisine && !r.cuisines.toLowerCase().split(",").some((c) => c.trim() === f.cuisine.toLowerCase())) return false;
    if (f.minRating && !(r.ratingCount > 0 && r.rating >= f.minRating)) return false;
    if (f.maxPrice && r.priceLevel > f.maxPrice) return false;
    if (f.available && r.freeSlots === 0) return false;
    if (f.nearby && origin && !(r.point && distanceM(origin, r.point) <= NEARBY_KM * 1000)) return false;
    return true;
  });
  if (!origin) return out;
  const d = (r: T) => (r.point ? distanceM(origin, r.point) : Infinity);
  return out.sort((a, b) => d(a) - d(b) || 0);
}

/** Opens directions in Google Maps. Without an exact pin the written address is used, not the area centre. */
export function externalDirectionsUrl(r: { name: string; fullAddress: string; point: MapPoint | null }, origin: LatLng | null, mode?: "drive" | "walk"): string {
  const p = new URLSearchParams({ api: "1", destination: r.point?.exact ? `${r.point.lat},${r.point.lng}` : r.fullAddress });
  if (origin) p.set("origin", `${origin.lat.toFixed(5)},${origin.lng.toFixed(5)}`);
  if (mode) p.set("travelmode", mode === "walk" ? "walking" : "driving");
  return `https://www.google.com/maps/dir/?${p}`;
}

export interface RouteProgress {
  /** Metres from the position to the nearest point of the route. */
  offM: number;
  /** Metres of the line already behind, and still ahead. */
  alongM: number;
  leftM: number;
  /** The nearest point on the route, and the direction the route runs there (0 = north). */
  at: [number, number];
  bearing: number;
  /** The line from that point to the end. */
  rest: [number, number][];
}

/**
 * Where a position is on a route ([lng, lat] points). Where a route passes the same place twice, the part just
 * ahead of the last known progress wins, so the distance left does not jump.
 */
export function routeProgress(line: [number, number][], pos: LatLng, lastAlongM = 0): RouteProgress | null {
  if (line.length < 2) return null;
  // Flat metres around the position: exact enough at the distances that matter here.
  const ky = 111_195;
  const kx = ky * Math.cos((pos.lat * Math.PI) / 180);
  type Hit = { offM: number; alongM: number; i: number; at: [number, number]; bearing: number };
  let best: Hit | null = null;
  let near: Hit | null = null;
  let total = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, ay] = [(line[i][0] - pos.lng) * kx, (line[i][1] - pos.lat) * ky];
    const [dx, dy] = [(line[i + 1][0] - line[i][0]) * kx, (line[i + 1][1] - line[i][1]) * ky];
    const len = Math.hypot(dx, dy);
    if (len === 0) continue;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (len * len)));
    const hit: Hit = {
      offM: Math.hypot(ax + t * dx, ay + t * dy),
      alongM: total + t * len,
      i,
      at: [line[i][0] + (line[i + 1][0] - line[i][0]) * t, line[i][1] + (line[i + 1][1] - line[i][1]) * t],
      bearing: ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360,
    };
    if (!best || hit.offM < best.offM) best = hit;
    if (hit.alongM >= lastAlongM - 100 && hit.alongM <= lastAlongM + 1000 && (!near || hit.offM < near.offM)) near = hit;
    total += len;
  }
  if (!best) return null;
  const { i, ...hit } = near && near.offM <= best.offM + 25 ? near : best;
  return { ...hit, leftM: Math.max(0, total - hit.alongM), rest: [hit.at, ...line.slice(i + 1)] };
}

/** How far from the line still counts as on the route. A poor GPS fix gets more room. */
export const offRouteLimitM = (accuracyM: number) => Math.max(50, accuracyM * 1.5);
