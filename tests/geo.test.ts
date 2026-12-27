import { afterEach, describe, expect, it, vi } from "vitest";
import { NO_FILTERS, distanceM, externalDirectionsUrl, filterForMap, fmtDistance, fmtDuration, isOpenAt, mapPoint, validPin, type Filterable } from "@/lib/logic/geo";
import { parseRoute } from "@/lib/services/directions";

afterEach(() => vi.useRealTimers());
const at = (h: number, m = 0) => new Date(2026, 11, 27, h, m);
const place = (over: Partial<Filterable>): Filterable => ({ name: "Coastal Catch", cuisines: "Seafood, Kerala", area: "Fort Kochi", address: "Beach Road", rating: 4.4, ratingCount: 10, priceLevel: 3, freeSlots: 4, point: { lat: 9.9676, lng: 76.2422, exact: true }, ...over });

describe("map points", () => {
  it("accepts pins in India only", () => {
    expect(validPin(9.98, 76.3)).toBe(true);
    for (const [a, b] of [[76.3, 9.98], [0, 0], [NaN, 76], [9.98, Infinity], ["9.98", 76.3], [null, null]]) expect(validPin(a, b)).toBe(false);
  });
  it("uses the partner's pin, else the area marked as approximate, else nothing", () => {
    expect(mapPoint({ latitude: 9.97, longitude: 76.28, area: "Kakkanad" })).toEqual({ lat: 9.97, lng: 76.28, exact: true });
    expect(mapPoint({ latitude: null, longitude: null, area: " fort  Kochi " })).toMatchObject({ exact: false });
    expect(mapPoint({ latitude: null, longitude: null, area: "Somewhere else" })).toBeNull();
  });
  it("measures and words distances and times", () => {
    const d = distanceM({ lat: 9.96757, lng: 76.24219 }, { lat: 10.01657, lng: 76.34275 });
    expect(d).toBeGreaterThan(12_000);
    expect(d).toBeLessThan(12_600);
    expect([fmtDistance(4), fmtDistance(432), fmtDistance(960), fmtDistance(12_340)]).toEqual(["10 m", "430 m", "1.0 km", "12 km"]);
    expect([fmtDuration(20), fmtDuration(1500), fmtDuration(3600), fmtDuration(5400)]).toEqual(["1 min", "25 min", "1 hr", "1 hr 30 min"]);
  });
  it("knows opening hours past midnight", () => {
    expect([isOpenAt("11:30", "23:00", at(11, 29)), isOpenAt("11:30", "23:00", at(11, 30)), isOpenAt("11:30", "23:00", at(23))]).toEqual([false, true, false]);
    expect([isOpenAt("18:00", "02:00", at(1)), isOpenAt("18:00", "02:00", at(2)), isOpenAt("18:00", "02:00", at(19))]).toEqual([true, false, true]);
  });
});

describe("map filters", () => {
  const near = place({ name: "Dragon Wok", cuisines: "Chinese", area: "MG Road", priceLevel: 2, rating: 4.6, freeSlots: 0, point: { lat: 9.9544, lng: 76.2927, exact: false } });
  const unrated = place({ name: "New Place", cuisines: "Cafe", rating: 0, ratingCount: 0, priceLevel: 1, point: null });
  const all = [place({}), near, unrated];
  const names = (f: object, origin: { lat: number; lng: number } | null = null) => filterForMap(all, { ...NO_FILTERS, ...f }, origin).map((r) => r.name);
  const me = { lat: 9.955, lng: 76.293 };
  it("searches name, cuisine and location, matching every word", () => {
    expect(names({ q: "seafood fort" })).toEqual(["Coastal Catch"]);
    expect(names({ q: "mg road" })).toEqual(["Dragon Wok"]);
    expect(names({ q: "pizza" })).toEqual([]);
  });
  it("filters by cuisine, rating, price and free tables", () => {
    expect(names({ cuisine: "Kerala" })).toEqual(["Coastal Catch"]);
    expect(names({ minRating: 4.5 })).toEqual(["Dragon Wok"]);
    expect(names({ maxPrice: 2 })).toEqual(["Dragon Wok", "New Place"]);
    expect(names({ available: true })).toEqual(["Coastal Catch", "New Place"]);
  });
  it("sorts by distance once a position is known, and keeps nearby places only when asked", () => {
    expect(names({}, me)).toEqual(["Dragon Wok", "Coastal Catch", "New Place"]);
    expect(names({ nearby: true }, me)).toEqual(["Dragon Wok"]);
  });
});

describe("directions", () => {
  it("sends Google Maps the exact pin, or the written address when only the area is known", () => {
    const url = (exact: boolean) => new URL(externalDirectionsUrl({ name: "A", fullAddress: "Beach Road, Fort Kochi", point: { lat: 9.9, lng: 76.2, exact } }, { lat: 10, lng: 76.3 })).searchParams;
    expect(url(true).get("destination")).toBe("9.9,76.2");
    expect(url(false).get("destination")).toBe("Beach Road, Fort Kochi");
    expect(url(true).get("origin")).toBe("10.00000,76.30000");
  });
  it("reads a route and refuses anything malformed", () => {
    const body = (coordinates: unknown, summary: unknown = { distance: 5, duration: 6 }) => ({ features: [{ geometry: { coordinates }, properties: { summary } }] });
    expect(parseRoute(body([[76.2, 9.9, 3], [76.3, 9.95, 4]]))).toEqual({ distanceM: 5, durationS: 6, line: [[76.2, 9.9], [76.3, 9.95]] });
    expect(parseRoute(body([[76.2, 9.9], [76.2, 9.9]], {}))).toMatchObject({ distanceM: 0, durationS: 0 });
    for (const bad of [null, {}, { features: [] }, body([[1, 2]]), body([["a", 2], [1, 2]]), body([[1, 2], [3, 4]], { distance: "5" })]) expect(parseRoute(bad)).toBeNull();
  });
});
