// FR-13 Dining Assistant: deterministic intent detection used for controlled retrieval.

export type Intent =
  | "MENU"
  | "PRICE"
  | "HOURS"
  | "AVAILABILITY"
  | "BOOKINGS"
  | "DEALS"
  | "QUEUE"
  | "RECOMMEND"
  | "COMPARE"
  | "DIET";

const RULES: [Intent, RegExp][] = [
  ["MENU", /\b(menu|dish|dishes|serve|food|eat|items?)\b/],
  ["PRICE", /\b(price|prices|cost|costs|cheap|cheapest|expensive|budget|how much|rs|rupees)\b/],
  ["HOURS", /\b(open|opens|close|closes|closing|hours|timing|timings)\b/],
  ["AVAILABILITY", /\b(available|availability|free table|table|slot|slots|tonight|today|tomorrow)\b/],
  ["BOOKINGS", /\b(my booking|my bookings|my reservation|my reservations|booked|reservation|reservations)\b/],
  ["DEALS", /\b(deal|deals|offer|offers|discount|surplus)\b/],
  ["QUEUE", /\b(queue|waitlist|wait list|waiting|position|wait time)\b/],
  ["RECOMMEND", /\b(recommend|suggest|best|good|where should)\b/],
  ["COMPARE", /\b(compare|vs|versus|better|difference)\b/],
  ["DIET", /\b(veg|vegan|vegetarian|allerg\w*|gluten|nut|nuts|dairy|spicy)\b/],
];

export function detectIntents(question: string): Intent[] {
  const q = question.toLowerCase();
  const found = RULES.filter(([, re]) => re.test(q)).map(([i]) => i);
  return found.length ? found : ["RECOMMEND"];
}

/** Restaurants whose name (or a distinctive word of it) appears in the question. */
export function mentionedRestaurants<T extends { name: string }>(question: string, restaurants: T[]): T[] {
  const q = question.toLowerCase();
  const stop = new Set(["the", "and", "cafe", "kitchen", "restaurant", "house", "of"]);
  return restaurants.filter((r) => {
    const name = r.name.toLowerCase();
    if (q.includes(name)) return true;
    return name
      .split(/\s+/)
      .filter((w) => w.length > 3 && !stop.has(w))
      .some((w) => new RegExp(`\\b${w.replace(/[^a-z0-9]/g, "")}\\b`).test(q));
  });
}
