// Map pins and the directions endpoint against a throwaway PostgreSQL, with the route provider faked.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@prisma/client";
import { useTestDatabase } from "./support/db";

let ip = "10.0.0.1";
vi.mock("../src/lib/clientIp", () => ({ clientIp: async () => ip }));

let prisma: typeof import("../src/lib/db").prisma;
let setRestaurantLocation: typeof import("../src/lib/services/location").setRestaurantLocation;
let POST: typeof import("../src/app/api/directions/route").POST;
let owner: User, other: User, id: string;

const calls: { url: string; init: RequestInit }[] = [];
let answer: () => Response | Promise<Response>;
const good = () => Response.json({ features: [{ geometry: { coordinates: [[76.29, 9.98], [76.3, 9.99]] }, properties: { summary: { distance: 2100, duration: 420 } } }] });
const ask = (body: object, origin = "http://app.test") =>
  POST(new Request("http://app.test/api/directions", { method: "POST", headers: { origin, host: "app.test" }, body: JSON.stringify({ restaurantId: id, mode: "drive", from: { lat: 9.98, lng: 76.29 }, ...body }) }));

beforeAll(async () => {
  await useTestDatabase("map");
  prisma = (await import("../src/lib/db")).prisma;
  ({ setRestaurantLocation } = await import("../src/lib/services/location"));
  ({ POST } = await import("../src/app/api/directions/route"));
  const make = (n: number) => prisma.user.create({ data: { email: `p${n}@test.in`, name: `P ${n}`, role: "PARTNER", passwordHash: "x" } });
  [owner, other] = [await make(1), await make(2)];
  id = (await prisma.restaurant.create({ data: { ownerId: owner.id, name: "Place", area: "Fort Kochi", status: "APPROVED" } })).id;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => (calls.push({ url, init }), answer()));
});
beforeEach(async () => {
  calls.length = 0;
  answer = good;
  ip = `10.0.0.${Math.random()}`;
  process.env.ORS_API_KEY = "test-key";
  delete process.env.ORS_MINUTE_LIMIT;
  await prisma.rateLimit.deleteMany();
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await prisma.$disconnect();
});

const pin = () => prisma.restaurant.findUniqueOrThrow({ where: { id }, select: { latitude: true, longitude: true } });

describe("a partner's map pin", () => {
  it("is refused for someone else's restaurant, and when it is missing or outside India", async () => {
    expect((await setRestaurantLocation(other, id, 9.96, 76.24)).ok).toBe(false);
    for (const [a, b] of [[null, null], [9.96, null], [76.24, 9.96], [NaN, 76.24]] as const) expect((await setRestaurantLocation(owner, id, a, b)).ok).toBe(false);
    expect(await pin()).toEqual({ latitude: null, longitude: null });
  });
  it("is saved for the owner, and kept in step with the application", async () => {
    await prisma.partnerApplication.create({ data: { ownerId: owner.id, restaurantId: id, latitude: 10, longitude: 76 } });
    expect((await setRestaurantLocation(owner, id, 9.96512345, 76.2421)).ok).toBe(true);
    expect(await pin()).toEqual({ latitude: 9.965123, longitude: 76.2421 });
    expect(await prisma.partnerApplication.findUnique({ where: { ownerId: owner.id }, select: { latitude: true } })).toEqual({ latitude: 9.965123 });
  });
  it("cannot be half set or out of range in the database either", async () => {
    await expect(prisma.restaurant.update({ where: { id }, data: { latitude: null } })).rejects.toThrow();
    await expect(prisma.restaurant.update({ where: { id }, data: { latitude: 60 } })).rejects.toThrow();
  });
});

describe("directions endpoint", () => {
  it("routes to the stored pin and keeps the key on the server", async () => {
    const res = await ask({});
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text)).toMatchObject({ distanceM: 2100, durationS: 420, exact: true });
    expect(text).not.toContain("test-key");
    expect(calls[0].url).toBe("https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson");
    expect(JSON.parse(String(calls[0].init.body)).coordinates).toEqual([[76.29, 9.98], [76.2421, 9.965123]]);
  });
  it("refuses other sites, bad input, unlisted restaurants and very long trips without calling the provider", async () => {
    expect((await ask({}, "http://evil.test")).status).toBe(403);
    expect((await ask({ from: { lat: 51.5, lng: 0 } })).status).toBe(400);
    expect((await ask({ mode: "fly" })).status).toBe(400);
    expect((await ask({ from: { lat: 28.6, lng: 77.2 } })).status).toBe(422);
    await prisma.restaurant.update({ where: { id }, data: { status: "SUSPENDED" } });
    expect((await ask({})).status).toBe(404);
    await prisma.restaurant.update({ where: { id }, data: { status: "APPROVED" } });
    expect(calls).toHaveLength(0);
  });
  it("explains a missing key, no route, provider limits and outages", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const status = async (a: typeof answer) => ((answer = a), (await ask({})).status);
    expect(await status(() => new Response("", { status: 404 }))).toBe(422);
    expect(await status(() => new Response("", { status: 429 }))).toBe(429);
    expect(await status(() => new Response("", { status: 500 }))).toBe(502);
    expect(await status(() => Promise.reject(new Error("down")))).toBe(502);
    delete process.env.ORS_API_KEY;
    expect((await ask({})).status).toBe(503);
    quiet.mockRestore();
  });
  it("stops at the shared quota and at one visitor's limit", async () => {
    process.env.ORS_MINUTE_LIMIT = "2";
    expect([(await ask({})).status, (await ask({})).status, (await ask({})).status]).toEqual([200, 200, 429]);
    expect(calls).toHaveLength(2);
    process.env.ORS_MINUTE_LIMIT = "500";
    await prisma.rateLimit.deleteMany();
    const all = await Promise.all(Array.from({ length: 31 }, () => ask({})));
    expect(all.filter((r) => r.status === 429)).toHaveLength(1);
  });
});
