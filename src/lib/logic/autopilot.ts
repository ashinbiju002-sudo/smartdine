// SmartDine Autopilot - core recommendation logic (SRS 4.1 / 4.2).
// Eligibility, pricing, availability and ranking are computed deterministically from
// application data. AI is only used upstream (free-text interpretation) and is optional.

import { DinerPrefs, DishLite, isEligible, assessDish } from "./allergens";
import { estimateMealMinutes } from "./timePlanner";
import { minutesBetween } from "./time";

export const WEIGHTS = {
  budget: 0.25,
  availability: 0.25,
  wait: 0.2,
  preference: 0.15,
  rating: 0.15,
} as const;
export type Factor = keyof typeof WEIGHTS;

export const SLOT_SEARCH_WINDOW_MIN = 30; // look this far past the requested time for a table
export const BUDGET_TOLERANCE = 0.2; // plans >20% over budget are excluded

export interface AutopilotInput {
  budget: number; // INR, total for the party
  guests: number;
  minutes: number; // time available at the restaurant
  startAt: Date; // requested dining time
  area?: string;
  cuisines: string[]; // lowercase
  prefs: DinerPrefs;
}

export interface CandidateSlot {
  startAt: Date;
  tableId: string;
  tableLabel: string;
  capacity: number;
}

export interface Candidate {
  restaurant: {
    id: string;
    name: string;
    area: string;
    cuisines: string[]; // lowercase
    rating: number;
    ratingCount: number;
    taxRate: number;
    serviceRate: number;
    diningMinutes: number;
    walkInWaitMin: number | null;
    walkInWaitAt: Date | null;
  };
  dishes: DishLite[];
  /** Earliest free table that fits the party within the search window, or null. */
  slot: CandidateSlot | null;
}

export interface MealLine {
  dish: DishLite;
  quantity: number;
}

export interface Plan {
  restaurantId: string;
  name: string;
  area: string;
  score: number; // 0..100
  breakdown: Record<Factor, number>; // each 0..1
  reasons: string[];
  warnings: string[];
  slot: CandidateSlot;
  delayMinutes: number;
  meal: MealLine[];
  subtotal: number;
  tax: number;
  service: number;
  total: number;
  estMealMinutes: number;
  restaurantDiningMinutes: number;
  eligibleDishCount: number;
  walkInWait: { minutes: number; updatedAt: Date } | null;
}

export interface Exclusion {
  restaurantId: string;
  name: string;
  reason: string;
}

