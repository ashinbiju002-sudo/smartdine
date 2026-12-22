import { describe, expect, it } from "vitest";
import { nextFreeAt, pickTable, tableStates, type TableLite } from "@/lib/logic/availability";
import {
  bayesianRating,
  buildTasteProfile,
  rankRestaurants,
  recommendDishes,
  similarity,
  type RestaurantSignal,
} from "@/lib/logic/recommend";
import { bucketize, makeBuckets, pctChange, peakHours, rate, startOfWeek, weekdayHourMatrix } from "@/lib/logic/analytics";
import { NO_PREFS, type DishLite } from "@/lib/logic/allergens";

const t = (h: number, m = 0) => new Date(2030, 0, 10, h, m);

describe("smart table allocation", () => {
  const tables: TableLite[] = [
    { id: "a", label: "T1", capacity: 4, active: true },
    { id: "b", label: "T2", capacity: 4, active: true },
    { id: "c", label: "T3", capacity: 6, active: true },
  ];

  it("packs a booking next to an existing one instead of leaving an unsellable gap", () => {
    // T1 is free all evening; T2 has a booking ending exactly when ours starts.
    const bookings = [{ tableId: "b", startAt: t(17, 30), endAt: t(19) }];
    const window = { startAt: t(19), endAt: t(20, 30) };
    expect(pickTable(tables, bookings, 4, window)?.label).toBe("T2");
  });

  it("avoids creating a short idle gap that no party could use", () => {
    // T1 has a booking ending 30 min before our start (a 30 min gap would be wasted);
    // T2 has none, so T2 keeps T1's gap open for a different arrangement.
    const bookings = [{ tableId: "a", startAt: t(17), endAt: t(18, 30) }];
    const window = { startAt: t(19), endAt: t(20, 30) };
    expect(pickTable(tables, bookings, 4, window)?.label).toBe("T2");
  });

  it("still prefers the smallest table before gap packing", () => {
    const bookings = [{ tableId: "c", startAt: t(17, 30), endAt: t(19) }];
    const window = { startAt: t(19), endAt: t(20, 30) };
    expect(pickTable(tables, bookings, 3, window)?.capacity).toBe(4);
  });

  it("reports per-table floor-plan states", () => {
    const bookings = [{ tableId: "a", startAt: t(19), endAt: t(20) }];
    const states = tableStates([...tables, { id: "d", label: "T4", capacity: 2, active: false }], bookings, 5, {
      startAt: t(19, 30),
      endAt: t(21),
    });
    expect(Object.fromEntries(states.map((s) => [s.id, s.state]))).toEqual({
      a: "BOOKED",
      b: "TOO_SMALL",
      c: "FREE",
      d: "INACTIVE",
    });
  });
});

describe("nextFreeAt (walk-in wait from bookings)", () => {
  const tables: TableLite[] = [
    { id: "a", label: "T1", capacity: 2, active: true },
    { id: "b", label: "T2", capacity: 4, active: true },
  ];
  it("returns now when a fitting table is free", () => {
    expect(nextFreeAt(tables, [], 2, t(19), 60)?.at).toEqual(t(19));
  });
  it("returns the earliest booking end that frees a fitting table", () => {
    const bookings = [
      { tableId: "b", startAt: t(18, 30), endAt: t(19, 45) },
      { tableId: "a", startAt: t(18), endAt: t(19, 15) },
    ];
    const r = nextFreeAt(tables, bookings, 3, t(19), 60);
    expect(r?.at).toEqual(t(19, 45));
    expect(r?.table.label).toBe("T2");
  });
  it("returns null when nothing frees up before the cut-off", () => {
    const bookings = [{ tableId: "b", startAt: t(18), endAt: t(22) }];
    expect(nextFreeAt(tables, bookings, 4, t(19), 60, t(21))).toBeNull();
  });
});

