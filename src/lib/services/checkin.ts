// Staff side of the QR pass: look a booking up, then (as a separate, explicit step) check the guest in.
// Looking up never changes the booking, its orders or its payments.

import type { User } from "@prisma/client";
import { prisma } from "../db";
import { logActivity } from "../activity";
import { fmtDate, fmtDateTime, fmtTime } from "../format";
import { checkInOpensAt, checkInState, hashQrToken, isQrToken, refSuffix, type CheckInState } from "../logic/checkin";
import { lateLabel } from "../logic/lateness";
import { notify } from "../notify";
import { isLimited, recordAttempt } from "../rateLimit";
import { fail, ok, type Result } from "../result";
import { bookingRef } from "./reservations";
import { paymentSummary } from "./payments";

export type ScanMethod = "CAMERA" | "IMAGE" | "MANUAL";
export type ScanState = CheckInState | "RATE_LIMITED" | "NOT_VERIFIED";

const MAX_FAILURES = 20;
const WINDOW_MS = 5 * 60_000;

/** Plain, serialisable booking details for the scanner. */
export interface ScanBooking {
  id: string;
  ref: string;
  status: string;
  customer: string;
  party: number;
  table: string;
  tableInfo: string;
  date: string;
  time: string;
  late: string | null;
  notes: string;
  dietType: string;
  allergies: string[];
  dislikes: string[];
  checkedInAt: string | null;
  checkedInBy: string | null;
  items: { id: string; name: string; dietType: string; quantity: number; customization: string; member: string | null; amount: number }[];
  courses: { id: string; course: string; label: string; status: string; serveAt: string }[];
  orderTotal: number;
  deposit: number;
  depositDue: number;
  paid: number;
  outstanding: number;
}

export interface ScanResult {
  state: ScanState;
  /** Present only for bookings of the scanning restaurant. */
  booking: ScanBooking | null;
  /** When check-in opens, for TOO_EARLY. */
  opensAt: string | null;
}

async function bookingFor(id: string, restaurantId: string): Promise<ScanBooking | null> {
  const [r, pay] = await Promise.all([
    prisma.reservation.findFirst({
      where: { id, restaurantId },
      include: {
        customer: { select: { name: true, dietType: true, allergies: true, dislikes: true } },
        checkedInBy: { select: { name: true } },
        table: true,
        orders: {
          where: { status: { not: "CANCELLED" } },
          include: { items: { include: { menuItem: { select: { name: true, dietType: true } } } }, servingTasks: { orderBy: { targetServeAt: "asc" } } },
          orderBy: { createdAt: "asc" },
        },
      },
    }),
    paymentSummary(id),
  ]);
  if (!r || !pay) return null;
  const list = (s: string) => s.split(",").map((x) => x.trim().replaceAll("_", " ")).filter(Boolean);
  return {
    id: r.id,
    ref: bookingRef(r.id),
    status: r.status,
    customer: r.customer.name,
    party: r.partySize,
    table: r.table.label,
    tableInfo: `${r.table.capacity} seats · ${r.table.zone}`,
    date: fmtDate(r.startAt),
    time: `${fmtTime(r.startAt)} – ${fmtTime(r.endAt)}`,
    late: r.status === "CONFIRMED" ? lateLabel(r.lateByMin, r.lateReportedAt, fmtTime) : null,
    notes: r.notes,
    dietType: r.customer.dietType,
    allergies: list(r.customer.allergies),
    dislikes: list(r.customer.dislikes),
    checkedInAt: r.checkedInAt ? fmtDateTime(r.checkedInAt) : null,
    checkedInBy: r.checkedInBy?.name ?? null,
    items: r.orders.flatMap((o) =>
      o.items.map((i) => ({
        id: i.id,
        name: i.menuItem.name,
        dietType: i.menuItem.dietType,
        quantity: i.quantity,
        customization: i.customization,
        member: i.memberName,
        amount: i.unitPrice * i.quantity,
      })),
    ),
    courses: r.orders.flatMap((o) => o.servingTasks.map((t) => ({ id: t.id, course: t.course, label: t.label, status: t.status, serveAt: fmtTime(t.targetServeAt) }))),
    orderTotal: pay.preorders,
    deposit: pay.deposit,
    depositDue: pay.due.deposit,
    paid: pay.paid,
    outstanding: pay.due.total,
  };
}

/** QR check-in is for listed restaurants only: not for drafts, rejected or suspended ones. */
async function mayCheckIn(restaurantId: string): Promise<boolean> {
  return (await prisma.restaurant.count({ where: { id: restaurantId, status: "APPROVED" } })) > 0;
}

async function record(restaurantId: string, reservationId: string | null, staffId: string, method: ScanMethod, result: string): Promise<void> {
  try {
    await prisma.checkInEvent.create({ data: { restaurantId, reservationId, staffId, method, result } });
  } catch (err) {
    console.error("check-in event", err);
  }
}

