// FR-13 Dining Assistant: conversation handling that does not need the database.
// Detects the conversational act of a message (greeting, yes, no, "another option"...)
// and the search filters a diner has stated so far, so follow-ups keep their context.

export type DialogAct = "GREETING" | "THANKS" | "BYE" | "AFFIRM" | "DENY" | "ANOTHER" | "QUERY";

const ACT_RULES: [DialogAct, RegExp][] = [
  ["ANOTHER", /\b(another|other|different|else|more)\b.*\b(option|options|one|ones|place|places|restaurant|restaurants|suggestion|suggestions|choice)\b|^\s*(next|another( one)?|something else|any ?thing else|more)\s*[?!.]*\s*$/],
  ["GREETING", /^\s*(hi+|hello+|hey+|hiya|yo|namaste|good (morning|afternoon|evening))\b[\s!.,?]*(there|smartdine|assistant)?[\s!.,?]*$/],
  ["THANKS", /^\s*(thanks|thank you|thx|ty|great,? thanks|ok(ay)?,? thanks?)\b[\s!.,]*$/],
  ["BYE", /^\s*(bye|goodbye|see you|that'?s all)\b[\s!.,]*$/],
  ["AFFIRM", /^\s*(yes|yeah|yep|yup|sure|ok(ay)?|please|please do|go ahead|sounds good|do it|definitely|of course)\b[\s!.,]*(please)?[\s!.,]*$/],
  ["DENY", /^\s*(no|nope|nah|not really|no thanks|not that one|don'?t like (it|that))\b[\s!.,]*$/],
];

export function detectAct(message: string): DialogAct {
  const q = message.toLowerCase().trim();
  for (const [act, re] of ACT_RULES) if (re.test(q)) return act;
  return "QUERY";
}

export interface SearchFilters {
  budget?: number; // per person, INR
  cuisines: string[];
  areas: string[];
  veg?: boolean;
  partySize?: number;
}

export interface CatalogEntry {
  name: string;
  area: string;
  cuisines: string; // comma separated
  avgCostPerPerson: number;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Filters stated in one message, matched against the cuisines and areas that exist in the data. */
export function parseFilters(message: string, catalog: CatalogEntry[]): SearchFilters {
  const q = message.toLowerCase();
  const out: SearchFilters = { cuisines: [], areas: [] };

  const budget =
    /(?:under|below|within|less than|cheaper than|budget(?: of| is)?|max(?:imum)?|upto|up to|around|about)\s*(?:rs\.?|inr|₹)?\s*(\d{2,6})/.exec(q) ??
    /(?:rs\.?|inr|₹)\s*(\d{2,6})/.exec(q) ??
    /(\d{2,6})\s*(?:rs|rupees|inr)\b/.exec(q);
  if (budget) out.budget = Number(budget[1]);
  else if (/\b(cheap|cheaper|budget|affordable|inexpensive|low cost)\b/.test(q)) out.budget = 400;

  const cuisines = new Set(catalog.flatMap((r) => r.cuisines.split(",").map((c) => c.trim().toLowerCase())).filter(Boolean));
  for (const c of cuisines) if (new RegExp(`\\b${escapeRe(c)}\\b`).test(q)) out.cuisines.push(c);
  // Common synonyms that map onto data cuisines.
  if (/\b(fish|prawns?|crab|sea ?food)\b/.test(q) && cuisines.has("seafood") && !out.cuisines.includes("seafood")) out.cuisines.push("seafood");
  if (/\b(pizza|pasta)\b/.test(q) && cuisines.has("italian") && !out.cuisines.includes("italian")) out.cuisines.push("italian");
  if (/\b(coffee|dessert|cake)\b/.test(q) && cuisines.has("cafe") && !out.cuisines.includes("cafe")) out.cuisines.push("cafe");
  if (/\b(noodles?|fried rice|manchurian)\b/.test(q) && cuisines.has("chinese") && !out.cuisines.includes("chinese")) out.cuisines.push("chinese");

  const areas = new Set(catalog.map((r) => r.area.toLowerCase()));
  for (const a of areas) if (new RegExp(`\\b${escapeRe(a)}\\b`).test(q)) out.areas.push(a);

  if (/\b(non[- ]?veg|non[- ]?vegetarian|chicken|mutton|beef|meat)\b/.test(q)) out.veg = false;
  else if (/\b(veg|vegetarian|vegan|pure veg)\b/.test(q)) out.veg = true;

  const party = /(?:for|party of|table for)\s*(\d{1,2})\b(?!\s*(?:min|minutes|pm|am|:))|(\d{1,2})\s*(?:people|persons|guests|pax|of us)/.exec(q);
  if (party) out.partySize = Number(party[1] ?? party[2]);

  return out;
}

export function hasFilters(f: SearchFilters): boolean {
  return f.budget != null || f.cuisines.length > 0 || f.areas.length > 0 || f.veg != null || f.partySize != null;
}

/**
 * Filters across the conversation: the newest message wins per field, earlier messages fill gaps.
 * `messages` is oldest first. A message that states a new cuisine or area replaces the old one.
 */
export function mergeFilters(perMessage: SearchFilters[]): SearchFilters {
  const out: SearchFilters = { cuisines: [], areas: [] };
  for (const f of perMessage) {
    if (f.budget != null) out.budget = f.budget;
    if (f.cuisines.length) out.cuisines = f.cuisines;
    if (f.areas.length) out.areas = f.areas;
    if (f.veg != null) out.veg = f.veg;
    if (f.partySize != null) out.partySize = f.partySize;
  }
  return out;
}

/** Restaurants matching the filters, best first. Budget allows 10% headroom. */
export function matchCatalog<T extends CatalogEntry>(restaurants: T[], f: SearchFilters): T[] {
  return restaurants.filter((r) => {
    const cs = r.cuisines.toLowerCase();
    if (f.budget != null && r.avgCostPerPerson > f.budget * 1.1) return false;
    if (f.cuisines.length && !f.cuisines.some((c) => cs.includes(c))) return false;
    if (f.areas.length && !f.areas.includes(r.area.toLowerCase())) return false;
    return true;
  });
}

export function describeFilters(f: SearchFilters): string {
  const parts: string[] = [];
  if (f.cuisines.length) parts.push(`cuisine: ${f.cuisines.join(" or ")}`);
  if (f.areas.length) parts.push(`area: ${f.areas.join(" or ")}`);
  if (f.budget != null) parts.push(`budget about ₹${f.budget} per person`);
  if (f.veg === true) parts.push("vegetarian");
  if (f.veg === false) parts.push("non-veg ok");
  if (f.partySize != null) parts.push(`party of ${f.partySize}`);
  return parts.join(", ");
}
