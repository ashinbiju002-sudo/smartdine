import { validPin, type LatLng } from "../logic/geo";
import { recordAttempt } from "../rateLimit";

// Routes from openrouteservice (HeiGIT), a keyed service with a published quota. Server only: the key
// never reaches the browser. Starting points are never stored or logged.

export const TRAVEL_MODES = { drive: "driving-car", walk: "foot-walking" } as const;
export type TravelMode = keyof typeof TRAVEL_MODES;

export interface Route {
  distanceM: number;
  durationS: number;
  line: [number, number][]; // [lng, lat]
}
export type RouteError = "not_configured" | "busy" | "no_route" | "unavailable";
export type RouteResult = { ok: true; route: Route } | { ok: false; error: RouteError };

const limit = (name: string, fallback: number) => {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

export const directionsConfigured = () => Boolean(process.env.ORS_API_KEY?.trim());

/** Reads the provider's GeoJSON, or null when it is not a usable route. */
export function parseRoute(body: unknown): Route | null {
  const f = (body as { features?: { geometry?: { coordinates?: unknown }; properties?: { summary?: { distance?: unknown; duration?: unknown } } }[] } | null)?.features?.[0];
  const line = f?.geometry?.coordinates;
  // The provider leaves distance and duration out when they are zero.
  const { distance = 0, duration = 0 } = f?.properties?.summary ?? {};
  if (!Array.isArray(line) || line.length < 2 || typeof distance !== "number" || typeof duration !== "number") return null;
  if (!line.every((c) => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]))) return null;
  return { distanceM: distance, durationS: duration, line: line.map((c: number[]) => [c[0], c[1]]) };
}

export async function findRoute(from: LatLng, to: LatLng, mode: TravelMode): Promise<RouteResult> {
  const key = process.env.ORS_API_KEY?.trim();
  if (!key) return { ok: false, error: "not_configured" };
  if (!validPin(from.lat, from.lng) || !validPin(to.lat, to.lng)) return { ok: false, error: "no_route" };
  // Counted for the whole app, so all visitors together stay inside the provider's quota.
  if ((await recordAttempt("ors:minute", limit("ORS_MINUTE_LIMIT", 35), 60_000)).limited) return { ok: false, error: "busy" };
  if ((await recordAttempt("ors:day", limit("ORS_DAILY_LIMIT", 1900), 86_400_000)).limited) return { ok: false, error: "busy" };
  const base = (process.env.ORS_BASE_URL?.trim() || "https://api.heigit.org/openrouteservice").replace(/\/+$/, "");
  try {
    const res = await fetch(`${base}/v2/directions/${TRAVEL_MODES[mode]}/geojson`, {
      method: "POST",
      headers: { Authorization: key, "Content-Type": "application/json", Accept: "application/geo+json" },
      body: JSON.stringify({ coordinates: [[from.lng, from.lat], [to.lng, to.lat]], instructions: false }),
      signal: AbortSignal.timeout(9_000),
      cache: "no-store",
    });
    if (res.status === 429) return { ok: false, error: "busy" };
    // 404: no road near a point, or no connection between them.
    if (res.status === 404) return { ok: false, error: "no_route" };
    if (!res.ok) {
      console.error("directions: provider answered", res.status);
      return { ok: false, error: "unavailable" };
    }
    const route = parseRoute(await res.json());
    return route ? { ok: true, route } : { ok: false, error: "no_route" };
  } catch (err) {
    console.error("directions:", err instanceof Error ? err.name : "failed");
    return { ok: false, error: "unavailable" };
  }
}