/** Finds the booking behind a scanned code or a typed reference, for the staff member's own restaurant. */
export async function lookupPass(input: string, method: ScanMethod, staff: User, restaurantId: string): Promise<ScanResult> {
  if (!(await mayCheckIn(restaurantId))) return { state: "NOT_VERIFIED", booking: null, opensAt: null };
  const key = `qr-lookup:${staff.id}`;
  if ((await isLimited(key, MAX_FAILURES)).limited) return { state: "RATE_LIMITED", booking: null, opensAt: null };

  const text = input.trim().slice(0, 200);
  let found = null;
  if (method === "MANUAL") {
    // A typed reference only ever searches this restaurant. Two bookings can share the last six
    // characters, so the one closest to now wins; staff see the name before confirming.
    const suffix = refSuffix(text);
    if (suffix) {
      const matches = await prisma.reservation.findMany({ where: { restaurantId, id: { endsWith: suffix } } });
      const now = Date.now();
      matches.sort((a, b) => Math.abs(a.startAt.getTime() - now) - Math.abs(b.startAt.getTime() - now));
      found = matches[0] ?? null;
    }
  } else if (isQrToken(text)) {
    found = await prisma.reservation.findUnique({ where: { qrTokenHash: hashQrToken(text) } });
  }

  const state = checkInState(found, restaurantId);
  const own = found && state !== "WRONG_RESTAURANT" ? found : null;
  if (!own) {
    await recordAttempt(key, MAX_FAILURES, WINDOW_MS);
    if ((await isLimited(key, MAX_FAILURES)).limited) await record(restaurantId, null, staff.id, method, "RATE_LIMITED");
  }
  await record(restaurantId, own?.id ?? null, staff.id, method, state);
  return {
    state,
    booking: own ? await bookingFor(own.id, restaurantId) : null,
    opensAt: own && state === "TOO_EARLY" ? fmtDateTime(checkInOpensAt(own.startAt)) : null,
  };
}

/**
 * Checks the guest in. `done` is true for exactly one caller: the update only matches a booking that is
 * still CONFIRMED, so a second tap, tab or device gets ALREADY_CHECKED_IN and nothing is repeated.
 */
export async function confirmCheckIn(
  reservationId: string,
  method: ScanMethod,
  staff: User,
  restaurantId: string,
): Promise<ScanResult & { done: boolean }> {
  const res = await prisma.reservation.findUnique({ where: { id: reservationId }, include: { restaurant: { select: { name: true } }, table: { select: { label: true } } } });
  // Another restaurant's id gets the same answer as an unknown one.
  if (!res || res.restaurantId !== restaurantId) return { state: "INVALID", booking: null, opensAt: null, done: false };
  if (!(await mayCheckIn(restaurantId))) return { state: "NOT_VERIFIED", booking: null, opensAt: null, done: false };
  const now = new Date();
  let state: ScanState = checkInState(res, restaurantId, now);
  let done = false;
  if (state === "VALID") {
    done = await prisma.$transaction(async (tx) => {
      const changed = await tx.reservation.updateMany({
        where: { id: res.id, restaurantId, status: "CONFIRMED", endAt: { gt: now } },
        data: { status: "CHECKED_IN", checkedInAt: now, checkedInById: staff.id },
      });
      if (changed.count === 0) return false;
      await tx.checkInEvent.create({ data: { restaurantId, reservationId: res.id, staffId: staff.id, method, result: "CHECKED_IN" } });
      await notify(res.customerId, "BOOKING", "You're checked in", `Welcome to ${res.restaurant.name}. Your table is ${res.table.label}.`, `/reservations/${res.id}`, tx);
      await logActivity(staff.id, "RESERVATION_CHECKIN", "Reservation", res.id, `${res.restaurant.name} · ${bookingRef(res.id)} · ${method.toLowerCase()}`, tx);
      return true;
    });
    if (!done) {
      const latest = await prisma.reservation.findUnique({ where: { id: res.id } });
      state = checkInState(latest, restaurantId, now);
    }
  }
  if (!done) await record(restaurantId, res.id, staff.id, method, state);
  return { state, booking: await bookingFor(res.id, restaurantId), opensAt: state === "TOO_EARLY" ? fmtDateTime(checkInOpensAt(res.startAt)) : null, done };
}

/** Reverses a check-in made by mistake, before the party is seated. */
export async function undoCheckIn(reservationId: string, staff: User, restaurantId: string): Promise<Result> {
  const done = await prisma.$transaction(async (tx) => {
    const changed = await tx.reservation.updateMany({
      where: { id: reservationId, restaurantId, status: "CHECKED_IN" },
      data: { status: "CONFIRMED", checkedInAt: null, checkedInById: null },
    });
    if (changed.count === 0) return false;
    await tx.checkInEvent.create({ data: { restaurantId, reservationId, staffId: staff.id, method: "MANUAL", result: "UNDONE" } });
    await logActivity(staff.id, "RESERVATION_CHECKIN", "Reservation", reservationId, "check-in undone", tx);
    return true;
  });
  return done ? ok(undefined) : fail("Only a checked-in guest who is not seated yet can be undone.");
}
