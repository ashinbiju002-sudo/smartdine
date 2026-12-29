// Restaurant search against a throwaway PostgreSQL, with and without the pg_trgm extension.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { useTestDatabase } from "./support/db";

let prisma: typeof import("../src/lib/db").prisma;
let search: typeof import("../src/lib/services/search");

const PLACES = [
  { name: "Malabar Spice House", cuisines: "Kerala, Seafood", area: "Fort Kochi", dishes: ["Malabar Chicken Biryani", "Karimeen Pollichathu", "Palada Payasam", "Parotta"] },
  { name: "Green Leaf Veg Kitchen", cuisines: "South Indian", area: "Edappally", dishes: ["Masala Dosa", "Idli Sambar", "Filter Coffee"] },
  { name: "Tea Corner", cuisines: "Cafe", area: "Kakkanad", dishes: ["Masala Chai", "Plain Dosa"] },
  { name: "Trattoria Fort", cuisines: "Italian", area: "Fort Kochi", dishes: ["Margherita Pizza", "Penne Arrabbiata"], description: "100% wood fired" },
  { name: "Biryani Junction", cuisines: "North Indian", area: "Kaloor", dishes: ["Mutton Biryani", "Paneer Tikka"] },
];
const ids = new Map<string, string>();

/** Names of the matching restaurants, best first. */
async function find(q: string) {
  const names = new Map([...ids].map(([name, id]) => [id, name]));
  return [...(await search.searchRestaurants(q))].sort((a, b) => b[1] - a[1]).map(([id]) => names.get(id) ?? "unlisted");
}

beforeAll(async () => {
  await useTestDatabase("search");
  prisma = (await import("../src/lib/db")).prisma;
  search = await import("../src/lib/services/search");
  const owner = await prisma.user.create({ data: { email: "p@test.in", name: "P", role: "PARTNER", passwordHash: "x" } });
  for (const { dishes, ...p } of PLACES) {
    const r = await prisma.restaurant.create({ data: { ...p, ownerId: owner.id, status: "APPROVED", menuItems: { create: dishes.map((name) => ({ name, price: 100 })) } } });
    ids.set(p.name, r.id);
  }
  await prisma.menuItem.create({ data: { restaurantId: ids.get("Tea Corner")!, name: "Lobster Thermidor", price: 900, available: false } });
  await prisma.restaurant.create({ data: { ownerId: owner.id, name: "Biryani Hidden", area: "Kaloor", status: "PENDING", menuItems: { create: { name: "Biryani", price: 100 } } } });
});
afterAll(() => prisma.$disconnect());

describe("restaurant search", () => {
  it("puts a match in the name before a match on the menu, and never shows unlisted places", async () => {
    expect(await find("biryani")).toEqual(["Biryani Junction", "Malabar Spice House"]);
  });
  it("forgives misspellings", async () => {
    expect(await find("biriyani")).toEqual(["Biryani Junction", "Malabar Spice House"]);
    expect(await find("piza")).toEqual(["Trattoria Fort"]);
    expect(await find("porotta")).toEqual(["Malabar Spice House"]);
    expect(await find("edapally")).toEqual(["Green Leaf Veg Kitchen"]);
    expect(await find("italien")).toEqual(["Trattoria Fort"]);
  });
  it("ranks one dish with all the words above the words spread over the menu", async () => {
    expect(await find("Masala Dosa")).toEqual(["Green Leaf Veg Kitchen", "Tea Corner"]);
  });
  it("needs every meaningful word, across fields", async () => {
    expect(await find("biryani in fort kochi")).toEqual(["Malabar Spice House"]);
    expect(await find("pizza kaloor")).toEqual([]);
  });
  it("skips dishes that are off the menu, and finds nothing for nonsense or symbols", async () => {
    for (const q of ["lobster", "xyzzyq", "%", "_", "'; --", "   "]) expect(await find(q), q).toEqual([]);
    expect(await find("100%")).toEqual(["Trattoria Fort"]);
  });
  it("keeps filler words when there is nothing else, and limits the number of words", () => {
    expect(search.searchWords("Restaurants near the")).toEqual(["restaurants", "near", "the"]);
    expect(search.searchWords(Array.from({ length: 40 }, (_, i) => `w${i}`).join(" "))).toHaveLength(8);
  });
  it("still finds exact words when the extension is missing", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await prisma.$executeRawUnsafe("DROP EXTENSION pg_trgm");
    expect((await find("biryani")).sort()).toEqual(["Biryani Junction", "Malabar Spice House"]);
    expect(await find("masala dosa edappally")).toEqual(["Green Leaf Veg Kitchen"]);
    expect(await find("biriyani")).toEqual([]);
    expect(quiet).toHaveBeenCalled();
    quiet.mockRestore();
  });
});
