import { describe, expect, it } from "vitest";
import { detectAct, matchCatalog, mergeFilters, parseFilters } from "@/lib/logic/conversation";

const catalog = [
  { name: "Malabar Spice House", area: "Kakkanad", cuisines: "Kerala, South Indian, Seafood", avgCostPerPerson: 450 },
  { name: "Coastal Catch", area: "Fort Kochi", cuisines: "Seafood, Kerala", avgCostPerPerson: 750 },
  { name: "Green Leaf Veg Kitchen", area: "Edappally", cuisines: "South Indian, Kerala", avgCostPerPerson: 220 },
  { name: "Dragon Wok", area: "MG Road", cuisines: "Chinese", avgCostPerPerson: 400 },
  { name: "Trattoria Fort", area: "Fort Kochi", cuisines: "Italian, Continental", avgCostPerPerson: 850 },
];

describe("detectAct", () => {
  it("recognises greetings, thanks and goodbyes", () => {
    expect(detectAct("hi")).toBe("GREETING");
    expect(detectAct("Hello there!")).toBe("GREETING");
    expect(detectAct("good evening")).toBe("GREETING");
    expect(detectAct("thanks!")).toBe("THANKS");
    expect(detectAct("bye")).toBe("BYE");
  });
  it("recognises yes, no and another option", () => {
    expect(detectAct("yes")).toBe("AFFIRM");
    expect(detectAct("Sure, please")).toBe("AFFIRM");
    expect(detectAct("no")).toBe("DENY");
    expect(detectAct("show me another option")).toBe("ANOTHER");
    expect(detectAct("any other restaurants?")).toBe("ANOTHER");
    expect(detectAct("something else")).toBe("ANOTHER");
  });
  it("treats real questions as queries", () => {
    expect(detectAct("hi, is there a table for 4 tonight?")).toBe("QUERY");
    expect(detectAct("no onion dishes at Dragon Wok?")).toBe("QUERY");
  });
});

describe("parseFilters", () => {
  it("reads budget, cuisine, area, diet and party size from data values", () => {
    const f = parseFilters("Veg Kerala food in Edappally under 300 for 4 people", catalog);
    expect(f.budget).toBe(300);
    expect(f.cuisines).toEqual(["kerala"]);
    expect(f.areas).toEqual(["edappally"]);
    expect(f.veg).toBe(true);
    expect(f.partySize).toBe(4);
  });
  it("maps dish words to cuisines and reads ₹ amounts", () => {
    const f = parseFilters("pizza for ₹900", catalog);
    expect(f.cuisines).toContain("italian");
    expect(f.budget).toBe(900);
  });
  it("does not read non-veg as veg", () => {
    expect(parseFilters("non-veg please", catalog).veg).toBe(false);
  });
});

describe("mergeFilters and matchCatalog", () => {
  it("keeps earlier filters and lets newer ones override", () => {
    const f = mergeFilters([parseFilters("seafood under 800", catalog), parseFilters("in Fort Kochi", catalog)]);
    expect(f.cuisines).toEqual(["seafood"]);
    expect(f.areas).toEqual(["fort kochi"]);
    expect(matchCatalog(catalog, f).map((r) => r.name)).toEqual(["Coastal Catch"]);
  });
  it("filters by budget", () => {
    expect(matchCatalog(catalog, { budget: 400, cuisines: [], areas: [] }).map((r) => r.name)).toEqual([
      "Green Leaf Veg Kitchen",
      "Dragon Wok",
    ]);
  });
});
