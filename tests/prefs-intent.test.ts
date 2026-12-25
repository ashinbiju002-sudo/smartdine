import { describe, expect, it } from "vitest";
import { parseFreeText } from "@/lib/logic/prefsParse";
import { detectIntents, mentionedRestaurants } from "@/lib/logic/intent";

describe("parseFreeText", () => {
  it("extracts budget, guests, diet, allergy and time", () => {
    const p = parseFreeText("Quick veg lunch for 4 under 1500, no peanuts, 45 minutes");
    expect(p.budget).toBe(1500);
    expect(p.guests).toBe(4);
    expect(p.dietType).toBe("VEGETARIAN");
    expect(p.allergies).toEqual(["peanut"]);
    expect(p.minutes).toBe(45);
  });
  it("does not read non-veg as vegetarian", () => {
    expect(parseFreeText("non-veg biryani please").dietType).toBeUndefined();
  });
  it("understands vegan, mild and allergy phrasing", () => {
    const p = parseFreeText("We are vegan, not spicy, allergic to cashews");
    expect(p.dietType).toBe("VEGAN");
    expect(p.spiceMax).toBe(1);
    expect(p.allergies).toContain("tree_nut");
  });
  it("captures disliked ingredients separately from allergies", () => {
    const p = parseFreeText("no onion and no prawns");
    expect(p.dislikes).toContain("onion");
    expect(p.allergies).toContain("shellfish");
  });
  it("does not confuse minutes with guests", () => {
    const p = parseFreeText("dinner for 45 minutes");
    expect(p.guests).toBeUndefined();
    expect(p.minutes).toBe(45);
  });
  it.each<[string, string[]]>([
    ["allergic to peanuts and shellfish", ["peanut", "shellfish"]],
    ["allergic to milk, eggs", ["dairy", "egg"]],
    ["allergic to kiwi, sesame seeds & soy for 4 people", ["soy", "sesame"]],
    ["allergic to nuts", ["peanut", "tree_nut"]],
    ["dinner for 2, nut allergy", ["peanut", "tree_nut"]],
    ["I have a peanut and egg allergy", ["peanut", "egg"]],
    ["no peanuts or eggs under 1500", ["peanut", "egg"]],
    ["no onion or peanuts", ["peanut"]],
    ["we can’t eat walnuts", ["tree_nut"]],
    ["dairy and gluten free lunch", ["dairy", "gluten"]],
    ["allergic to seafood", ["fish", "shellfish"]],
  ])("finds every allergen in: %s", (text, tags) => {
    expect(parseFreeText(text).allergies).toEqual(tags);
  });
  it.each<[string, string[]]>([
    ["no peanuts, fish curry for 2", ["peanut"]],
    ["no peanuts, seafood for 2", ["peanut"]],
    ["nut allergy, fish curry for 2", ["peanut", "tree_nut"]],
    ["nut allergy and fish curry", ["peanut", "tree_nut"]],
    ["fish curry, allergic to milk", ["dairy"]],
    ["no eggplant", []],
    ["coconut fish curry with egg", []],
    ["no allergies, cheese pizza", []],
  ])("does not turn wanted food into an allergy: %s", (text, tags) => {
    expect(parseFreeText(text).allergies).toEqual(tags);
  });
  it.each<[string, string[], string[]]>([
    ["allergic to mustard", ["mustard"], []],
    ["Veg dinner for 2, allergic to mustard and peanuts", ["mustard"], ["peanut"]],
    ["allergic to bell peppers and peanuts", ["bell peppers"], ["peanut"]],
    ["allergic to kiwi, sesame seeds & mustard for 4 people", ["kiwi", "mustard"], ["sesame"]],
    ["I have a severe mustard allergy", ["mustard"], []],
    ["dinner for 2, peanut and mustard allergy", ["mustard"], ["peanut"]],
    ["kiwi and egg allergy", ["kiwi"], ["egg"]],
    ["allergies: celery", ["celery"], []],
    ["allergic to mustard and want spicy food", ["mustard"], []],
    ["allergic to mustard, chicken biryani for 2", ["mustard"], []],
    ["no allergies, cheese pizza", [], []],
    ["I am allergic to milk", [], ["dairy"]],
    ["nut allergy and fish curry", [], ["peanut", "tree_nut"]],
    ["my wife has a food allergy", [], []],
    ["not allergic to anything", [], []],
    ["no onion, mustard fish curry", [], []],
  ])("reports allergies outside the app's list: %s", (text, other, known) => {
    const p = parseFreeText(text);
    expect(p.otherAllergies).toEqual(other);
    expect(p.allergies).toEqual(known);
  });
  it("does not search for seafood when the diner must avoid it", () => {
    expect(parseFreeText("allergic to seafood").cuisines).toEqual([]);
    expect(parseFreeText("seafood, no peanuts").cuisines).toEqual(["seafood"]);
  });
  it("returns nothing for empty text", () => {
    expect(parseFreeText("").notes).toEqual([]);
  });
});

describe("assistant intents", () => {
  it("detects multiple intents", () => {
    const i = detectIntents("What time does it open and is there a table tonight?");
    expect(i).toContain("HOURS");
    expect(i).toContain("AVAILABILITY");
  });
  it("defaults to recommendations", () => {
    expect(detectIntents("hello")).toEqual(["RECOMMEND"]);
  });
  it("finds restaurants by distinctive name words", () => {
    const rs = [{ name: "Malabar Spice House" }, { name: "Dragon Wok" }];
    expect(mentionedRestaurants("menu at malabar?", rs).map((r) => r.name)).toEqual(["Malabar Spice House"]);
  });
});
