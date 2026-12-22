// Regressions found in the December 2026 QA pass. Real services on a throwaway SQLite database.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Restaurant, User } from "@prisma/client";
import { combineDateTime } from "../src/lib/logic/time";

const dir = mkdtempSync(path.join(tmpdir(), "smartdine-qa-"));
const url = `file:${path.join(dir, "test.db").replaceAll("\\", "/")}`;
process.env.DATABASE_URL = url;
process.env.QR_SECRET = "test-secret-".repeat(4);
process.env.SMTP_HOST = "";

// The gateway is replaced: no test may reach Razorpay.
const gw = vi.hoisted(() => ({ n: 0, status: "captured", orderPayments: [] as { id: string; order_id: string; amount: number; currency: string; status: string }[], orderId: "", amount: 0 }));
vi.mock("../src/lib/razorpay", () => ({
  razorpayKeyId: () => "rzp_test_x",
  razorpayMode: () => "TEST",
  toPaise: (n: number) => n * 100,
  createOrder: async (amount: number) => ({ id: `order_${++gw.n}`, amount: amount * 100, currency: "INR", status: "created" }),
  fetchPayment: async (id: string) => ({ id, order_id: gw.orderId, amount: gw.amount, currency: "INR", status: gw.status }),
  fetchOrderPayments: async (orderId: string) => gw.orderPayments.filter((p) => p.order_id === orderId),
  capturePayment: async (id: string) => ({ id, order_id: gw.orderId, amount: gw.amount, currency: "INR", status: "captured" }),
  refundPayment: async () => ({ id: "rfnd_1" }),
  verifyCheckoutSignature: () => true,
}));

let prisma: typeof import("../src/lib/db").prisma;
let svc: typeof import("../src/lib/services/reservations") &
  typeof import("../src/lib/services/orders") &
  typeof import("../src/lib/services/queue") &
  typeof import("../src/lib/services/recovery") &
  typeof import("../src/lib/services/deals") &
  typeof import("../src/lib/services/groups") &
  typeof import("../src/lib/services/payments");
let owner: User, diner: User;
let rest: Restaurant, other: Restaurant;
let tableId: string, dishId: string;
let seq = 0;

const MIN = 60_000;
const newUser = (role = "CUSTOMER") => prisma.user.create({ data: { email: `u${++seq}@test`, role, name: `User ${seq}`, passwordHash: "x" } });
const booking = (user: User, offsetMin: number, extra: Record<string, unknown> = {}) => {
  const startAt = new Date(Math.ceil((Date.now() + offsetMin * MIN) / (30 * MIN)) * 30 * MIN);
  return prisma.reservation.create({
    data: { customerId: user.id, restaurantId: rest.id, tableId, partySize: 2, startAt, endAt: new Date(startAt.getTime() + 60 * MIN), ...extra },
  });
};
const settled = async <T>(jobs: Promise<T>[]) => {
  const r = await Promise.allSettled(jobs);
  return { crashed: r.filter((x) => x.status === "rejected").map((x) => String((x as PromiseRejectedResult).reason).slice(0, 200)), values: r.flatMap((x) => (x.status === "fulfilled" ? [x.value] : [])) };
};

