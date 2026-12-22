// Runs the real services against a throwaway SQLite database, never prisma/dev.db.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Restaurant, User } from "@prisma/client";
import { hashQrToken, tokenFor } from "../src/lib/logic/checkin";

const dir = mkdtempSync(path.join(tmpdir(), "smartdine-test-"));
const url = `file:${path.join(dir, "test.db").replaceAll("\\", "/")}`;
const SECRET = "test-secret-".repeat(4);
process.env.DATABASE_URL = url;
process.env.QR_SECRET = SECRET;
process.env.RAZORPAY_KEY_ID = "";
process.env.RAZORPAY_KEY_SECRET = "";
process.env.SMTP_HOST = "";
vi.mock("../src/lib/services/recovery", () => ({ triggerRecovery: async () => undefined }));

type Mods = {
  prisma: typeof import("../src/lib/db").prisma;
  checkin: typeof import("../src/lib/services/checkin");
  pass: typeof import("../src/lib/services/qrPass");
  res: typeof import("../src/lib/services/reservations");
  orders: typeof import("../src/lib/services/orders");
};
let m: Mods;
let owner: User, otherOwner: User, diner: User;
let mine: Restaurant, other: Restaurant;
let tableId: string, dishId: string;

const MIN = 60_000;
async function booking(offsetMin = 10, extra: Record<string, unknown> = {}) {
  const startAt = new Date(Date.now() + offsetMin * MIN);
  return m.prisma.reservation.create({
    data: { customerId: diner.id, restaurantId: mine.id, tableId, partySize: 2, startAt, endAt: new Date(startAt.getTime() + 90 * MIN), ...extra },
  });
}
async function tokenOf(id: string) {
  const r = await m.prisma.reservation.findUniqueOrThrow({ where: { id } });
  return tokenFor(r.qrNonce!, SECRET);
}
const scan = (text: string, who = owner, where = mine) => m.checkin.lookupPass(text, "CAMERA", who, where.id);

beforeAll(async () => {
  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "db", "push", "--skip-generate"], { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
  m = {
    prisma: (await import("../src/lib/db")).prisma,
    checkin: await import("../src/lib/services/checkin"),
    pass: await import("../src/lib/services/qrPass"),
    res: await import("../src/lib/services/reservations"),
    orders: await import("../src/lib/services/orders"),
  };
  const user = (email: string, role: string) => m.prisma.user.create({ data: { email, role, name: email.split("@")[0], passwordHash: "x" } });
  owner = await user("owner@test", "PARTNER");
  otherOwner = await user("other@test", "PARTNER");
  diner = await user("diner@test", "CUSTOMER");
  const rest = (ownerId: string, name: string) => m.prisma.restaurant.create({ data: { ownerId, name, area: "Kochi", status: "APPROVED", openTime: "00:00", closeTime: "23:59", slotMinutes: 30 } });
  mine = await rest(owner.id, "Mine");
  other = await rest(otherOwner.id, "Other");
  tableId = (await m.prisma.restaurantTable.create({ data: { restaurantId: mine.id, label: "T1", capacity: 4 } })).id;
  dishId = (await m.prisma.menuItem.create({ data: { restaurantId: mine.id, name: "Appam", price: 100 } })).id;
}, 60_000);

