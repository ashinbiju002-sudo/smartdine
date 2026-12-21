import { describe, expect, it } from "vitest";
import { dietMatches, discountPct, filterDeals, impactTotals, parseDealFilters, type FilterableDeal } from "@/lib/logic/dealFilters";

const now = new Date(2026, 11, 15, 16, 0);
const at = (h: number, m = 0) => new Date(2026, 11, 15, h, m);

function deal(over: Partial<FilterableDeal> & { title: string }): FilterableDeal {
  return {
    description: "",
    dietType: "VEGETARIAN",
    originalPrice: 200,
    dealPrice: 100,
    quantity: 10,
    claimed: 0,
    pickupStart: at(15),
    pickupEnd: at(19),
    expiresAt: at(19),
    restaurant: { name: "Green Leaf", area: "Edappally", cuisines: "kerala" },
    ...over,
  };
}

const filters = (q: Record<string, string> = {}) => parseDealFilters((k) => q[k]);

describe("parseDealFilters", () => {
  it("falls back to no filter on junk input", () => {
    const f = filters({ diet: "meat", maxPrice: "-5", minOff: "150", pickup: "x", avail: "y", sort: "z" });
    expect(f).toMatchObject({ diet: "", maxPrice: null, minOff: null, pickup: "", avail: "", sort: "ending" });
  });
});

describe("dietMatches", () => {
  it("treats vegan as vegetarian and never assumes an unstated diet", () => {
    expect(dietMatches("VEGAN", "veg")).toBe(true);
    expect(dietMatches("NON_VEG", "veg")).toBe(false);
    expect(dietMatches("", "veg")).toBe(false);
    expect(dietMatches("", "nonveg")).toBe(false);
    expect(dietMatches("", "")).toBe(true);
  });
});

describe("filterDeals", () => {
  const a = deal({ title: "Veg biryani", dealPrice: 90, expiresAt: at(16, 40), pickupEnd: at(16, 40) });
  const b = deal({ title: "Chicken roast", dietType: "NON_VEG", originalPrice: 400, dealPrice: 120, claimed: 8, pickupStart: at(18), pickupEnd: at(21), expiresAt: at(21), restaurant: { name: "Malabar", area: "MG Road", cuisines: "kerala" } });
  const c = deal({ title: "Bakery box", dealPrice: 150, originalPrice: 300, pickupStart: at(16, 30) });

  it("searches food and restaurant names", () => {
    expect(filterDeals([a, b, c], filters({ q: "malabar" }), now).map((d) => d.title)).toEqual(["Chicken roast"]);
  });
  it("filters by price, discount, area and diet", () => {
    expect(filterDeals([a, b, c], filters({ maxPrice: "100" }), now).map((d) => d.title)).toEqual(["Veg biryani"]);
    expect(filterDeals([a, b, c], filters({ minOff: "70" }), now).map((d) => d.title)).toEqual(["Chicken roast"]);
    expect(filterDeals([a, b, c], filters({ area: "MG Road" }), now)).toHaveLength(1);
    expect(filterDeals([a, b, c], filters({ diet: "veg" }), now)).toHaveLength(2);
  });
  it("filters by pickup window and availability", () => {
    expect(filterDeals([a, b, c], filters({ pickup: "now" }), now).map((d) => d.title)).toEqual(["Veg biryani"]);
    expect(filterDeals([a, b, c], filters({ pickup: "hour" }), now).map((d) => d.title)).toEqual(["Veg biryani", "Bakery box"]);
    expect(filterDeals([a, b, c], filters({ pickup: "evening" }), now).map((d) => d.title)).toEqual(["Bakery box", "Chicken roast"]);
    expect(filterDeals([a, b, c], filters({ avail: "ending" }), now).map((d) => d.title)).toEqual(["Veg biryani"]);
    expect(filterDeals([a, b, c], filters({ avail: "last" }), now).map((d) => d.title)).toEqual(["Chicken roast"]);
  });
  it("sorts", () => {
    expect(filterDeals([a, b, c], filters({ sort: "discount" }), now)[0]!.title).toBe("Chicken roast");
    expect(filterDeals([a, b, c], filters({ sort: "price" }), now)[0]!.title).toBe("Veg biryani");
  });
});

describe("impactTotals", () => {
  it("sums recorded claims and only weighs portions with a declared weight", () => {
    const t = impactTotals([
      { quantity: 2, originalPrice: 200, dealPrice: 90, portionGrams: 350 },
      { quantity: 1, originalPrice: 300, dealPrice: 120, portionGrams: null },
    ]);
    expect(t).toEqual({ meals: 3, saved: 400, kg: 0.7, weighedPortions: 2 });
    expect(discountPct({ originalPrice: 200, dealPrice: 90 })).toBe(55);
  });
});
