// Pure filtering / sorting for the public surplus-deals page (FR-11). No I/O, so it is unit-tested.

export type DealDiet = "" | "VEGETARIAN" | "VEGAN" | "NON_VEG";

export type FilterableDeal = {
  title: string;
  description: string;
  dietType: string;
  originalPrice: number;
  dealPrice: number;
  quantity: number;
  claimed: number;
  pickupStart: Date;
  pickupEnd: Date;
  expiresAt: Date;
  restaurant: { name: string; area: string; cuisines: string };
};

export type DealFilters = {
  q: string;
  area: string;
  diet: "" | "veg" | "nonveg";
  maxPrice: number | null;
  minOff: number | null;
  pickup: "" | "now" | "hour" | "evening";
  avail: "" | "ending" | "last";
  sort: "ending" | "discount" | "price";
};

export const PRICE_OPTIONS = [100, 150, 200, 300, 500];
export const DISCOUNT_OPTIONS = [30, 50, 70];
export const PICKUP_LABELS: Record<Exclude<DealFilters["pickup"], "">, string> = {
  now: "Pickup open now",
  hour: "Within 1 hour",
  evening: "After 6 PM",
};
export const AVAIL_LABELS: Record<Exclude<DealFilters["avail"], "">, string> = {
  ending: "Ending within 1 hour",
  last: "Last few portions",
};
export const SORT_LABELS: Record<DealFilters["sort"], string> = {
  ending: "Ending soonest",
  discount: "Biggest discount",
  price: "Lowest price",
};
/** "Last few portions" threshold. */
export const LAST_FEW = 3;

export function discountPct(d: { originalPrice: number; dealPrice: number }): number {
  if (d.originalPrice <= 0) return 0;
  return Math.max(0, Math.round((1 - d.dealPrice / d.originalPrice) * 100));
}

export function portionsLeft(d: { quantity: number; claimed: number }): number {
  return Math.max(0, d.quantity - d.claimed);
}

/** Vegetarian filter accepts vegan dishes too. A deal with no stated diet never matches a diet filter. */
export function dietMatches(dietType: string, want: DealFilters["diet"]): boolean {
  if (!want) return true;
  if (want === "veg") return dietType === "VEGETARIAN" || dietType === "VEGAN";
  return dietType === "NON_VEG";
}

function pick<T extends string>(value: string | undefined, allowed: readonly T[], fallback: T): T {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function positiveInt(value: string | undefined): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Normalises raw query-string values; anything unexpected falls back to "no filter". */
export function parseDealFilters(get: (key: string) => string | undefined): DealFilters {
  return {
    q: (get("q") ?? "").trim().slice(0, 80),
    area: (get("area") ?? "").trim().slice(0, 60),
    diet: pick(get("diet"), ["veg", "nonveg"] as const, "" as const),
    maxPrice: positiveInt(get("maxPrice")),
    minOff: (() => {
      const n = positiveInt(get("minOff"));
      return n && n < 100 ? n : null;
    })(),
    pickup: pick(get("pickup"), ["now", "hour", "evening"] as const, "" as const),
    avail: pick(get("avail"), ["ending", "last"] as const, "" as const),
    sort: pick(get("sort"), ["ending", "discount", "price"] as const, "ending"),
  };
}

export function activeFilterCount(f: DealFilters): number {
  return [f.q, f.area, f.diet, f.maxPrice, f.minOff, f.pickup, f.avail].filter(Boolean).length;
}

export function filterDeals<T extends FilterableDeal>(deals: T[], f: DealFilters, now = new Date()): T[] {
  const q = f.q.toLowerCase();
  const t = now.getTime();
  const list = deals.filter((d) => {
    if (q) {
      const hay = `${d.title} ${d.description} ${d.restaurant.name} ${d.restaurant.cuisines} ${d.restaurant.area}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (f.area && d.restaurant.area !== f.area) return false;
    if (!dietMatches(d.dietType, f.diet)) return false;
    if (f.maxPrice && d.dealPrice > f.maxPrice) return false;
    if (f.minOff && discountPct(d) < f.minOff) return false;
    if (f.pickup === "now" && !(d.pickupStart.getTime() <= t && t < d.pickupEnd.getTime())) return false;
    if (f.pickup === "hour" && d.pickupStart.getTime() > t + 3600_000) return false;
    if (f.pickup === "evening" && d.pickupEnd.getHours() < 18) return false;
    if (f.avail === "ending" && d.expiresAt.getTime() - t > 3600_000) return false;
    if (f.avail === "last" && portionsLeft(d) > LAST_FEW) return false;
    return true;
  });
  return list.sort((a, b) => {
    if (f.sort === "discount") return discountPct(b) - discountPct(a) || a.expiresAt.getTime() - b.expiresAt.getTime();
    if (f.sort === "price") return a.dealPrice - b.dealPrice || a.expiresAt.getTime() - b.expiresAt.getTime();
    return a.expiresAt.getTime() - b.expiresAt.getTime();
  });
}

export type ImpactClaim = { quantity: number; originalPrice: number; dealPrice: number; portionGrams: number | null };

/**
 * Sustainability totals from recorded (non-cancelled) claims only.
 * Food weight counts only portions whose restaurant declared a weight; `weighedPortions` says how many.
 */
export function impactTotals(claims: ImpactClaim[]) {
  let meals = 0;
  let saved = 0;
  let grams = 0;
  let weighedPortions = 0;
  for (const c of claims) {
    meals += c.quantity;
    saved += c.quantity * Math.max(0, c.originalPrice - c.dealPrice);
    if (c.portionGrams && c.portionGrams > 0) {
      grams += c.quantity * c.portionGrams;
      weighedPortions += c.quantity;
    }
  }
  return { meals, saved, kg: grams / 1000, weighedPortions };
}
