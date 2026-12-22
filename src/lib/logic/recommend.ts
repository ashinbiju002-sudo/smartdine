// Personalised restaurant and dish recommendations.
//
// Transparent content-based scoring over real platform data. No randomness, no hidden model:
// every score is a weighted sum of named factors and the top factors are returned as reasons.

import { assessDish, splitList, type DinerPrefs, type DishLite } from "./allergens";

/** Bayesian-smoothed rating: few ratings are pulled toward the platform prior. */
export function bayesianRating(rating: number, count: number, priorMean = 3.9, priorWeight = 25): number {
  if (count <= 0) return priorMean;
  return (rating * count + priorMean * priorWeight) / (count + priorWeight);
}

export interface TasteSignal {
  cuisines: string; // comma separated, as stored on Restaurant
  avgCost: number;
  /** Positive weight = liked (visit, favourite, good review); negative = disliked (bad review). */
  weight: number;
}

export interface TasteProfile {
  cuisineAffinity: Record<string, number>; // 0..1, normalised to the strongest cuisine
  typicalCost: number | null; // weighted mean cost per person of liked restaurants
  signals: number;
}

export function buildTasteProfile(signals: TasteSignal[]): TasteProfile {
  const raw: Record<string, number> = {};
  let costSum = 0;
  let costWeight = 0;
  for (const s of signals) {
    for (const c of splitList(s.cuisines)) raw[c] = (raw[c] ?? 0) + s.weight;
    if (s.weight > 0) {
      costSum += s.avgCost * s.weight;
      costWeight += s.weight;
    }
  }
  const max = Math.max(0, ...Object.values(raw));
  const cuisineAffinity: Record<string, number> = {};
  for (const [c, v] of Object.entries(raw)) if (v > 0 && max > 0) cuisineAffinity[c] = v / max;
  return { cuisineAffinity, typicalCost: costWeight > 0 ? costSum / costWeight : null, signals: signals.length };
}

export interface RestaurantSignal {
  id: string;
  cuisines: string;
  avgCostPerPerson: number;
  rating: number;
  ratingCount: number;
  /** Non-cancelled bookings in the recent window (platform popularity). */
  recentBookings: number;
  /** Share (0..1) of available dishes that fully suit the diner's preferences. */
  dietFit: number;
  /** Bookable slots left today for the party (or null when not computed). */
  openSlots: number | null;
  visited: boolean;
}

export type RecFactor = "taste" | "diet" | "quality" | "budget" | "popularity" | "availability";

export interface Recommendation {
  id: string;
  score: number; // 0..100
  factors: Record<RecFactor, number>; // each 0..1
  reasons: string[];
}

export const REC_WEIGHTS_PERSONAL: Record<RecFactor, number> = {
  taste: 0.3,
  diet: 0.2,
  quality: 0.2,
  budget: 0.1,
  popularity: 0.1,
  availability: 0.1,
};

/** Cold start (no history yet): lean on quality and popularity. */
export const REC_WEIGHTS_COLD: Record<RecFactor, number> = {
  taste: 0,
  diet: 0.2,
  quality: 0.4,
  budget: 0,
  popularity: 0.3,
  availability: 0.1,
};

const REASON: Record<RecFactor, (r: RestaurantSignal, p: TasteProfile) => string> = {
  taste: (r, p) => {
    const top = splitList(r.cuisines).sort((a, b) => (p.cuisineAffinity[b] ?? 0) - (p.cuisineAffinity[a] ?? 0))[0];
    return top ? `You often choose ${titleCase(top)}` : "Matches cuisines you like";
  },
  diet: (r) => `${Math.round(r.dietFit * 100)}% of the menu suits your preferences`,
  quality: (r) => (r.ratingCount ? `Rated ${r.rating.toFixed(1)} by ${r.ratingCount} diners` : "Highly rated"),
  budget: () => "Close to what you usually spend",
  popularity: (r) => `${r.recentBookings} bookings in the last 30 days`,
  availability: (r) => (r.openSlots ? `${r.openSlots} tables still free today` : "Tables free today"),
};

