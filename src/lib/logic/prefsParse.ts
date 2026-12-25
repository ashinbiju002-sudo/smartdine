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
  /** Foods named as an allergy that are not one of the app's allergens, e.g. "mustard". */
  otherAllergies: string[];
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

/** Everyday words that stand for more than one allergen. */
const ALLERGEN_GROUPS: Record<string, string[]> = { nut: ["peanut", "tree_nut"], seafood: ["fish", "shellfish"] };
const ALLERGEN_TERMS: [string, string[]][] = [
  ...Object.entries(ALLERGEN_WORDS).flatMap(([tag, words]) => words.map((w): [string, string[]] => [w, [tag]])),
  ...Object.entries(ALLERGEN_GROUPS),
];
const FILLER = /^(?:(?:to|any|all|the|also|both|raw|some|no|kinds? of|types? of)\s+)+/;
const LIST_BREAK = /\s*(,|&|\/|\+|\b(?:and|or|nor)\b)\s*/;
/** What may follow the last food of a list: "no peanuts or eggs for 4 people". */
const AFTER_FOOD = /^(?:$|(?:for|under|at|in|on|by|with|around|please|thanks|today|tomorrow|tonight|budget|dish(?:es)?|products?|items?|food|seeds?|oil)\b)/;

/** Words that end a food name or are not a food: "allergic to mustard for 4", "severe allergy". */
const NOT_FOOD = new Set(
  ("a an the i we my our am is are was be been have has had having with got get no not any some all other also both only just very really so " +
    "to of or and but for from under at in on by around near please thanks today tomorrow tonight now budget max " +
    "friendly aware safe severe serious mild bad strong slight known food foods nut-free special dietary allergy allergies allergic allergen allergens " +
    "anything nothing none something everything it them that this these those which who he she they his her their you your " +
    "want wants need needs love loves like likes prefer looking find book table time quick spicy spice veg vegetarian vegan non-veg halal jain " +
    "breakfast brunch lunch dinner meal supper drinks birthday anniversary date party family group " +
    "people persons guests pax friends friend wife husband partner son daughter kid kids child children mother father mom mum dad one two three four")
    .split(" "),
);
const foodWord = (w: string) => /^[a-z][a-z-]*$/.test(w) && !NOT_FOOD.has(w);

/** The unlisted food a phrase starts with (up to 3 words), and whether anything follows it. */
function leadingFood(item: string): { food: string; rest: boolean } | null {
  const words = item.trim().replace(FILLER, "").split(" ");
  let n = 0;
  while (n < 3 && n < words.length && foodWord(words[n])) n++;
  return n ? { food: words.slice(0, n).join(" "), rest: n < words.length } : null;
}

/** The unlisted food a phrase ends with (up to 2 words), and whether anything comes before it. */
function trailingFood(item: string): { food: string; rest: boolean } | null {
  const words = item.trim().split(" ");
  let n = 0;
  while (n < 2 && n < words.length && foodWord(words[words.length - 1 - n])) n++;
  return n ? { food: words.slice(-n).join(" "), rest: n < words.length } : null;
}

/** The allergens a list item starts with, and what follows them. */
function leadingAllergen(item: string): { tags: string[]; rest: string } | null {
  const s = item.trim().replace(FILLER, "");
  for (const [word, tags] of ALLERGEN_TERMS) {
    const m = new RegExp(`^${word}(?:s|es)?(?![a-z])`).exec(s);
    if (m) return { tags, rest: s.slice(m[0].length).trim() };
  }
  return null;
}

/** The allergens a list item ends with, and what comes before them. */
function trailingAllergen(item: string): { tags: string[]; before: string } | null {
  const s = item.trim();
  for (const [word, tags] of ALLERGEN_TERMS) {
    const m = new RegExp(`(?:^|[^a-z])(${word}(?:s|es)?)$`).exec(s);
    if (m) return { tags, before: s.slice(0, s.length - m[1].length).trim() };
  }
  return null;
}

/**
 * Allergens named anywhere in a list: "allergic to peanuts, milk and eggs", "nut and egg allergy",
 * "no peanuts or eggs", "dairy and gluten free". When a phrase is unclear it errs towards avoiding the food.
 * Foods outside the app's allergens are collected in `other`, but only after a clear "allergic to" or before "allergy".
 */
