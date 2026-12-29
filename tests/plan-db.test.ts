// SmartDine Pro billing against a stand-in for Razorpay, on a throwaway local PostgreSQL database.
import { createHmac } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Restaurant, User } from "@prisma/client";
import { featureFirst, isPro, nextPlanState, proUntilFor } from "../src/lib/logic/plan";
import { useTestDatabase } from "./support/db";

process.env.RAZORPAY_KEY_ID = "rzp_test_unit";
process.env.RAZORPAY_KEY_SECRET = "unit-secret";

type Sub = { id: string; status: string; paid_count: number; current_end: number | null };
const gw = { subs: new Map<string, Sub>(), plans: 0, cancels: [] as { id: string; atEnd: boolean }[], down: false };
const DAY = 86_400;
const secs = (days: number) => Math.floor(Date.now() / 1000) + days * DAY;

vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
  if (gw.down) throw new Error("offline");
  const path = new URL(url).pathname.replace("/v1", "");
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  const reply = (x: unknown) => new Response(JSON.stringify(x), { status: 200 });
  if (path === "/plans") {
    expect(body).toMatchObject({ period: "monthly", interval: 1, item: { amount: 49_900, currency: "INR" } });
    return reply({ id: `plan_${++gw.plans}` });
  }
  if (path === "/subscriptions") {
    const s = { id: `sub_${gw.subs.size + 1}`, status: "created", paid_count: 0, current_end: null };
    gw.subs.set(s.id, s);
    return reply(s);
  }
  if (path === "/invoices") return reply({ items: [] });
  const [, , id, verb] = path.split("/");
  const s = gw.subs.get(id)!;
  if (verb === "cancel") {
    gw.cancels.push({ id, atEnd: body.cancel_at_cycle_end });
    if (!body.cancel_at_cycle_end) s.status = "cancelled";
  }
  return reply(s);
});

let prisma: typeof import("../src/lib/db").prisma;
let svc: typeof import("../src/lib/services/plan");
let owner: User, rest: Restaurant;
let n = 0;

beforeAll(async () => {
  await useTestDatabase("plan");
  prisma = (await import("../src/lib/db")).prisma;
  svc = await import("../src/lib/services/plan");
}, 60_000);
beforeEach(async () => {
  Object.assign(gw, { cancels: [], down: false });
  owner = await prisma.user.create({ data: { email: `p${++n}@test`, name: "P", role: "PARTNER", passwordHash: "x" } });
  rest = await prisma.restaurant.create({ data: { ownerId: owner.id, name: `R${n}`, area: "Kochi", status: "APPROVED" } });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await prisma?.$disconnect();
});

