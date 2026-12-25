// FR-08 AI Food Customization: assess dishes against diner preferences using
// restaurant-maintained ingredient data. Missing data is NEVER treated as safe.

export const ALLERGENS = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "egg",
  "soy",
  "fish",
  "shellfish",
  "sesame",
] as const;
export type Allergen = (typeof ALLERGENS)[number];

export const ALLERGEN_LABELS: Record<string, string> = {
  peanut: "Peanut",
  tree_nut: "Tree nuts",
  dairy: "Dairy",
  gluten: "Gluten",
  egg: "Egg",
  soy: "Soy",
  fish: "Fish",
  shellfish: "Shellfish",
  sesame: "Sesame",
};

export type DietType = "ANY" | "VEGETARIAN" | "VEGAN";
export type DishDiet = "VEGAN" | "VEGETARIAN" | "NON_VEG";

export interface DinerPrefs {
  dietType: DietType;
  spiceMax: number; // 0..4
  allergies: string[];
  /** Allergies outside ALLERGENS ("mustard"), in the diner's words. Restaurants do not tag these, so only names can be checked. */
  otherAllergies?: string[];
  dislikes: string[];
}

export interface IngredientLite {
  name: string;
  allergenTag: string | null;
  removable: boolean;
}

export interface DishLite {
  id: string;
  name: string;
  price: number;
  course: string;
  prepMinutes: number;
  dietType: string;
  spiceLevel: number;
  available: boolean;
  preorderable: boolean;
  ingredientsKnown: boolean;
  ingredients: IngredientLite[];
}

export type SuitabilityStatus = "SUITABLE" | "CAUTION" | "UNSUITABLE";

export interface Suitability {
  status: SuitabilityStatus;
  reasons: string[];
  allergenConflicts: string[];
  /** True when the restaurant has not provided ingredient data for this dish. */
  dataMissing: boolean;
}

export function splitList(value: string | null | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export const NO_PREFS: DinerPrefs = { dietType: "ANY", spiceMax: 4, allergies: [], dislikes: [] };

export function dietAllows(pref: DietType, dish: string): boolean {
  if (pref === "VEGAN") return dish === "VEGAN";
  if (pref === "VEGETARIAN") return dish === "VEGAN" || dish === "VEGETARIAN";
  return true;
}

const rank: Record<SuitabilityStatus, number> = { SUITABLE: 0, CAUTION: 1, UNSUITABLE: 2 };
function worse(a: SuitabilityStatus, b: SuitabilityStatus): SuitabilityStatus {
  return rank[a] >= rank[b] ? a : b;
}

/** "mangoes" and "mango" are the same food. */
function singular(word: string): string {
  return word.replace(/ies$/, "y").replace(/oes$/, "o").replace(/([^s])s$/, "$1");
}

/** Whether a dish or ingredient name mentions the food: "Mustard oil" or "mustard" for "mustard seeds". */
function mentions(name: string, food: string): boolean {
  const words = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter(Boolean).map(singular).join(" ");
  const n = words(name);
  const f = words(food).replace(/(?<=[a-z]) (?:seed|oil|powder|paste|sauce)$/, ""); // the form does not matter for an allergy
  return n !== "" && f !== "" && (n.includes(f) || ` ${f} `.includes(` ${n} `));
}

export function assessDish(dish: DishLite, prefs: DinerPrefs): Suitability {
  let status: SuitabilityStatus = "SUITABLE";
  const reasons: string[] = [];
  const allergenConflicts: string[] = [];
  const dataMissing = !dish.ingredientsKnown;

  if (!dietAllows(prefs.dietType, dish.dietType)) {
    status = "UNSUITABLE";
    reasons.push(prefs.dietType === "VEGAN" ? "Not vegan" : "Not vegetarian");
  }

  if (prefs.allergies.length > 0) {
    if (dataMissing) {
      status = worse(status, "CAUTION");
      reasons.push("Allergen data not provided by restaurant - not assumed safe");
    } else {
      for (const ing of dish.ingredients) {
        const tag = ing.allergenTag?.toLowerCase();
        if (tag && prefs.allergies.includes(tag) && !allergenConflicts.includes(tag)) {
          allergenConflicts.push(tag);
        }
      }
      if (allergenConflicts.length > 0) {
        status = "UNSUITABLE";
        reasons.push(
          `Contains ${allergenConflicts.map((a) => ALLERGEN_LABELS[a] ?? a).join(", ")}`,
        );
      }
    }
  }

  for (const food of prefs.otherAllergies ?? []) {
    if (mentions(dish.name, food) || dish.ingredients.some((i) => mentions(i.name, food))) {
      status = "UNSUITABLE";
      allergenConflicts.push(food);
      reasons.push(`Contains ${food}`);
    } else if (dataMissing) {
      status = worse(status, "CAUTION");
      reasons.push(`Ingredients not provided by restaurant - may contain ${food}`);
    }
  }

  if (dish.spiceLevel > prefs.spiceMax) {
    status = worse(status, "CAUTION");
    reasons.push("Spicier than your preference");
  }

  if (prefs.dislikes.length > 0) {
    if (dataMissing) {
      // Can't verify; informational only.
    } else {
      for (const dislike of prefs.dislikes) {
        const hit = dish.ingredients.find((i) => i.name.toLowerCase().includes(dislike));
        if (hit) {
          status = worse(status, "CAUTION");
          reasons.push(hit.removable ? `Contains ${hit.name} (can be removed)` : `Contains ${hit.name}`);
        }
      }
    }
  }

  return { status, reasons, allergenConflicts, dataMissing };
}

/**
 * Strict eligibility used by Autopilot and recommendations: the dish must be available
 * and fully suitable. A dish with missing allergen data is ineligible when the diner has allergies.
 */
export function isEligible(dish: DishLite, prefs: DinerPrefs): boolean {
  if (!dish.available) return false;
  return assessDish(dish, prefs).status === "SUITABLE";
}