afterAll(async () => {
  await m?.prisma.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

describe("QR check-in against a database", () => {
  it("uses the throwaway database", async () => {
    const rows = await m.prisma.$queryRawUnsafe<{ file: string }[]>("PRAGMA database_list");
    expect(rows[0].file).toContain("smartdine-test-");
  });

  it("issues one stable pass and stores only its hash", async () => {
    const b = await booking();
    const [a, c] = await Promise.all([m.pass.ensurePass(b.id), m.pass.ensurePass(b.id)]);
    expect(a.state).toBe("READY");
    expect(a.qr).toBe(c.qr);
    const row = await m.prisma.reservation.findUniqueOrThrow({ where: { id: b.id } });
    const token = await tokenOf(b.id);
    expect(row.qrTokenHash).toBe(hashQrToken(token));
    expect(JSON.stringify(row)).not.toContain(token);
  });

  it("looks a table-only booking up without changing it", async () => {
    const b = await booking();
    await m.pass.ensurePass(b.id);
    const r = await scan(await tokenOf(b.id));
    expect(r.state).toBe("VALID");
    expect(r.booking).toMatchObject({ customer: "diner", table: "T1", party: 2, items: [], outstanding: 0 });
    expect((await m.prisma.reservation.findUniqueOrThrow({ where: { id: b.id } })).status).toBe("CONFIRMED");
  });

  it("shows the pre-order and balance, and repeated scans never duplicate or pay it", async () => {
    const b = await booking();
    const o = await m.orders.createPreorder(b.id, diner.id, [{ menuItemId: dishId, quantity: 3, customization: "less spicy" }], null);
    expect(o.ok).toBe(true);
    await m.pass.ensurePass(b.id);
    const token = await tokenOf(b.id);
    await scan(token);
    const r = await scan(token);
    expect(r.booking!.items).toMatchObject([{ name: "Appam", quantity: 3, customization: "less spicy", amount: 300 }]);
    expect(r.booking!.outstanding).toBe(r.booking!.orderTotal);
    await m.checkin.confirmCheckIn(b.id, "CAMERA", owner, mine.id);
    const orders = await m.prisma.order.findMany({ where: { reservationId: b.id }, include: { servingTasks: true } });
    expect(orders).toHaveLength(1);
    expect(orders[0].status).toBe("CONFIRMED");
    expect(orders[0].servingTasks.every((t) => t.status === "PENDING")).toBe(true);
    expect(await m.prisma.payment.count()).toBe(0);
  });

  it("lets exactly one of many simultaneous check-ins through", async () => {
    const b = await booking();
    const results = await Promise.all(Array.from({ length: 8 }, () => m.checkin.confirmCheckIn(b.id, "CAMERA", owner, mine.id)));
    expect(results.filter((r) => r.done)).toHaveLength(1);
    expect(results.filter((r) => !r.done).every((r) => r.state === "ALREADY_CHECKED_IN")).toBe(true);
    expect(await m.prisma.checkInEvent.count({ where: { reservationId: b.id, result: "CHECKED_IN" } })).toBe(1);
    expect(await m.prisma.notification.count({ where: { link: `/reservations/${b.id}`, title: "You're checked in" } })).toBe(1);
    const row = await m.prisma.reservation.findUniqueOrThrow({ where: { id: b.id } });
    expect(row).toMatchObject({ status: "CHECKED_IN", checkedInById: owner.id });
    expect(row.checkedInAt).not.toBeNull();
  });

  it("refuses another restaurant's staff and shows them nothing", async () => {
    const b = await booking();
    await m.pass.ensurePass(b.id);
    expect(await scan(await tokenOf(b.id), otherOwner, other)).toEqual({ state: "WRONG_RESTAURANT", booking: null, opensAt: null });
    expect(await m.checkin.confirmCheckIn(b.id, "CAMERA", otherOwner, other.id)).toMatchObject({ state: "INVALID", booking: null, done: false });
    expect(await m.checkin.lookupPass(m.res.bookingRef(b.id), "MANUAL", otherOwner, other.id)).toMatchObject({ state: "INVALID", booking: null });
    expect((await m.prisma.reservation.findUniqueOrThrow({ where: { id: b.id } })).status).toBe("CONFIRMED");
  });

  it("finds a booking by its reference", async () => {
    const b = await booking();
    const r = await m.checkin.lookupPass(m.res.bookingRef(b.id).toLowerCase(), "MANUAL", owner, mine.id);
    expect(r).toMatchObject({ state: "VALID", booking: { id: b.id } });
  });

  it("kills the pass on cancellation", async () => {
    const b = await booking(24 * 60);
    await m.pass.ensurePass(b.id);
    const token = await tokenOf(b.id);
    expect((await m.res.cancelReservation(b.id, diner)).ok).toBe(true);
    expect((await scan(token)).state).toBe("CANCELLED");
    expect((await m.pass.ensurePass(b.id))).toEqual({ state: "CLOSED", qr: null });
    expect(await m.checkin.confirmCheckIn(b.id, "CAMERA", owner, mine.id)).toMatchObject({ state: "CANCELLED", done: false });
  });

  it("kills the old code when the diner replaces it", async () => {
    const b = await booking();
    await m.pass.ensurePass(b.id);
    const old = await tokenOf(b.id);
    expect((await m.pass.regeneratePass(b.id, owner)).ok).toBe(false); // not their booking
    expect((await m.pass.regeneratePass(b.id, diner)).ok).toBe(true);
    expect((await scan(old)).state).toBe("INVALID");
    expect((await scan(await tokenOf(b.id))).state).toBe("VALID");
  });

  it("refuses expired and too-early bookings", async () => {
    const past = await booking(-120);
    const later = await booking(180);
    expect(await m.checkin.confirmCheckIn(past.id, "MANUAL", owner, mine.id)).toMatchObject({ state: "EXPIRED", done: false });
    expect(await m.checkin.confirmCheckIn(later.id, "MANUAL", owner, mine.id)).toMatchObject({ state: "TOO_EARLY", done: false });
  });

  it("walks the lifecycle, supports undo, and blocks cancel and no-show after check-in", async () => {
    const b = await booking(-5);
    const status = (s: string) => m.res.setReservationStatus(b.id, mine.id, s, owner.id);
    await m.checkin.confirmCheckIn(b.id, "CAMERA", owner, mine.id);
    expect((await m.res.cancelReservation(b.id, owner)).ok).toBe(false);
    expect((await status("NO_SHOW")).ok).toBe(false);
    expect((await m.checkin.undoCheckIn(b.id, owner, mine.id)).ok).toBe(true);
    expect((await m.checkin.confirmCheckIn(b.id, "CAMERA", owner, mine.id)).done).toBe(true);
    expect((await status("SEATED")).ok).toBe(true);
    expect((await m.checkin.undoCheckIn(b.id, owner, mine.id)).ok).toBe(false);
    expect((await status("COMPLETED")).ok).toBe(true);
    const row = await m.prisma.reservation.findUniqueOrThrow({ where: { id: b.id } });
    expect(row.seatedAt).not.toBeNull();
    expect(row.checkedInAt).not.toBeNull();
  });

  it("records the arrival when staff seat a guest without scanning", async () => {
    const b = await booking();
    await m.res.setReservationStatus(b.id, mine.id, "SEATED", owner.id);
    expect(await m.prisma.reservation.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({ status: "SEATED", checkedInById: owner.id });
  });

  it("holds the QR back for a deposit only when it can be paid online", async () => {

    const b = await booking(10, { depositPerGuest: 200 });
    process.env.RAZORPAY_KEY_ID = "rzp_test_x";
    process.env.RAZORPAY_KEY_SECRET = "y";
    expect(await m.pass.ensurePass(b.id)).toEqual({ state: "DEPOSIT_DUE", qr: null });
    await m.prisma.payment.create({ data: { reservationId: b.id, customerId: diner.id, restaurantId: mine.id, depositAmount: 400, preorderAmount: 0, amount: 400, status: "PAID", gatewayOrderId: "order_1" } });
    expect((await m.pass.ensurePass(b.id)).state).toBe("READY");
    process.env.RAZORPAY_KEY_ID = "";
    process.env.RAZORPAY_KEY_SECRET = "";
    const c = await booking(10, { depositPerGuest: 200 });
    expect((await m.pass.ensurePass(c.id)).state).toBe("READY");
    expect((await scan(await tokenOf(c.id))).booking).toMatchObject({ depositDue: 400, outstanding: 400, paid: 0 });

  });

  it("slows down guessing", async () => {
    let last = "";
    for (let i = 0; i < 25; i++) last = (await scan(`nonsense ${i}`, otherOwner, other)).state;
    expect(last).toBe("RATE_LIMITED");
  });
});