beforeAll(async () => {
  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "db", "push", "--skip-generate"], { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
  prisma = (await import("../src/lib/db")).prisma;
  svc = {
    ...(await import("../src/lib/services/reservations")),
    ...(await import("../src/lib/services/orders")),
    ...(await import("../src/lib/services/queue")),
    ...(await import("../src/lib/services/recovery")),
    ...(await import("../src/lib/services/deals")),
    ...(await import("../src/lib/services/groups")),
    ...(await import("../src/lib/services/payments")),
  };
  owner = await newUser("PARTNER");
  const make = (name: string) => prisma.restaurant.create({ data: { ownerId: owner.id, name, area: "Kochi", status: "APPROVED", openTime: "00:00", closeTime: "23:59", slotMinutes: 30, diningMinutes: 60, cancelCutoffMin: 0 } });
  rest = await make("Mine");
  other = await make("Other");
  tableId = (await prisma.restaurantTable.create({ data: { restaurantId: rest.id, label: "T1", capacity: 4 } })).id;
  dishId = (await prisma.menuItem.create({ data: { restaurantId: rest.id, name: "Appam", price: 100 } })).id;
}, 60_000);
beforeEach(async () => {
  diner = await newUser();
});
afterAll(async () => {
  await prisma?.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

describe("dates", () => {
  it("rejects calendar dates that do not exist instead of rolling into the next month", () => {
    expect(combineDateTime("2026-02-31", "19:00")).toBeNull();
    expect(combineDateTime("2026-13-01", "19:00")).toBeNull();
    expect(combineDateTime("2028-02-29", "19:00")).not.toBeNull();
  });
});

describe("pre-orders", () => {
  it("move with the booking when its time changes", async () => {
    const res = await booking(diner, 24 * 60);
    const o = await svc.createPreorder(res.id, diner.id, [{ menuItemId: dishId, quantity: 1 }], null);
    expect(o.ok).toBe(true);
    const before = await prisma.servingTask.findFirstOrThrow({ where: { order: { reservationId: res.id } } });
    const to = new Date(res.startAt);
    to.setDate(to.getDate() + 1);
    to.setHours(13, 0, 0, 0);
    const r = await svc.modifyReservation(res.id, diner, to, 2);
    expect(r.ok).toBe(true);
    const after = await prisma.servingTask.findFirstOrThrow({ where: { id: before.id } });
    const shift = to.getTime() - res.startAt.getTime();
    expect(after.targetServeAt.getTime() - before.targetServeAt.getTime()).toBe(shift);
    expect(after.suggestedStartAt.getTime() - before.suggestedStartAt.getTime()).toBe(shift);
    const order = await prisma.order.findFirstOrThrow({ where: { reservationId: res.id } });
    expect(order.targetServeAt!.getTime()).toBeGreaterThanOrEqual(to.getTime());
  });

  it("are created once when the form is submitted several times at once", async () => {
    const res = await booking(diner, 48 * 60);
    const r = await settled(Array.from({ length: 5 }, () => svc.createPreorder(res.id, diner.id, [{ menuItemId: dishId, quantity: 1 }], null)));
    expect(r.crashed).toEqual([]);
    expect(await prisma.order.count({ where: { reservationId: res.id } })).toBe(1);
  });

  it("advance one kitchen step when two staff tap together", async () => {
    const res = await booking(diner, 72 * 60);
    await svc.createPreorder(res.id, diner.id, [{ menuItemId: dishId, quantity: 1 }], null);
    const task = await prisma.servingTask.findFirstOrThrow({ where: { order: { reservationId: res.id } } });
    const r = await settled([1, 2, 3].map(() => svc.updateServingTask(task.id, rest.id, { type: "advance" })));
    expect(r.crashed).toEqual([]);
    expect(r.values.filter((v) => v.ok)).toHaveLength(1);
    expect((await prisma.servingTask.findUniqueOrThrow({ where: { id: task.id } })).status).toBe("PREPARING");
  });
});

describe("groups", () => {
  it("place one combined order on a double submit", async () => {
    const res = await booking(diner, 96 * 60);
    const code = await svc.createGroup(diner, rest.id, "Dinner");
    if (!code.ok) throw new Error(code.error);
    await svc.saveSelections(code.value, diner, [{ menuItemId: dishId, quantity: 1 }], "", true);
    const r = await settled([1, 2, 3].map(() => svc.confirmGroupOrder(code.value, diner, res.id, "EQUAL")));
    expect(r.crashed).toEqual([]);
    expect(await prisma.order.count({ where: { reservationId: res.id } })).toBe(1);
  });

  it("let someone join once even when they tap twice", async () => {
    const code = await svc.createGroup(diner, rest.id, "Lunch");
    if (!code.ok) throw new Error(code.error);
    const friend = await newUser();
    const r = await settled([1, 2, 3].map(() => svc.joinGroup(code.value, friend)));
    expect(r.crashed).toEqual([]);
    expect(await prisma.groupMember.count({ where: { userId: friend.id } })).toBe(1);
  });
});

describe("deals", () => {
  it("never oversell or crash under simultaneous claims", async () => {
    const now = Date.now();
    const deal = await prisma.surplusDeal.create({ data: { restaurantId: rest.id, title: "Biryani", originalPrice: 200, dealPrice: 100, quantity: 5, pickupStart: new Date(now), pickupEnd: new Date(now + 60 * MIN), expiresAt: new Date(now + 60 * MIN), safetyConfirmed: true } });
    const r = await settled(Array.from({ length: 8 }, () => svc.claimDeal(deal.id, diner.id, 1)));
    expect(r.crashed).toEqual([]);
    const claims = await prisma.dealClaim.aggregate({ where: { dealId: deal.id }, _sum: { quantity: true } });
    const after = await prisma.surplusDeal.findUniqueOrThrow({ where: { id: deal.id } });
    expect(after.claimed).toBeLessThanOrEqual(5);
    expect(claims._sum.quantity ?? 0).toBe(after.claimed);
  });
});

describe("customer limits and locked deposits", () => {
  it("caps a deal at five portions per customer, also under simultaneous claims", async () => {
    const now = Date.now();
    const deal = await prisma.surplusDeal.create({ data: { restaurantId: rest.id, title: "Puttu", originalPrice: 200, dealPrice: 100, quantity: 20, pickupStart: new Date(now), pickupEnd: new Date(now + 60 * MIN), expiresAt: new Date(now + 60 * MIN), safetyConfirmed: true } });
    expect((await svc.claimDeal(deal.id, diner.id, 3)).ok).toBe(true);
    expect((await svc.claimDeal(deal.id, diner.id, 3)).ok).toBe(false);
    const r = await settled(Array.from({ length: 5 }, () => svc.claimDeal(deal.id, diner.id, 1)));
    expect(r.crashed).toEqual([]);
    const held = async () => (await prisma.dealClaim.aggregate({ where: { dealId: deal.id, customerId: diner.id }, _sum: { quantity: true } }))._sum.quantity ?? 0;
    expect(await held()).toBeLessThanOrEqual(5);
    while ((await svc.claimDeal(deal.id, diner.id, 1)).ok);
    expect(await held()).toBe(5);
    expect((await svc.claimDeal(deal.id, (await newUser()).id, 5)).ok).toBe(true);
  });

  it("keeps the deposit a booking was made with when the restaurant changes it", async () => {
    const day = (n: number) => {
      const d = new Date(Date.now() + n * 24 * 60 * MIN);
      d.setHours(13, 0, 0, 0);
      return d;
    };
    const setDeposit = (depositPerGuest: number) => prisma.restaurant.update({ where: { id: rest.id }, data: { depositPerGuest } });
    const book = async (n: number) => {
      const r = await svc.createReservation({ customerId: diner.id, restaurantId: rest.id, startAt: day(n), partySize: 2 });
      if (!r.ok) throw new Error(r.error);
      return r.value;
    };
    try {
      const free = await book(20);
      await setDeposit(100);
      const paid = await book(21);
      expect((await svc.paymentSummary(free.id))!.due.deposit).toBe(0);
      expect((await svc.paymentSummary(paid.id))!.due.deposit).toBe(200);
      await setDeposit(0);
      expect((await svc.paymentSummary(paid.id))!.due.deposit).toBe(200);
      // A bigger party pays at the original per-guest rate.
      expect((await svc.modifyReservation(paid.id, diner, paid.startAt, 3)).ok).toBe(true);
      expect((await svc.paymentSummary(paid.id))!.due.deposit).toBe(300);
    } finally {
      await setDeposit(0);
    }
  });
});

describe("queue and offers", () => {
  it("adds one queue entry when the button is tapped twice", async () => {
    const r = await settled([1, 2, 3].map(() => svc.joinQueue(diner.id, rest.id, 2, null)));
    expect(r.crashed).toEqual([]);
    expect(await prisma.waitlistEntry.count({ where: { customerId: diner.id } })).toBe(1);
  });

  async function offer(user: User, startOffsetMin: number) {
    const gone = await booking(await newUser(), startOffsetMin, { status: "CANCELLED" });
    const startAt = startOffsetMin < 0 ? new Date(Date.now() + startOffsetMin * MIN) : gone.startAt;
    const entry = await prisma.waitlistEntry.create({ data: { restaurantId: rest.id, customerId: user.id, partySize: 2, status: "OFFERED" } });
    return prisma.cancellationOffer.create({ data: { reservationId: gone.id, restaurantId: rest.id, tableId, waitlistEntryId: entry.id, customerId: user.id, startAt, endAt: new Date(startAt.getTime() + 60 * MIN), expiresAt: new Date(Date.now() + 10 * MIN) } });
  }
  it("refuses an offer whose slot has already started", async () => {
    const o = await offer(diner, -5);
    expect((await svc.acceptOffer(o.id, diner.id)).ok).toBe(false);
    expect(await prisma.reservation.count({ where: { customerId: diner.id } })).toBe(0);
  });
  it("refuses an offer that overlaps the diner's own booking", async () => {
    const o = await offer(diner, 120 * 60);
    const t2 = await prisma.restaurantTable.create({ data: { restaurantId: other.id, label: `X${++seq}`, capacity: 4 } });
    await prisma.reservation.create({ data: { customerId: diner.id, restaurantId: other.id, tableId: t2.id, partySize: 2, startAt: o.startAt, endAt: o.endAt } });
    expect((await svc.acceptOffer(o.id, diner.id)).ok).toBe(false);
  });
  it("refuses an offer from a restaurant that is no longer listed", async () => {
    const o = await offer(diner, 144 * 60);
    await prisma.restaurant.update({ where: { id: rest.id }, data: { status: "SUSPENDED" } });
    try {
      expect((await svc.acceptOffer(o.id, diner.id)).ok).toBe(false);
    } finally {
      await prisma.restaurant.update({ where: { id: rest.id }, data: { status: "APPROVED" } });
    }
  });
});

describe("payments", () => {
  async function dueBooking(day: number) {
    const res = await booking(diner, day * 24 * 60);
    await svc.createPreorder(res.id, diner.id, [{ menuItemId: dishId, quantity: 1 }], null);
    const start = await svc.startCheckout(res.id, diner);
    if (!start.ok) throw new Error(start.error);
    gw.orderId = start.value.gatewayOrderId;
    gw.amount = start.value.amountPaise;
    return { res, start: start.value };
  }
  it("records a payment that is captured after a first failed check", async () => {
    const { start } = await dueBooking(7);
    const answer = { orderId: start.gatewayOrderId, paymentId: "pay_late", signature: "s" };
    gw.status = "failed";
    expect((await svc.confirmCheckout(start.paymentId, diner, answer)).ok).toBe(false);
    gw.status = "captured";
    expect((await svc.confirmCheckout(start.paymentId, diner, answer)).ok).toBe(true);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: start.paymentId } })).status).toBe("PAID");
  });
  it("finds a payment whose browser closed before confirming, instead of charging again", async () => {
    const { res, start } = await dueBooking(8);
    gw.orderPayments.push({ id: "pay_lost", order_id: start.gatewayOrderId, amount: start.amountPaise, currency: "INR", status: "captured" });
    const again = await svc.startCheckout(res.id, diner);
    expect(again.ok).toBe(false);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: start.paymentId } })).status).toBe("PAID");
    expect((await svc.paymentSummary(res.id))!.due.total).toBe(0);
  });
});