const sign = (paymentId: string, sub: string) => createHmac("sha256", "unit-secret").update(`${paymentId}|${sub}`).digest("hex");
const start = async () => {
  const r = await svc.startSubscription(rest, owner);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const reload = () => prisma.restaurant.findUniqueOrThrow({ where: { id: rest.id } });
async function subscribe() {
  const s = await start();
  Object.assign(gw.subs.get(s.gatewaySubscriptionId)!, { status: "active", paid_count: 1, current_end: secs(30) });
  const r = await svc.confirmSubscription(s.subscriptionId, owner, { paymentId: "pay_1", signature: sign("pay_1", s.gatewaySubscriptionId) });
  if (!r.ok) throw new Error(r.error);
  return gw.subs.get(s.gatewaySubscriptionId)!;
}

describe("subscribing", () => {
  it("turns Pro on only after a verified, paid checkout", async () => {
    const s = await start();
    expect((await svc.confirmSubscription(s.subscriptionId, owner, { paymentId: "pay_1", signature: "00" })).ok).toBe(false);
    // Right parts in the order used for one-off payments: still refused.
    const swapped = createHmac("sha256", "unit-secret").update(`${s.gatewaySubscriptionId}|pay_1`).digest("hex");
    expect((await svc.confirmSubscription(s.subscriptionId, owner, { paymentId: "pay_1", signature: swapped })).ok).toBe(false);
    expect(isPro(await reload())).toBe(false);
    // Approved but not charged yet.
    const answer = { paymentId: "pay_1", signature: sign("pay_1", s.gatewaySubscriptionId) };
    expect(await svc.confirmSubscription(s.subscriptionId, owner, answer)).toMatchObject({ ok: true, value: { status: "authenticated" } });
    expect(isPro(await reload())).toBe(false);
    expect((await svc.startSubscription(rest, owner)).ok).toBe(false);
    Object.assign(gw.subs.get(s.gatewaySubscriptionId)!, { status: "active", paid_count: 1, current_end: secs(30) });
    expect((await svc.confirmSubscription(s.subscriptionId, owner, answer)).ok).toBe(true);
    expect(isPro(await reload())).toBe(true);
  });
  it("sets up one autopay however many tabs ask, and never a second", async () => {
    const before = gw.subs.size;
    const all = await Promise.all([1, 2, 3, 4].map(start));
    expect(new Set(all.map((x) => x.gatewaySubscriptionId)).size).toBe(1);
    expect(gw.subs.size).toBe(before + 1);
    Object.assign(gw.subs.get(all[0].gatewaySubscriptionId)!, { status: "active", paid_count: 1, current_end: secs(30) });
    // The browser closed before confirming: the next attempt finds the payment instead of charging again.
    expect((await svc.startSubscription(rest, owner)).ok).toBe(false);
    expect(isPro(await reload())).toBe(true);
    expect(gw.plans).toBe(1);
  });
  it("refuses other people and restaurants that are not listed", async () => {
    const stranger = await prisma.user.create({ data: { email: `s${n}@test`, name: "S", role: "PARTNER", passwordHash: "x" } });
    expect((await svc.startSubscription(rest, stranger)).ok).toBe(false);
    expect((await svc.startSubscription({ ...rest, status: "PENDING" }, owner)).ok).toBe(false);
    await subscribe();
    expect((await svc.cancelPlan(rest, stranger)).ok).toBe(false);
    expect(gw.cancels).toEqual([]);
  });
});

describe("after subscribing", () => {
  it("cancels at the end of the paid month and keeps Pro until then", async () => {
    const g = await subscribe();
    expect((await svc.cancelPlan(rest, owner)).ok).toBe(true);
    expect(gw.cancels).toEqual([{ id: g.id, atEnd: true }]);
    expect(Math.floor((await reload()).proUntil!.getTime() / 1000)).toBe(g.current_end);
    await svc.cancelPlan(rest, owner);
    expect(gw.cancels).toHaveLength(1);
    g.status = "cancelled";
    await svc.syncSubscriptions();
    expect(isPro(await reload())).toBe(true);
  });
  it("does not say it cancelled when Razorpay could not be reached", async () => {
    await subscribe();
    gw.down = true;
    expect((await svc.cancelPlan(rest, owner)).ok).toBe(false);
    expect((await prisma.partnerSubscription.findFirstOrThrow({ where: { restaurantId: rest.id } })).cancelAtEnd).toBe(false);
  });
  it("extends on renewal, but not for an unpaid month", async () => {
    const g = await subscribe();
    const first = (await reload()).proUntil!;
    Object.assign(g, { status: "pending", current_end: secs(60) });
    await svc.syncSubscriptions();
    expect((await reload()).proUntil).toEqual(first);
    expect(await prisma.notification.count({ where: { userId: owner.id, title: "Pro renewal failed" } })).toBe(1);
    Object.assign(g, { status: "active", paid_count: 2 });
    await svc.syncSubscriptions();
    expect((await reload()).proUntil!.getTime()).toBeGreaterThan(first.getTime() + 29 * DAY * 1000);
  });
  it("lets a partner start again after autopay stopped, closing the old one", async () => {
    const g = await subscribe();
    g.status = "halted";
    const again = await start();
    expect(again.gatewaySubscriptionId).not.toBe(g.id);
    expect(gw.cancels).toEqual([{ id: g.id, atEnd: false }]);
  });
  it("stops renewing a suspended restaurant", async () => {
    const g = await subscribe();
    await prisma.restaurant.update({ where: { id: rest.id }, data: { status: "SUSPENDED" } });
    await svc.syncSubscriptions();
    await svc.syncSubscriptions();
    expect(gw.cancels).toEqual([{ id: g.id, atEnd: true }]);
  });
});

describe("rules", () => {
  const end = new Date("2027-01-31T00:00:00Z");
  it("gives grace only while autopay is renewing", () => {
    expect(proUntilFor({ status: "active", currentEnd: end, cancelAtEnd: false })!.toISOString()).toBe("2027-02-03T00:00:00.000Z");
    expect(proUntilFor({ status: "active", currentEnd: end, cancelAtEnd: true })).toEqual(end);
    expect(proUntilFor({ status: "halted", currentEnd: end, cancelAtEnd: false })).toEqual(end);
    expect(proUntilFor({ status: "authenticated", currentEnd: null, cancelAtEnd: false })).toBeNull();
    expect(nextPlanState({ status: "created", currentEnd: null, cancelAtEnd: false }, { status: "cancelled", paid_count: 0, current_end: 1 }).currentEnd).toBeNull();
  });
  it("features at most three Pro restaurants and keeps the rest in order", () => {
    const later = new Date(Date.now() + 1e6);
    const list = ["a", "B", "c", "D", "E", "F"].map((id) => ({ id, proUntil: id === "c" ? new Date(0) : id < "a" ? later : null }));
    const r = featureFirst(list);
    expect(r.list.map((x) => x.id).join("")).toBe("BDEacF");
    expect([...r.featured]).toEqual(["B", "D", "E"]);
  });
});
