import { describe, expect, it } from "vitest";
import { assessDish, isEligible, type DinerPrefs, type DishLite } from "@/lib/logic/allergens";

const dish = (over: Partial<DishLite> = {}): DishLite => ({
  id: "x",
  name: "Lemon Rice",
  price: 120,
  course: "MAIN",
  prepMinutes: 8,
  dietType: "VEGAN",
  spiceLevel: 1,
  available: true,
  preorderable: true,
  ingredientsKnown: true,
  ingredients: [
    { name: "Rice", allergenTag: null, removable: false },
    { name: "Peanut", allergenTag: "peanut", removable: false },
    { name: "Onion", allergenTag: null, removable: true },
  ],
  ...over,
});
const prefs = (over: Partial<DinerPrefs> = {}): DinerPrefs => ({ dietType: "ANY", spiceMax: 4, allergies: [], dislikes: [], ...over });

describe("assessDish", () => {
  it("flags a known allergen conflict as unsuitable", () => {
    const s = assessDish(dish(), prefs({ allergies: ["peanut"] }));
    expect(s.status).toBe("UNSUITABLE");
    expect(s.allergenConflicts).toEqual(["peanut"]);
  });

  it("never treats missing ingredient data as safe for allergic diners", () => {
    const s = assessDish(dish({ ingredientsKnown: false, ingredients: [] }), prefs({ allergies: ["peanut"] }));
    expect(s.status).toBe("CAUTION");
    expect(s.dataMissing).toBe(true);
    expect(isEligible(dish({ ingredientsKnown: false, ingredients: [] }), prefs({ allergies: ["peanut"] }))).toBe(false);
  });

  it("reports missing data even when the diner has no allergies", () => {
    const s = assessDish(dish({ ingredientsKnown: false, ingredients: [] }), prefs());
    expect(s.status).toBe("SUITABLE");
    expect(s.dataMissing).toBe(true);
  });

  it("enforces vegetarian and vegan diets", () => {
    expect(assessDish(dish({ dietType: "NON_VEG" }), prefs({ dietType: "VEGETARIAN" })).status).toBe("UNSUITABLE");
    expect(assessDish(dish({ dietType: "VEGETARIAN" }), prefs({ dietType: "VEGAN" })).status).toBe("UNSUITABLE");
    expect(assessDish(dish({ dietType: "VEGAN" }), prefs({ dietType: "VEGETARIAN" })).status).toBe("SUITABLE");
  });

  it("cautions on spice and disliked ingredients, noting removable ones", () => {
    const s = assessDish(dish({ spiceLevel: 3 }), prefs({ spiceMax: 1, dislikes: ["onion"] }));
    expect(s.status).toBe("CAUTION");
    expect(s.reasons).toContain("Spicier than your preference");
    expect(s.reasons).toContain("Contains Onion (can be removed)");
  });

  it("treats unavailable dishes as ineligible", () => {
    expect(isEligible(dish({ available: false, ingredients: [] }), prefs())).toBe(false);
  });
});

describe("allergies outside the app's list", () => {
  const mustard = prefs({ otherAllergies: ["mustard seeds"] });
  it("rules out dishes that name the food", () => {
    const named = dish({ ingredients: [{ name: "Mustard oil", allergenTag: null, removable: true }] });
    expect(assessDish(named, prefs({ otherAllergies: ["mustard"] })).status).toBe("UNSUITABLE");
    expect(assessDish(dish({ name: "Mustard Fish Curry" }), mustard).status).toBe("UNSUITABLE");
  });
  it("never treats missing ingredient data as safe, and leaves other dishes alone", () => {
    expect(isEligible(dish({ ingredientsKnown: false, ingredients: [] }), mustard)).toBe(false);
    expect(isEligible(dish(), mustard)).toBe(true);
  });
});