describe("recommendations", () => {
  it("smooths ratings with few reviews toward the prior", () => {
    expect(bayesianRating(5, 1)).toBeLessThan(4);
    expect(bayesianRating(4.6, 400)).toBeGreaterThan(4.5);
    expect(bayesianRating(0, 0)).toBe(3.9);
  });

  it("builds a taste profile from weighted history", () => {
    const p = buildTasteProfile([
      { cuisines: "Kerala, Seafood", avgCost: 400, weight: 2 },
      { cuisines: "Italian", avgCost: 800, weight: 1 },
      { cuisines: "Chinese", avgCost: 400, weight: -1 },
    ]);
    expect(p.cuisineAffinity.kerala).toBe(1);
    expect(p.cuisineAffinity.italian).toBe(0.5);
    expect(p.cuisineAffinity.chinese).toBeUndefined();
    expect(Math.round(p.typicalCost!)).toBe(533);
  });

  const base: Omit<RestaurantSignal, "id" | "cuisines"> = {
    avgCostPerPerson: 450,
    rating: 4.2,
    ratingCount: 100,
    recentBookings: 10,
    dietFit: 0.8,
    openSlots: 6,
    visited: false,
  };

  it("ranks a restaurant matching the diner's taste first, with reasons", () => {
    const profile = buildTasteProfile([{ cuisines: "Kerala", avgCost: 450, weight: 3 }]);
    const ranked = rankRestaurants(
      [
        { ...base, id: "italian", cuisines: "Italian" },
        { ...base, id: "kerala", cuisines: "Kerala, Seafood" },
      ],
      profile,
      { personal: true },
    );
    expect(ranked[0].id).toBe("kerala");
    expect(ranked[0].reasons[0]).toMatch(/kerala/i);
    expect(ranked[0].score).toBeGreaterThan(ranked[1].score);
  });

  it("falls back to quality and popularity for a diner with no history", () => {
    const ranked = rankRestaurants(
      [
        { ...base, id: "quiet", cuisines: "Cafe", recentBookings: 1, rating: 3.5 },
        { ...base, id: "loved", cuisines: "Cafe", recentBookings: 30, rating: 4.7 },
      ],
      buildTasteProfile([]),
      { personal: true },
    );
    expect(ranked.map((r) => r.id)).toEqual(["loved", "quiet"]);
  });

  it("never claims the menu suits a diner who has set no diet preferences", () => {
    const signals = [{ ...base, id: "a", cuisines: "Kerala", dietFit: 1, rating: 3, recentBookings: 0 }];
    const withPrefs = rankRestaurants(signals, buildTasteProfile([]), { personal: false, hasDietPrefs: true });
    const noPrefs = rankRestaurants(signals, buildTasteProfile([]), { personal: false, hasDietPrefs: false });
    expect(withPrefs[0].reasons.join(" ")).toMatch(/suits your preferences/);
    expect(noPrefs[0].reasons.join(" ")).not.toMatch(/suits your preferences/);
    expect(noPrefs[0].score).toBe(withPrefs[0].score);
  });

  it("recommends only suitable dishes, most-ordered first", () => {
    const dish = (id: string, over: Partial<DishLite> = {}): DishLite => ({
      id,
      name: id,
      price: 200,
      course: "MAIN",
      prepMinutes: 10,
      dietType: "VEGETARIAN",
      spiceLevel: 1,
      available: true,
      preorderable: true,
      ingredientsKnown: true,
      ingredients: [],
      ...over,
    });
    const prefs = { ...NO_PREFS, dietType: "VEGETARIAN" as const, allergies: ["peanut"] };
    const recs = recommendDishes(
      [
        dish("chicken", { dietType: "NON_VEG" }),
        dish("lemonRice", { ingredients: [{ name: "Peanut", allergenTag: "peanut", removable: false }] }),
        dish("unknown", { ingredientsKnown: false }),
        dish("dosa"),
        dish("thali"),
      ],
      prefs,
      { thali: 9, dosa: 3, chicken: 50 },
      new Set(["dosa"]),
    );
    expect(recs.map((r) => r.dish.id)).toEqual(["thali", "dosa"]);
    expect(recs[1].reasons).toContain("You ordered this before");
  });

  it("scores restaurant similarity on cuisine, area and price", () => {
    const a = { cuisines: "Kerala, Seafood", area: "Kakkanad", priceLevel: 2 };
    expect(similarity(a, { cuisines: "Seafood, Kerala", area: "Kakkanad", priceLevel: 2 })).toBeCloseTo(1);
    expect(similarity(a, { cuisines: "Italian", area: "Fort Kochi", priceLevel: 4 })).toBeLessThan(0.2);
  });
});

describe("analytics helpers", () => {
  const now = new Date(2030, 0, 16, 15); // Wednesday
  it("makes daily, weekly and monthly buckets ending at now", () => {
    const d = makeBuckets("daily", now);
    expect(d).toHaveLength(14);
    expect(d[13].start).toEqual(new Date(2030, 0, 16));
    expect(makeBuckets("weekly", now)[11].start).toEqual(startOfWeek(now));
    expect(startOfWeek(now)).toEqual(new Date(2030, 0, 14)); // Monday
    expect(makeBuckets("monthly", now)[0].start).toEqual(new Date(2029, 7, 1));
  });
  it("sums rows into the right buckets and ignores rows outside", () => {
    const rows = [
      { at: new Date(2030, 0, 16, 12), v: 100 },
      { at: new Date(2030, 0, 16, 20), v: 50 },
      { at: new Date(2030, 0, 15, 9), v: 10 },
      { at: new Date(2029, 0, 1), v: 999 },
    ];
    const b = bucketize(rows, makeBuckets("daily", now), (r) => r.at, (r) => r.v);
    expect(b[13].value).toBe(150);
    expect(b[12].value).toBe(10);
    expect(b.reduce((s, x) => s + x.value, 0)).toBe(160);
  });
  it("builds a Monday-first weekday x hour matrix", () => {
    const m = weekdayHourMatrix([{ at: new Date(2030, 0, 14, 20) }, { at: new Date(2030, 0, 20, 13) }], (r) => r.at, () => 2);
    expect(m[0][20]).toBe(2); // Monday 8 pm
    expect(m[6][13]).toBe(2); // Sunday 1 pm
  });
  it("computes rates, changes and peaks", () => {
    expect(pctChange(120, 100)).toBe(20);
    expect(pctChange(5, 0)).toBeNull();
    expect(rate(1, 8)).toBe(12.5);
    const hours = Array(24).fill(0);
    hours[13] = 5;
    hours[20] = 9;
    hours[19] = 5;
    expect(peakHours(hours).map((h) => h.hour)).toEqual([20, 13, 19]);
  });
});
