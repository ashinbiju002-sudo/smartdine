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