export interface AutopilotResult {
  plans: Plan[];
  excluded: Exclusion[];
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

export function priceLines(
  lines: { dish: { price: number }; quantity: number }[],
  taxRate: number,
  serviceRate: number,
) {
  const subtotal = lines.reduce((s, l) => s + l.dish.price * l.quantity, 0);
  const tax = Math.round(subtotal * taxRate);
  const service = Math.round(subtotal * serviceRate);
  return { subtotal, tax, service, total: subtotal + tax + service };
}

function addLine(lines: MealLine[], dish: DishLite) {
  const existing = lines.find((l) => l.dish.id === dish.id);
  if (existing) existing.quantity += 1;
  else lines.push({ dish, quantity: 1 });
}

function flatten(lines: MealLine[]): DishLite[] {
  return lines.flatMap((l) => Array.from({ length: l.quantity }, () => l.dish));
}

/**
 * Builds a meal for the party from eligible dishes: one main per guest (required), then
 * shared starters and desserts (one per two guests) only while the plan stays within the
 * budget and the time available.
 */
export function buildMeal(
  eligible: DishLite[],
  guests: number,
  budget: number,
  minutes: number,
  taxRate: number,
  serviceRate: number,
): MealLine[] | null {
  const byCourse = (c: string) => eligible.filter((d) => d.course === c).sort((a, b) => a.price - b.price);
  const mains = byCourse("MAIN").filter((d) => estimateMealMinutes([d]) <= minutes);
  if (mains.length === 0) return null;

  const factor = 1 + taxRate + serviceRate;
  const perPerson = budget / guests / factor;
  // Prefer the best mains that leave ~40% of the per-person budget for other courses.
  const cap = perPerson * 0.6;
  const underCap = mains.filter((d) => d.price <= cap);
  const pool = (underCap.length > 0 ? underCap : mains.slice(0, 1)).slice().reverse(); // priciest first
  const lines: MealLine[] = [];
  for (let i = 0; i < guests; i++) addLine(lines, pool[i % Math.min(pool.length, 3)]);

  const shared = Math.ceil(guests / 2);
  for (const course of ["STARTER", "DESSERT"]) {
    const options = byCourse(course);
    for (const dish of options) {
      const trial: MealLine[] = lines.map((l) => ({ ...l }));
      for (let i = 0; i < shared; i++) addLine(trial, dish);
      const { total } = priceLines(trial, taxRate, serviceRate);
      if (total <= budget && estimateMealMinutes(flatten(trial)) <= minutes) {
        lines.splice(0, lines.length, ...trial);
        break;
      }
    }
  }
  return lines;
}

function budgetScore(total: number, budget: number): number {
  const ratio = total / budget;
  if (ratio <= 0.7) return 1;
  if (ratio <= 1) return 1 - (0.3 * (ratio - 0.7)) / 0.3;
  return clamp01(0.5 * (1 - (ratio - 1) / BUDGET_TOLERANCE));
}

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

export function rankCandidates(input: AutopilotInput, candidates: Candidate[]): AutopilotResult {
  const plans: Plan[] = [];
  const excluded: Exclusion[] = [];

  for (const c of candidates) {
    const r = c.restaurant;
    const exclude = (reason: string) => excluded.push({ restaurantId: r.id, name: r.name, reason });

    if (input.area && r.area.toLowerCase() !== input.area.toLowerCase()) {
      exclude(`Outside selected area (${r.area})`);
      continue;
    }
    if (!c.slot) {
      exclude(`No table for ${input.guests} within ${SLOT_SEARCH_WINDOW_MIN} min of the requested time`);
      continue;
    }

    const available = c.dishes.filter((d) => d.available);
    const eligible = available.filter((d) => isEligible(d, input.prefs));
    const delay = Math.max(0, minutesBetween(input.startAt, c.slot.startAt));
    const timeLeft = input.minutes - delay;

    const meal = buildMeal(eligible, input.guests, input.budget, timeLeft, r.taxRate, r.serviceRate);
    if (!meal) {
      const hasEligibleMain = eligible.some((d) => d.course === "MAIN");
      exclude(
        hasEligibleMain
          ? "No main course can be served within your available time"
          : "No main course matches your dietary/allergy constraints (missing allergen data is not treated as safe)",
      );
      continue;
    }

    const price = priceLines(meal, r.taxRate, r.serviceRate);
    if (price.total > input.budget * (1 + BUDGET_TOLERANCE)) {
      exclude(`Cheapest suitable plan (${inr(price.total)}) is more than 20% over budget`);
      continue;
    }

    const estMealMinutes = estimateMealMinutes(flatten(meal));
    const reasons: string[] = [];
    const warnings: string[] = [];

    // Budget
    const fBudget = budgetScore(price.total, input.budget);
    if (price.total <= input.budget) reasons.push(`Within budget (${inr(price.total)} of ${inr(input.budget)})`);
    else warnings.push(`Over budget by ${inr(price.total - input.budget)}`);

    // Availability
    const fAvail = delay === 0 ? 1 : 0.7;
    reasons.push(
      delay === 0
        ? `Table ${c.slot.tableLabel} (${c.slot.capacity} seats) free at your requested time`
        : `Next free table is ${delay} min after your requested time`,
    );

    // Wait-time fit: delay plus how comfortably the meal fits the time available
    const slack = clamp01((input.minutes - delay - estMealMinutes) / input.minutes);
    const fWait = clamp01(0.5 * (1 - delay / SLOT_SEARCH_WINDOW_MIN) + 0.5 * (0.4 + slack));
    if (delay === 0 && slack >= 0.2) reasons.push("Shorter estimated wait");
    if (estMealMinutes <= input.minutes - delay) {
      reasons.push(`Meal estimated at ~${estMealMinutes} min of your ${input.minutes} min`);
    }

    // Food preference suitability
    const cuisineMatch =
      input.cuisines.length === 0 || r.cuisines.some((cu) => input.cuisines.includes(cu)) ? 1 : 0.3;
    const suitableShare = available.length ? eligible.length / available.length : 0;
    const fPref = clamp01(0.6 * cuisineMatch + 0.4 * suitableShare);
    if (input.cuisines.length > 0 && cuisineMatch === 1) {
      reasons.push(`Serves ${r.cuisines.filter((cu) => input.cuisines.includes(cu)).join(", ")}`);
    }
    if (input.prefs.dietType !== "ANY") {
      reasons.push(`${eligible.length} dishes match ${input.prefs.dietType.toLowerCase()} preference`);
    }
    if (input.prefs.allergies.length > 0 || input.prefs.otherAllergies?.length) {
      const unknown = available.filter((d) => assessDish(d, input.prefs).dataMissing).length;
      if (unknown > 0) warnings.push(`${unknown} dishes lack allergen data and were left out`);
    }

    // Rating
    const fRating = r.ratingCount === 0 ? 0.5 : clamp01((r.rating - 1) / 4);
    if (r.ratingCount === 0) warnings.push("No customer ratings yet");
    else if (r.rating >= 4.2) reasons.push(`Rated ${r.rating.toFixed(1)} by ${r.ratingCount} diners`);

    const breakdown: Record<Factor, number> = {
      budget: fBudget,
      availability: fAvail,
      wait: fWait,
      preference: fPref,
      rating: fRating,
    };
    const score = Math.round(
      (Object.keys(WEIGHTS) as Factor[]).reduce((s, k) => s + WEIGHTS[k] * breakdown[k], 0) * 100,
    );

    plans.push({
      restaurantId: r.id,
      name: r.name,
      area: r.area,
      score,
      breakdown,
      reasons,
      warnings,
      slot: c.slot,
      delayMinutes: delay,
      meal,
      ...price,
      estMealMinutes,
      restaurantDiningMinutes: r.diningMinutes,
      eligibleDishCount: eligible.length,
      walkInWait:
        r.walkInWaitMin != null && r.walkInWaitAt ? { minutes: r.walkInWaitMin, updatedAt: r.walkInWaitAt } : null,
    });
  }

  plans.sort((a, b) => b.score - a.score || a.total - b.total || a.name.localeCompare(b.name));
  return { plans, excluded };
}
