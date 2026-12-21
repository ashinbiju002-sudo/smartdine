import { describe, expect, it } from "vitest";
import { buildMeal, priceLines, rankCandidates, WEIGHTS, type AutopilotInput, type Candidate } from "@/lib/logic/autopilot";
import type { DishLite } from "@/lib/logic/allergens";

const start = new Date(2030, 0, 10, 19, 0);
let n = 0;
const dish = (name: string, course: string, price: number, prep = 10, over: Partial<DishLite> = {}): DishLite => ({
  id: `${name}-${n++}`,
  name,
  price,
  course,
  prepMinutes: prep,
  dietType: "VEGETARIAN",
  spiceLevel: 1,
  available: true,
  preorderable: true,
  ingredientsKnown: true,
  ingredients: [],
  ...over,
});

const candidate = (id: string, over: Partial<Candidate["restaurant"]> = {}, dishes?: DishLite[], slotDelayMin = 0): Candidate => ({
  restaurant: {
    id,
    name: id,
    area: "Kakkanad",
    cuisines: ["kerala"],
    rating: 4.5,
    ratingCount: 100,
    taxRate: 0.05,
    serviceRate: 0,
    diningMinutes: 90,
    walkInWaitMin: null,
    walkInWaitAt: null,
    ...over,
  },
  dishes: dishes ?? [dish("Thali", "MAIN", 200), dish("Vada", "STARTER", 60), dish("Payasam", "DESSERT", 80)],
  slot: { startAt: new Date(start.getTime() + slotDelayMin * 60_000), tableId: "t", tableLabel: "T1", capacity: 4 },
});

const input = (over: Partial<AutopilotInput> = {}): AutopilotInput => ({
  budget: 1500,
  guests: 2,
  minutes: 90,
  startAt: start,
  cuisines: [],
  prefs: { dietType: "ANY", spiceMax: 4, allergies: [], dislikes: [] },
  ...over,
});

describe("weights", () => {
  it("sum to 100%", () => {
    expect(Object.values(WEIGHTS).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });
});

describe("buildMeal", () => {
  it("includes one main per guest and keeps the total within budget", () => {
    const dishes = [dish("A", "MAIN", 200), dish("S", "STARTER", 100), dish("D", "DESSERT", 100)];
    const meal = buildMeal(dishes, 2, 700, 90, 0.05, 0)!;
    const mains = meal.filter((l) => l.dish.course === "MAIN").reduce((s, l) => s + l.quantity, 0);
    expect(mains).toBe(2);
    expect(priceLines(meal, 0.05, 0).total).toBeLessThanOrEqual(700);
  });
  it("drops extra courses that would exceed the time available", () => {
    const dishes = [dish("Fast", "MAIN", 200, 5), dish("SlowStarter", "STARTER", 100, 30)];
    const meal = buildMeal(dishes, 1, 2000, 40, 0.05, 0)!;
    expect(meal.map((l) => l.dish.name)).toEqual(["Fast"]);
  });
  it("returns null when no main fits the time", () => {
    expect(buildMeal([dish("Slow", "MAIN", 200, 60)], 1, 2000, 45, 0.05, 0)).toBeNull();
  });
});

describe("rankCandidates", () => {
  it("excludes restaurants with no available slot (hard constraint)", () => {
    const c = candidate("Full");
    c.slot = null;
    const res = rankCandidates(input(), [c]);
    expect(res.plans).toHaveLength(0);
    expect(res.excluded[0].reason).toMatch(/No table/);
  });

  it("excludes restaurants whose mains all conflict with a known allergy", () => {
    const dishes = [dish("Peanut curry", "MAIN", 200, 10, { ingredients: [{ name: "Peanut", allergenTag: "peanut", removable: false }] })];
    const res = rankCandidates(input({ prefs: { dietType: "ANY", spiceMax: 4, allergies: ["peanut"], dislikes: [] } }), [candidate("R", {}, dishes)]);
    expect(res.plans).toHaveLength(0);
    expect(res.excluded[0].reason).toMatch(/allergy/);
  });

  it("does not use dishes with missing allergen data for allergic diners", () => {
    const dishes = [dish("Unknown", "MAIN", 200, 10, { ingredientsKnown: false })];
    const res = rankCandidates(input({ prefs: { dietType: "ANY", spiceMax: 4, allergies: ["dairy"], dislikes: [] } }), [candidate("R", {}, dishes)]);
    expect(res.plans).toHaveLength(0);
  });

  it("excludes plans more than 20% over budget", () => {
    const res = rankCandidates(input({ budget: 300, guests: 2 }), [candidate("Pricey")]);
    expect(res.plans).toHaveLength(0);
    expect(res.excluded[0].reason).toMatch(/over budget/);
  });

  it("filters by area when one is chosen", () => {
    const res = rankCandidates(input({ area: "Fort Kochi" }), [candidate("R")]);
    expect(res.excluded[0].reason).toMatch(/Outside/);
  });

  it("ranks an exact-time, well-rated, matching restaurant above a delayed, poorly rated one", () => {
    const good = candidate("Good", { rating: 4.8 });
    const worse = candidate("Worse", { rating: 3.0, cuisines: ["chinese"] }, undefined, 30);
    const res = rankCandidates(input({ cuisines: ["kerala"] }), [worse, good]);
    expect(res.plans.map((p) => p.name)).toEqual(["Good", "Worse"]);
    expect(res.plans[0].reasons.some((r) => r.startsWith("Within budget"))).toBe(true);
    expect(res.plans[0].reasons.some((r) => r.includes("free at your requested time"))).toBe(true);
    expect(res.plans[1].delayMinutes).toBe(30);
  });

  it("computes totals from current menu prices plus tax and service", () => {
    const res = rankCandidates(input({ guests: 1, budget: 1000 }), [candidate("R", { taxRate: 0.05, serviceRate: 0.1 }, [dish("M", "MAIN", 200)])]);
    const p = res.plans[0];
    expect(p.subtotal).toBe(200);
    expect(p.tax).toBe(10);
    expect(p.service).toBe(20);
    expect(p.total).toBe(230);
  });

  it("produces scores between 0 and 100", () => {
    const res = rankCandidates(input(), [candidate("A"), candidate("B", { ratingCount: 0 })]);
    for (const p of res.plans) {
      expect(p.score).toBeGreaterThanOrEqual(0);
      expect(p.score).toBeLessThanOrEqual(100);
    }
  });
});