function findAllergens(text: string): { found: Set<string>; other: Set<string> } {
  const found = new Set<string>();
  const other = new Set<string>();
  const add = (tags: string[]) => tags.forEach((t) => found.add(t));

  // The foods come after the trigger.
  const forward = (start: number, allergy: boolean, named = false) => {
    const parts = text.slice(start).split(/[.;!?]|\bbut\b/)[0].split(LIST_BREAK); // item, separator, item, ...
    for (let i = 0; i < parts.length; i += 2) {
      const item = parts[i].trim();
      if (!item) continue;
      const comma = i > 0 && parts[i - 1] === ",";
      const hit = leadingAllergen(item);
      if (!hit) {
        // After a comma only a single word still reads as part of the list, not a dish the diner wants.
        const unlisted = named ? leadingFood(item) : null;
        if (unlisted && !(comma && unlisted.food.includes(" "))) {
          other.add(unlisted.food);
          if (unlisted.rest) return;
          continue;
        }
        // Step over one unknown food ("kiwi and peanuts"); anything longer has left the list.
        if (item.includes(" ") || (!allergy && parts[i + 1] === ",")) return;
        continue;
      }
      // After "no peanuts, " a dish may follow that the diner does want: "fish curry", "seafood for 2".
      if (!allergy && i > 0 && (!AFTER_FOOD.test(hit.rest) || (comma && hit.tags === ALLERGEN_GROUPS.seafood))) return;
      add(hit.tags);
      if (hit.rest && !allergy) return;
    }
  };
  for (const m of text.matchAll(/\ballerg(?:ic|y|ies)\b\s*(?:(?:to|:|-|are|is|includes?)\s*|(?=[a-z])(?!(?:and|or|but|for|please)\b))/g)) forward(m.index + m[0].length, true, /(?:to|:|-|are|is|includes?)\s*$/.test(m[0]));
  for (const m of text.matchAll(/\b(?:no|without|avoid|can'?t (?:eat|have)|cannot (?:eat|have))\s+/g)) forward(m.index + m[0].length, false);

  // The foods come before the trigger.
  for (const m of text.matchAll(/[- ](?:allerg(?:ic|y|ies)|free)\b/g)) {
    const parts = text.slice(0, m.index).split(/[.;!?]|\bbut\b/).at(-1)!.split(LIST_BREAK);
    for (let i = parts.length - 1; i >= 0; i -= 2) {
      const hit = trailingAllergen(parts[i]);
      const last = i === parts.length - 1;
      if (!hit) {
        const unlisted = /allerg(?:y|ies)$/.test(m[0]) ? trailingFood(parts[i]) : null;
        // Earlier items count only as a single word joined by "and": "kiwi and mustard allergy".
        if (!unlisted || (!last && (unlisted.food.includes(" ") || parts[i + 1] === ","))) break;
        other.add(unlisted.food);
        if (unlisted.rest) break;
        continue;
      }
      // Earlier items must be the food alone or open the list ("I have a peanut and egg allergy").
      if (!last && hit.before && !/(?:^|\s)(?:a|an|have|has|with|got|severe)$/.test(hit.before)) break;
      add(hit.tags);
      if (hit.before) break;
    }
  }
  return { found, other };
}

function hasWord(text: string, word: string): boolean {
  return new RegExp(`(^|[^a-z])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`).test(text);
}

export function parseFreeText(input: string): ParsedPrefs {
  const text = ` ${input.toLowerCase().replace(/\u2019/g, "'").replace(/\s+/g, " ")} `;
  const out: ParsedPrefs = { allergies: [], otherAllergies: [], dislikes: [], cuisines: [], notes: [] };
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

  // Allergies
  const { found: allergens, other } = findAllergens(text);
  for (const tag of Object.keys(ALLERGEN_WORDS)) {
    if (!allergens.has(tag)) continue;
    out.allergies.push(tag);
    out.notes.push(`Avoid allergen: ${tag.replace("_", " ")}`);
  }

  for (const food of other) {
    out.otherAllergies.push(food);
    out.notes.push(`Avoid (allergy): ${food}`);
  }

  // Dislikes: "no onion", "don't like mushroom", "hate X" (non-allergen words)
  const dislikeRe = /(?:no|without|don'?t like|dislike|hate)\s+([a-z]+)/g;
  const allergenWordSet = new Set(ALLERGEN_TERMS.map(([w]) => w));
  let m: RegExpExecArray | null;
  while ((m = dislikeRe.exec(text))) {
    const word = m[1];
    if (["spicy", "spice", "more", "longer", "than", "time", "rush", "wait"].includes(word)) continue;
    const singular = word.endsWith("s") ? word.slice(0, -1) : word;
    if (allergenWordSet.has(word) || allergenWordSet.has(singular)) continue;
    if (!out.dislikes.includes(singular)) {
      out.dislikes.push(singular);
      out.notes.push(`Dislikes: ${singular}`);
    }
  }

  // Cuisines
  for (const c of KNOWN_CUISINES) {
    if (c === "seafood" && allergens.has("fish") && allergens.has("shellfish")) continue; // named to avoid it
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
