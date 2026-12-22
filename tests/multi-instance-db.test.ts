// Guarantees that must hold when several server instances share one PostgreSQL database (Vercel).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Restaurant, User } from "@prisma/client";
import { useTestDatabase } from "./support/db";

process.env.QR_SECRET = "test-secret-".repeat(4);
process.env.RAZORPAY_KEY_ID = "";
process.env.RAZORPAY_KEY_SECRET = "";
process.env.SMTP_HOST = "";

// Each load has its own Prisma client and its own in-process queue, like a separate server instance.
async function instance() {
  vi.resetModules();
  delete (globalThis as { prisma?: unknown }).prisma;
  return {
    prisma: (await import("../src/lib/db")).prisma,
    res: await import("../src/lib/services/reservations"),
    orders: await import("../src/lib/services/orders"),
    queue: await import("../src/lib/services/queue"),
    limit: await import("../src/lib/rateLimit"),
  };
}
type Instance = Awaited<ReturnType<typeof instance>>;

let a: Instance, b: Instance;
let owner: User;
let n = 0;
const MIN = 60_000;
const at = (days: number, plusMin = 0) => new Date(Math.ceil(Date.now() / (30 * MIN)) * 30 * MIN + days * 24 * 60 * MIN + plusMin * MIN);
const user = (role = "CUSTOMER") => a.prisma.user.create({ data: { email: `m${++n}@test`, role, name: `M ${n}`, passwordHash: "x" } });
async function restaurant(tables = 1): Promise<Restaurant & { tables: { id: string }[] }> {
  return a.prisma.restaurant.create({
    data: {
      ownerId: owner.id, name: `R${++n}`, area: "Kochi", status: "APPROVED", openTime: "00:00", closeTime: "23:59", diningMinutes: 60, cancelCutoffMin: 0,
      tables: { create: Array.from({ length: tables }, (_, i) => ({ label: `T${i + 1}`, capacity: 4 })) },
    },
    include: { tables: true },
  });
}
/** 12:00 local, so the booking never crosses the closing time. */
function noon(days: number): Date {
  const d = at(days);
  d.setHours(12, 0, 0, 0);
  return d;
}

beforeAll(async () => {
  await useTestDatabase("multi");
  a = await instance();
  b = await instance();
  expect(a.prisma).not.toBe(b.prisma);
  owner = await user("PARTNER");
}, 60_000);
afterAll(async () => {
  await a?.prisma.$disconnect();
  await b?.prisma.$disconnect();
});

describe("several server instances", () => {
  it("give one table to exactly one of many simultaneous diners", async () => {
    const r = await restaurant();
    const diners = await Promise.all(Array.from({ length: 10 }, () => user()));
    const results = await Promise.all(diners.map((d, i) => (i % 2 ? a : b).res.createReservation({ customerId: d.id, restaurantId: r.id, startAt: noon(2), partySize: 2 })));
    expect(results.filter((x) => x.ok)).toHaveLength(1);
    expect(await a.prisma.reservation.count({ where: { restaurantId: r.id } })).toBe(1);
  }, 30_000);

  it("stop one diner booking two restaurants for the same time", async () => {
    const [r1, r2] = [await restaurant(), await restaurant()];
    const d = await user();
    const results = await Promise.all([
      a.res.createReservation({ customerId: d.id, restaurantId: r1.id, startAt: noon(3), partySize: 2 }),
      b.res.createReservation({ customerId: d.id, restaurantId: r2.id, startAt: noon(3), partySize: 2 }),
    ]);
    expect(results.filter((x) => x.ok)).toHaveLength(1);
  });

  it("place a double-tapped pre-order once, and queue a diner once", async () => {
    const r = await restaurant();
    const d = await user();
    const dish = await a.prisma.menuItem.create({ data: { restaurantId: r.id, name: "Appam", price: 100 } });
    const res = await a.prisma.reservation.create({ data: { customerId: d.id, restaurantId: r.id, tableId: r.tables[0].id, partySize: 2, startAt: noon(4), endAt: new Date(noon(4).getTime() + 60 * MIN) } });
    const lines = [{ menuItemId: dish.id, quantity: 1 }];
    const orders = await Promise.all([a, b, a, b].map((x) => x.orders.createPreorder(res.id, d.id, lines, null)));
    expect(orders.filter((x) => x.ok)).toHaveLength(1);
    const queued = await Promise.all([a, b, a, b].map((x) => x.queue.joinQueue(d.id, r.id, 2, null)));
    expect(queued.filter((x) => x.ok)).toHaveLength(1);
  });

  it("never leave a live pre-order on a booking cancelled at the same moment", async () => {
    const r = await restaurant();
    const d = await user();
    const dish = await a.prisma.menuItem.create({ data: { restaurantId: r.id, name: "Appam", price: 100 } });
    for (let day = 5; day < 10; day++) {
      const res = await a.prisma.reservation.create({ data: { customerId: d.id, restaurantId: r.id, tableId: r.tables[0].id, partySize: 2, startAt: noon(day), endAt: new Date(noon(day).getTime() + 60 * MIN) } });
      await Promise.all([a.orders.createPreorder(res.id, d.id, [{ menuItemId: dish.id, quantity: 1 }], null), b.res.cancelReservation(res.id, d)]);
      expect(await a.prisma.order.count({ where: { reservationId: res.id, status: { not: "CANCELLED" } } })).toBe(0);
    }
  }, 30_000);

  it("count a burst of attempts exactly, and start again after the window", async () => {
    const now = Date.now();
    const tries = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? a : b).limit.recordAttempt("login:email:x", 5, 60_000, now)));
    expect(tries.filter((t) => !t.limited)).toHaveLength(5);
    expect((await a.limit.isLimited("login:email:x", 5, now)).limited).toBe(true);
    expect((await a.limit.isLimited("login:email:x", 5, now + 61_000)).limited).toBe(false);
    expect((await b.limit.recordAttempt("login:email:x", 5, 60_000, now + 61_000)).limited).toBe(false);
    expect((await a.prisma.rateLimit.findMany()).every((r) => /^[0-9a-f]{64}$/.test(r.key))).toBe(true);
  });
});

describe("the database itself", () => {
  it("refuses overlapping active bookings but allows back-to-back and cancelled ones", async () => {
    const r = await restaurant();
    const d = await user();
    const make = (startMin: number, status = "CONFIRMED") => {
      const startAt = new Date(noon(12).getTime() + startMin * MIN);
      return a.prisma.reservation.create({ data: { customerId: d.id, restaurantId: r.id, tableId: r.tables[0].id, partySize: 2, status, startAt, endAt: new Date(startAt.getTime() + 60 * MIN) } });
    };
    await make(0);
    await make(60);
    await make(30, "CANCELLED");
    await expect(make(30)).rejects.toThrow(/Reservation_no_table_overlap|23P01/);
  });

  it("has row level security on every table", async () => {
    const open = await a.prisma.$queryRaw<{ relname: string }[]>`SELECT relname::text FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND NOT relrowsecurity`;
    expect(open).toEqual([]);
  });
});
