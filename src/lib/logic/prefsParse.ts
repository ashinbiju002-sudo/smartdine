// Deterministic free-text interpretation for Autopilot. Used on its own when AI is
// unavailable, and as a safety net that AI output is validated/merged against.

import type { DietType } from "./allergens";

export interface ParsedPrefs {
  budget?: number;
  guests?: number;
  minutes?: number;
  dietType?: DietType;
  spiceMax?: number;
  allergies: string[];
  dislikes: string[];
  cuisines: string[];
  notes: string[]; // human-readable list of what was understood
}

const ALLERGEN_WORDS: Record<string, string[]> = {
  peanut: ["peanut", "peanuts", "groundnut"],
  tree_nut: ["cashew", "cashews", "almond", "almonds", "tree nut", "tree nuts", "walnut", "pistachio"],
  dairy: ["dairy", "milk", "lactose", "paneer", "cheese", "ghee", "cream"],
  gluten: ["gluten", "wheat", "maida"],
  egg: ["egg", "eggs"],
  soy: ["soy", "soya"],
  fish: ["fish"],
  shellfish: ["shellfish", "prawn", "prawns", "shrimp", "crab", "lobster"],
  sesame: ["sesame", "til"],
};

export const KNOWN_CUISINES = [
  "kerala",
  "south indian",
  "north indian",
  "chinese",
  "italian",
  "continental",
  "seafood",
  "arabian",
  "cafe",
  "desserts",
];

function hasWord(text: string, word: string): boolean {
  return new RegExp(`(^|[^a-z])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`).test(text);
}

export function parseFreeText(input: string): ParsedPrefs {
  const text = ` ${input.toLowerCase().replace(/\s+/g, " ")} `;
  const out: ParsedPrefs = { allergies: [], dislikes: [], cuisines: [], notes: [] };
  if (!input.trim()) return out;

  // Diet
  if (hasWord(text, "vegan")) {
    out.dietType = "VEGAN";
    out.notes.push("Diet: vegan");
  } else if (/(^|[^-a-z])(veg|vegetarian|pure veg)([^a-z]|$)/.test(text) && !/non[- ]?veg/.test(text)) {
    out.dietType = "VEGETARIAN";
    out.notes.push("Diet: vegetarian");
  }

  // Spice
  if (/(not|no|less|low|without)[ -]spic|mild|kid[- ]?friendly/.test(text)) {
    out.spiceMax = 1;
    out.notes.push("Spice: mild");
  } else if (/very spicy|extra spicy|really spicy/.test(text)) {
    out.spiceMax = 4;
    out.notes.push("Spice: very spicy OK");
  } else if (hasWord(text, "spicy")) {
    out.spiceMax = 3;
    out.notes.push("Spice: spicy OK");
  }

  // Allergies: "allergic to X", "X allergy", "no X", "without X", "X-free"
  for (const [tag, words] of Object.entries(ALLERGEN_WORDS)) {
    for (const w of words) {
      const allergyContext = new RegExp(
        `(allerg\\w* (to )?(\\w+ )?${w}|${w} allerg|(no|without|avoid) ${w}|${w}[- ]free)`,
      );
      if (allergyContext.test(text)) {
        if (!out.allergies.includes(tag)) {
          out.allergies.push(tag);
          out.notes.push(`Avoid allergen: ${tag.replace("_", " ")}`);
        }
        break;
      }
    }
  }

  // Dislikes: "no onion", "don't like mushroom", "hate X" (non-allergen words)
  const dislikeRe = /(?:no|without|don'?t like|dislike|hate)\s+([a-z]+)/g;
  const allergenWordSet = new Set(Object.values(ALLERGEN_WORDS).flat());
  let m: RegExpExecArray | null;
  while ((m = dislikeRe.exec(text))) {
    const word = m[1];
    if (["spicy", "spice", "more", "longer", "than", "time", "rush", "wait"].includes(word)) continue;
    if (allergenWordSet.has(word)) continue;
    const singular = word.endsWith("s") ? word.slice(0, -1) : word;
    if (!out.dislikes.includes(singular)) {
      out.dislikes.push(singular);
      out.notes.push(`Dislikes: ${singular}`);
    }
  }

  // Cuisines
  for (const c of KNOWN_CUISINES) {
    if (text.includes(c) && !out.cuisines.includes(c)) {
      out.cuisines.push(c);
      out.notes.push(`Cuisine: ${c}`);
    }
  }

  // Budget: "under 2000", "budget 1500", "rs 1200", "₹1200", "1500 rupees"
  const budget =
    /(?:under|below|within|budget(?: of| is)?|max(?:imum)?|upto|up to)\s*(?:rs\.?|inr|₹)?\s*(\d{3,6})/.exec(text) ??
    /(?:rs\.?|inr|₹)\s*(\d{3,6})/.exec(text) ??
    /(\d{3,6})\s*(?:rs|rupees|inr)/.exec(text);
  if (budget) {
    out.budget = Number(budget[1]);
    out.notes.push(`Budget: ₹${out.budget.toLocaleString("en-IN")}`);
  }

  // Guests
  const guests =
    /(?:for|party of|table for|we are|group of)\s+(\d{1,2})(?!\d|\s*(?:min|hour|hr|rs|rupees))/.exec(text) ??
    /(\d{1,2})\s*(?:people|persons|guests|pax|of us|friends)/.exec(text);
  if (guests) {
    out.guests = Number(guests[1]);
    out.notes.push(`Guests: ${out.guests}`);
  } else if (/(couple|date night|two of us)/.test(text)) {
    out.guests = 2;
    out.notes.push("Guests: 2");
  }

  // Time available
  const mins = /(\d{2,3})\s*(?:min|mins|minutes)/.exec(text);
  const hours = /(\d(?:\.\d)?)\s*(?:hour|hours|hr|hrs)/.exec(text);
  if (mins) out.minutes = Number(mins[1]);
  else if (hours) out.minutes = Math.round(Number(hours[1]) * 60);
  else if (/(an|one) hour/.test(text)) out.minutes = 60;
  else if (/(quick|in a hurry|lunch break|fast)/.test(text)) out.minutes = 45;
  if (out.minutes) out.notes.push(`Time available: ${out.minutes} min`);

  return out;
}