function titleCase(s: string): string {
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function rankRestaurants(
  restaurants: RestaurantSignal[],
  profile: TasteProfile,
  // hasDietPrefs: false means every dish passes by default, so "the menu suits your preferences" would be an empty claim.
  opts: { personal: boolean; hasDietPrefs?: boolean },
): Recommendation[] {
  const weights = opts.personal && profile.signals > 0 ? REC_WEIGHTS_PERSONAL : REC_WEIGHTS_COLD;
  const maxPop = Math.max(1, ...restaurants.map((r) => r.recentBookings));
  return restaurants
    .map((r) => {
      const cuisines = splitList(r.cuisines);
      const taste = cuisines.length ? Math.max(0, ...cuisines.map((c) => profile.cuisineAffinity[c] ?? 0)) : 0;
      const quality = Math.max(0, Math.min(1, (bayesianRating(r.rating, r.ratingCount) - 3) / 2));
      const budget =
        profile.typicalCost && r.avgCostPerPerson > 0
          ? Math.max(0, 1 - Math.abs(Math.log(r.avgCostPerPerson / profile.typicalCost)) / Math.log(2.5))
          : 0.5;
      const popularity = r.recentBookings / maxPop;
      const availability = r.openSlots == null ? 0.5 : Math.min(1, r.openSlots / 6);
      const factors: Record<RecFactor, number> = { taste, diet: r.dietFit, quality, budget, popularity, availability };
      const score = (Object.keys(weights) as RecFactor[]).reduce((s, k) => s + weights[k] * factors[k], 0);
      const reasons = (Object.keys(weights) as RecFactor[])
        .filter((k) => weights[k] > 0 && factors[k] >= 0.55 && (k !== "diet" || opts.hasDietPrefs !== false))
        .sort((a, b) => weights[b] * factors[b] - weights[a] * factors[a])
        .slice(0, 2)
        .map((k) => REASON[k](r, profile));
      if (!r.visited && opts.personal && profile.signals > 0) reasons.push("New to you");
      return { id: r.id, score: Math.round(score * 100), factors, reasons };
    })
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

export interface DishRec {
  dish: DishLite;
  score: number;
  reasons: string[];
}

/**
 * Dish suggestions for one restaurant. Only dishes that fully suit the diner (diet, allergens with
 * known ingredient data, spice, dislikes) are eligible. Ranked by how often diners order them, a
 * preference for mains, and whether this diner ordered them before.
 */
export function recommendDishes(
  dishes: DishLite[],
  prefs: DinerPrefs,
  orderCounts: Record<string, number>,
  previouslyOrdered: Set<string>,
  limit = 3,
): DishRec[] {
  const eligible = dishes.filter((d) => d.available && assessDish(d, prefs).status === "SUITABLE");
  const maxCount = Math.max(1, ...eligible.map((d) => orderCounts[d.id] ?? 0));
  const courseWeight: Record<string, number> = { MAIN: 1, STARTER: 0.6, DESSERT: 0.5, BEVERAGE: 0.2 };
  return eligible
    .map((d) => {
      const count = orderCounts[d.id] ?? 0;
      const pop = count / maxCount;
      const again = previouslyOrdered.has(d.id) ? 1 : 0;
      const score = 0.55 * pop + 0.3 * (courseWeight[d.course] ?? 0.5) + 0.15 * again;
      const reasons: string[] = [];
      if (count > 0) reasons.push(`Ordered ${count} time${count === 1 ? "" : "s"} on SmartDine`);
      if (again) reasons.push("You ordered this before");
      if (prefs.dietType !== "ANY" || prefs.allergies.length) reasons.push("Fits your diet and allergy settings");
      if (reasons.length === 0) reasons.push("Suits your preferences");
      return { dish: d, score: Math.round(score * 100), reasons };
    })
    .sort((a, b) => b.score - a.score || a.dish.price - b.dish.price)
    .slice(0, limit);
}

/** Similarity between two restaurants for "try instead" suggestions (0..1). */
export function similarity(
  a: { cuisines: string; area: string; priceLevel: number },
  b: { cuisines: string; area: string; priceLevel: number },
): number {
  const ca = new Set(splitList(a.cuisines));
  const cb = splitList(b.cuisines);
  const shared = cb.filter((c) => ca.has(c)).length;
  const union = new Set([...ca, ...cb]).size || 1;
  const cuisine = shared / union;
  const area = a.area === b.area ? 1 : 0;
  const price = 1 - Math.min(3, Math.abs(a.priceLevel - b.priceLevel)) / 3;
  return 0.55 * cuisine + 0.25 * area + 0.2 * price;
}
