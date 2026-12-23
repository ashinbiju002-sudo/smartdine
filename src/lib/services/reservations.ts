import type { Reservation, Restaurant, RestaurantTable, User } from "@prisma/client";
import { prisma, type Tx } from "../db";
import { addMinutes, minutesBetween, toDateInput } from "../logic/time";
import {
  pickTable,
  slotOptions,
  slotTimes,
  tableStates,
  withinService,
  type BookingLite,
  type SlotOption,
  type TableState,
} from "../logic/availability";
import type { CandidateSlot } from "../logic/autopilot";
import { notify } from "../notify";
import { fmtDateTime, fmtTime } from "../format";
import { canReportLate, expectedArrival, lateHold, lateRequestError } from "../logic/lateness";
import { BusinessError, fail, ok, type Result } from "../result";
import { isWriteConflict, lockRow, withLock } from "../lock";
import { inBackground } from "../background";
import { logActivity } from "../activity";
import { triggerRecovery } from "./recovery";
import { sendBookingEmails } from "./bookingEmails";
import { settlePayments } from "./payments";
import { ensurePass } from "./qrPass";
import { SEAT_EARLY_MIN, canMarkNoShow, canSeatNow } from "../logic/seating";

import { ACTIVE_STATUSES } from "../logic/status";

export { canMarkNoShow, canSeatNow } from "../logic/seating";
export { ACTIVE_STATUSES } from "../logic/status";

export const MAX_PARTY = 20;
/** Neighbouring bookings this far either side are loaded so the allocator can pack tables. */
const NEIGHBOUR_WINDOW_MIN = 240;
const BUSY_MESSAGE = "Several people are booking right now. Please try again in a moment.";

export function restaurantLockKey(restaurantId: string): string {
  return `restaurant:${restaurantId}`;
}

/** Taken with the restaurant's lock: a diner cannot book two overlapping tables at different restaurants. */
export function customerLockKey(customerId: string): string {
  return `customer:${customerId}`;
}

/** Short human-friendly booking reference shown on confirmations (derived from the id). */
export function bookingRef(id: string): string {
  return `SD-${id.slice(-6).toUpperCase()}`;
}

/** Active bookings that overlap [from, to) for a restaurant. */
export async function bookingsBetween(
  tx: Tx,
  restaurantId: string,
  from: Date,
  to: Date,
  excludeReservationId?: string,
): Promise<BookingLite[]> {
  return tx.reservation.findMany({
    where: {
      restaurantId,
      status: { in: ACTIVE_STATUSES },
      startAt: { lt: to },
      endAt: { gt: from },
      ...(excludeReservationId ? { id: { not: excludeReservationId } } : {}),
    },
    select: { tableId: true, startAt: true, endAt: true, status: true },
  });
}

type RestaurantWithTables = Restaurant & { tables: RestaurantTable[] };

/** Slot list for one day with the table that would be assigned to the party. */
export async function daySlots(
  restaurant: RestaurantWithTables,
  date: string,
  partySize: number,
): Promise<SlotOption[]> {
  const now = new Date();
  const slots = slotTimes(date, restaurant.openTime, restaurant.closeTime, restaurant.slotMinutes, restaurant.diningMinutes).filter(
    (s) => s > now,
  );
  if (slots.length === 0) return [];
  const bookings = await bookingsBetween(
    prisma,
    restaurant.id,
    slots[0],
    addMinutes(slots[slots.length - 1], restaurant.diningMinutes),
  );
  return slotOptions(slots, restaurant.tables, bookings, partySize, restaurant.diningMinutes);
}

export interface SlotWithTables extends SlotOption {
  tables: { id: string; state: TableState }[];
}

/**
 * Slot list plus the state of every table in each slot, computed from current bookings.
 * Drives the interactive floor plan; the server re-checks everything again at booking time.
 */
export async function dayAvailability(
  restaurant: RestaurantWithTables,
  date: string,
  partySize: number,
): Promise<SlotWithTables[]> {
  const now = new Date();
  const slots = slotTimes(date, restaurant.openTime, restaurant.closeTime, restaurant.slotMinutes, restaurant.diningMinutes).filter(
    (s) => s > now,
  );
  if (slots.length === 0) return [];
  const bookings = await bookingsBetween(
    prisma,
    restaurant.id,
    addMinutes(slots[0], -NEIGHBOUR_WINDOW_MIN),
    addMinutes(slots[slots.length - 1], restaurant.diningMinutes + NEIGHBOUR_WINDOW_MIN),
  );
  return slotOptions(slots, restaurant.tables, bookings, partySize, restaurant.diningMinutes).map((o) => ({
    ...o,
    tables: tableStates(restaurant.tables, bookings, partySize, { startAt: o.startAt, endAt: o.endAt }),
  }));
}

/** Earliest free table for the party at or up to `windowMin` after `startAt`. */
export async function findSlotNear(
  restaurant: RestaurantWithTables,
  startAt: Date,
  partySize: number,
  windowMin: number,
): Promise<CandidateSlot | null> {
  const now = new Date();
  const latest = addMinutes(startAt, windowMin);
  // The evening before is included: its service may run past midnight into the requested time.
  const dayBefore = new Date(startAt.getFullYear(), startAt.getMonth(), startAt.getDate() - 1);
  const slots = [dayBefore, startAt]
    .flatMap((d) => slotTimes(toDateInput(d), restaurant.openTime, restaurant.closeTime, restaurant.slotMinutes, restaurant.diningMinutes))
    .filter((s) => s >= startAt && s <= latest && s > now);
  if (slots.length === 0) return null;
  const bookings = await bookingsBetween(
    prisma,
    restaurant.id,
    slots[0],
    addMinutes(slots[slots.length - 1], restaurant.diningMinutes),
  );
  for (const s of slots) {
    const table = pickTable(restaurant.tables, bookings, partySize, {
      startAt: s,
      endAt: addMinutes(s, restaurant.diningMinutes),
    });
    if (table) return { startAt: s, tableId: table.id, tableLabel: table.label, capacity: table.capacity };
  }
  return null;
}

export interface CreateReservationInput {
  customerId: string;
  restaurantId: string;
  startAt: Date;
  partySize: number;
  notes?: string;
  source?: "DIRECT" | "AUTOPILOT" | "RECOVERY";
  tableId?: string;
}

/**
 * Creates a reservation inside a transaction. Availability is re-checked server-side at
 * write time (business rules 1-4) while holding the restaurant's and the diner's locks, so two
 * concurrent requests cannot both pass the overlap checks and insert.
 */
export async function createReservation(input: CreateReservationInput): Promise<Result<Reservation>> {
  if (!Number.isInteger(input.partySize) || input.partySize < 1 || input.partySize > MAX_PARTY) {
    return fail(`Party size must be between 1 and ${MAX_PARTY}.`);
  }
  if (input.startAt <= new Date()) return fail("Please choose a time in the future.");
  if (input.startAt.getTime() > Date.now() + 90 * 86_400_000) return fail("Bookings open up to 90 days ahead.");

  try {
    const reservation = await withLock([restaurantLockKey(input.restaurantId), customerLockKey(input.customerId)], async (tx) => {
      const r = await tx.restaurant.findUnique({ where: { id: input.restaurantId }, include: { tables: true } });
      if (!r || r.status !== "APPROVED") throw new BusinessError("This restaurant is not accepting bookings.");
      if (!r.acceptingBookings) {
        throw new BusinessError(r.pauseNote ? `Online bookings are paused: ${r.pauseNote}` : "Online bookings are paused at this restaurant right now.");
      }
      if (!withinService(input.startAt, r.diningMinutes, r.openTime, r.closeTime)) {
        throw new BusinessError("That time is outside the restaurant's opening hours.");
      }
      const duplicate = await tx.reservation.findFirst({
        where: {
          customerId: input.customerId,
          status: { in: ACTIVE_STATUSES },
          startAt: { lt: addMinutes(input.startAt, r.diningMinutes) },
          endAt: { gt: input.startAt },
        },
        include: { restaurant: { select: { name: true } } },
      });
      if (duplicate) {
        throw new BusinessError(
          `You already have a booking at ${duplicate.restaurant.name} at ${fmtDateTime(duplicate.startAt)} that overlaps this time.`,
        );
      }
      const endAt = addMinutes(input.startAt, r.diningMinutes);
      const window = { startAt: input.startAt, endAt };
      // Wider than the request so the allocator sees neighbouring bookings; overlap is still checked per window.
      const bookings = await bookingsBetween(tx, r.id, addMinutes(input.startAt, -NEIGHBOUR_WINDOW_MIN), addMinutes(endAt, NEIGHBOUR_WINDOW_MIN));
      const conflicts = (tableId: string) => bookings.some((b) => b.tableId === tableId && b.startAt < endAt && b.endAt > input.startAt);

      let table: { id: string; label: string; capacity: number } | null = input.tableId
        ? r.tables.find((t) => t.id === input.tableId && t.active) ?? null
        : null;
      const requestedId = table?.id;
      if (table && (table.capacity < input.partySize || conflicts(requestedId!))) {
        table = null; // requested table no longer suitable - fall back to best free table
      }
      table ??= pickTable(r.tables, bookings, input.partySize, window);
      if (!table) {
        throw new BusinessError(`No table for ${input.partySize} is free at that time. Please choose another slot.`);
      }

      const created = await tx.reservation.create({
        data: {
          customerId: input.customerId,
          restaurantId: r.id,
          tableId: table.id,
          startAt: input.startAt,
          endAt,
          partySize: input.partySize,
          notes: (input.notes ?? "").slice(0, 300),
          source: input.source ?? "DIRECT",
          depositPerGuest: r.depositPerGuest,
        },
      });
      await notify(
        input.customerId,
        "BOOKING",
        "Reservation confirmed",
        `${r.name} - table ${table.label} for ${input.partySize}, ${fmtDateTime(input.startAt)}.`,
        `/reservations/${created.id}`,
        tx,
      );
      await notify(
        r.ownerId,
        "BOOKING",
        "New reservation",
        `Party of ${input.partySize} at ${fmtDateTime(input.startAt)} (table ${table.label}).`,
        "/partner/reservations",
        tx,
      );
      await logActivity(input.customerId, "RESERVATION_CREATE", "Reservation", created.id, `${r.name} · party ${input.partySize} · ${fmtDateTime(input.startAt)} · ${input.source ?? "DIRECT"}`, tx);
      return created;
    });
    // After commit, without holding up the response; email failures never affect the booking
    await ensurePass(reservation.id);
    inBackground(() => sendBookingEmails(reservation.id));
    return ok(reservation);
  } catch (err) {
    if (err instanceof BusinessError) return fail(err.message);
    if (isWriteConflict(err)) return fail(BUSY_MESSAGE);
    throw err;
  }
}

/** Customer change of time or party size, subject to the restaurant's cutoff policy. */
export async function modifyReservation(
  reservationId: string,
  customer: User,
  newStartAt: Date,
  newPartySize: number,
): Promise<Result<Reservation>> {
  if (!Number.isInteger(newPartySize) || newPartySize < 1 || newPartySize > MAX_PARTY) {
    return fail(`Party size must be between 1 and ${MAX_PARTY}.`);
  }
  if (newStartAt <= new Date()) return fail("Please choose a time in the future.");
  if (newStartAt.getTime() > Date.now() + 90 * 86_400_000) return fail("Bookings open up to 90 days ahead.");
  const target = await prisma.reservation.findUnique({ where: { id: reservationId }, select: { restaurantId: true, customerId: true } });
  if (!target || target.customerId !== customer.id) return fail("Reservation not found.");
  try {
    const updated = await withLock([restaurantLockKey(target.restaurantId), customerLockKey(customer.id)], async (tx) => {
      await lockRow(tx, "Reservation", reservationId); // no check-in or cancellation can slip in between
      const res = await tx.reservation.findUnique({
        where: { id: reservationId },
        include: { restaurant: { include: { tables: true } } },
      });
      if (!res || res.customerId !== customer.id) throw new BusinessError("Reservation not found.");
      if (res.status !== "CONFIRMED") throw new BusinessError("Only confirmed reservations can be changed.");
      const r = res.restaurant;
      if (minutesBetween(new Date(), res.startAt) < r.cancelCutoffMin) {
        throw new BusinessError(`Changes are allowed up to ${r.cancelCutoffMin} minutes before the booking.`);
      }
      if (r.status !== "APPROVED") throw new BusinessError("This restaurant is not accepting changes right now.");
      if (!r.acceptingBookings) {
        throw new BusinessError(r.pauseNote ? `Online bookings are paused: ${r.pauseNote}` : "Online bookings are paused at this restaurant right now.");
      }
      if (!withinService(newStartAt, r.diningMinutes, r.openTime, r.closeTime)) {
        throw new BusinessError("That time is outside the restaurant's opening hours.");
      }
      // A new time clears a running-late report; a change of party size keeps it and its longer hold.
      const moved = newStartAt.getTime() !== res.startAt.getTime();
      const late = moved ? 0 : res.lateByMin;
      const endAt = addMinutes(newStartAt, r.diningMinutes + late);
      // Same rule as a new booking: the diner cannot hold two overlapping reservations.
      const clash = await tx.reservation.findFirst({
        where: {
          customerId: customer.id,
          id: { not: res.id },
          status: { in: ACTIVE_STATUSES },
          startAt: { lt: endAt },
          endAt: { gt: newStartAt },
        },
        include: { restaurant: { select: { name: true } } },
      });
      if (clash) {
        throw new BusinessError(`You already have a booking at ${clash.restaurant.name} at ${fmtDateTime(clash.startAt)} that overlaps this time.`);
      }
      const bookings = await bookingsBetween(tx, r.id, addMinutes(newStartAt, -NEIGHBOUR_WINDOW_MIN), addMinutes(endAt, NEIGHBOUR_WINDOW_MIN), res.id);
      const current = r.tables.find((t) => t.id === res.tableId);
      const keepCurrent =
        current &&
        current.active &&
        current.capacity >= newPartySize &&
        !bookings.some((b) => b.tableId === current.id && b.startAt < endAt && b.endAt > newStartAt);
      const table = keepCurrent ? current : pickTable(r.tables, bookings, newPartySize, { startAt: newStartAt, endAt });
      if (!table) throw new BusinessError(`No table for ${newPartySize} is free at that time.`);
      const result = await tx.reservation.update({
        where: { id: res.id },
        data: { startAt: newStartAt, endAt, qrExpiresAt: endAt, partySize: newPartySize, tableId: table.id, ...(moved ? { lateByMin: 0, lateReportedAt: null } : {}) },
      });
      // Courses the kitchen has not started keep their place relative to the arrival.
      const shiftMs = newStartAt.getTime() - addMinutes(res.startAt, res.lateByMin - late).getTime();
      if (shiftMs !== 0) {
        const by = (d: Date) => new Date(d.getTime() + shiftMs);
        const tasks = await tx.servingTask.findMany({ where: { status: "PENDING", order: { reservationId: res.id, status: { in: ["CONFIRMED", "PREPARING"] } } } });
        for (const t of tasks) {
          await tx.servingTask.update({
            where: { id: t.id },
            data: { targetServeAt: by(t.targetServeAt), suggestedStartAt: by(t.suggestedStartAt), overrideStartAt: t.overrideStartAt ? by(t.overrideStartAt) : null },
          });
        }
        // The order's own time is not moved by a late report, so it follows the booked time only.
        const bookedShift = newStartAt.getTime() - res.startAt.getTime();
        for (const o of await tx.order.findMany({ where: { reservationId: res.id, status: "CONFIRMED", targetServeAt: { not: null } } })) {
          await tx.order.update({ where: { id: o.id }, data: { targetServeAt: new Date(o.targetServeAt!.getTime() + bookedShift) } });
        }
      }
      await notify(
        r.ownerId,
        "BOOKING",
        "Reservation changed",
        `Now party of ${newPartySize} at ${fmtDateTime(newStartAt)} (table ${table.label}).`,
        "/partner/reservations",
        tx,
      );
      await logActivity(customer.id, "RESERVATION_MODIFY", "Reservation", res.id, `${r.name} → party ${newPartySize} · ${fmtDateTime(newStartAt)}`, tx);
      return result;
    });
    await settlePayments(updated.id, "party size changed");
    return ok(updated);
  } catch (err) {
    if (err instanceof BusinessError) return fail(err.message);
    if (isWriteConflict(err)) return fail(BUSY_MESSAGE);
    throw err;
  }
}

/** Cancels a reservation (customer, owning partner or admin) and starts cancellation recovery. */
export async function cancelReservation(reservationId: string, actor: User): Promise<Result<Reservation>> {
  const res = await prisma.reservation.findUnique({
    where: { id: reservationId },
    include: { restaurant: true },
  });
  if (!res) return fail("Reservation not found.");
  const isCustomer = res.customerId === actor.id;
  const isOwner = actor.role === "PARTNER" && res.restaurant.ownerId === actor.id;
  const isAdmin = actor.role === "ADMIN";
  if (!isCustomer && !isOwner && !isAdmin) return fail("You cannot cancel this reservation.");
  if (res.status !== "CONFIRMED") return fail("Only confirmed reservations can be cancelled.");
  if (isCustomer && !isOwner && minutesBetween(new Date(), res.startAt) < res.restaurant.cancelCutoffMin) {
    return fail(`Online cancellation closes ${res.restaurant.cancelCutoffMin} minutes before the booking. Please call the restaurant.`);
  }

  let updated: Reservation;
  try {
    updated = await cancelTx(res, actor, isCustomer);
  } catch (err) {
    if (err instanceof BusinessError) return fail(err.message);
    if (isWriteConflict(err)) return fail(BUSY_MESSAGE);
    throw err;
  }

  await settlePayments(res.id, "reservation cancelled");
  if (res.startAt > new Date()) await triggerRecovery(res.id);
  return ok(updated);
}

function cancelTx(res: Reservation & { restaurant: Restaurant }, actor: User, isCustomer: boolean): Promise<Reservation> {
  return prisma.$transaction(async (tx) => {
    const changed = await tx.reservation.updateMany({ where: { id: res.id, status: "CONFIRMED" }, data: { status: "CANCELLED", ...REVOKED_PASS } });
    if (changed.count === 0) throw new BusinessError("This reservation was just updated. Refresh and try again.");
    const r = await tx.reservation.findUniqueOrThrow({ where: { id: res.id } });
    await tx.order.updateMany({ where: { reservationId: res.id, status: "CONFIRMED" }, data: { status: "CANCELLED" } });
    if (isCustomer) {
      await notify(res.restaurant.ownerId, "CANCELLATION", "Reservation cancelled", `Party of ${res.partySize} at ${fmtDateTime(res.startAt)} cancelled by the customer.`, "/partner/reservations", tx);
    } else {
      await notify(res.customerId, "CANCELLATION", "Reservation cancelled", `${res.restaurant.name} cancelled your booking for ${fmtDateTime(res.startAt)}.`, "/dashboard", tx);
    }
    await logActivity(actor.id, "RESERVATION_CANCEL", "Reservation", res.id, `${res.restaurant.name} · ${fmtDateTime(res.startAt)} · by ${isCustomer ? "customer" : actor.role.toLowerCase()}`, tx);
    return r;
  });
}

/**
 * Kills the QR pass. The nonce goes, so the code can never be shown again. The hash stays only so
 * the scanner can answer "cancelled" instead of "unknown code"; the status check refuses it either way.
 */
const REVOKED_PASS = { qrNonce: null };

const PARTNER_TRANSITIONS: Record<string, string[]> = {
  CONFIRMED: ["SEATED", "NO_SHOW"], // checking in goes through services/checkin.ts
  CHECKED_IN: ["SEATED"],
  SEATED: ["COMPLETED"],
};

/**
 * Diner reports running late (or corrects an earlier report). The booked time stays; the table hold
 * is extended by the delay after a server re-check that the table (or another free one) is free for
 * the longer window, and pre-order courses the kitchen has not started move by the same amount.
 */
export async function reportRunningLate(reservationId: string, customer: User, newLateMin: number): Promise<Result<Reservation>> {
  const target = await prisma.reservation.findUnique({ where: { id: reservationId }, select: { restaurantId: true, customerId: true } });
  if (!target || target.customerId !== customer.id) return fail("Reservation not found.");
  try {
    const updated = await withLock(restaurantLockKey(target.restaurantId), async (tx) => {
      await lockRow(tx, "Reservation", reservationId);
      const res = await tx.reservation.findUnique({
        where: { id: reservationId },
        include: { restaurant: { include: { tables: true } }, table: true },
      });
      if (!res || res.customerId !== customer.id) throw new BusinessError("Reservation not found.");
      const now = new Date();
      if (!canReportLate(res.status, res.startAt, res.lateByMin, now)) {
        throw new BusinessError("Delays can be reported from an hour before your booking until shortly after it starts.");
      }
      const invalid = lateRequestError(res.startAt, newLateMin, now);
      if (invalid) throw new BusinessError(invalid);
      if (newLateMin === res.lateByMin) return res;

      const r = res.restaurant;
      const hold = lateHold(res.startAt, res.endAt, res.lateByMin, newLateMin);
      const arrival = expectedArrival(res.startAt, newLateMin);
      if (newLateMin > res.lateByMin && !withinService(arrival, minutesBetween(arrival, hold.endAt), r.openTime, r.closeTime)) {
        throw new BusinessError(`${r.name} closes too soon to hold the table that long. Please call the restaurant.`);
      }

      // Rule 1 (no overlapping bookings), re-checked on the server for the longer hold.
      const bookings = await bookingsBetween(tx, r.id, addMinutes(hold.startAt, -NEIGHBOUR_WINDOW_MIN), addMinutes(hold.endAt, NEIGHBOUR_WINDOW_MIN), res.id);
      const clashes = (tableId: string) => bookings.some((b) => b.tableId === tableId && b.startAt < hold.endAt && b.endAt > hold.startAt);
      let table = res.table;
      if (clashes(table.id)) {
        const other = pickTable(r.tables, bookings, res.partySize, hold);
        if (!other) {
          const next = bookings
            .filter((b) => b.tableId === res.tableId && b.startAt >= res.startAt)
            .sort((a, b) => a.startAt.getTime() - b.startAt.getTime())[0];
          throw new BusinessError(
            `Table ${res.table.label} is booked again from ${next ? fmtTime(next.startAt) : "later"} and no other table is free. ` +
              "Try a shorter delay or call the restaurant.",
          );
        }
        table = r.tables.find((t) => t.id === other.id) ?? table;
      }

      const result = await tx.reservation.update({
        where: { id: res.id },
        data: { endAt: hold.endAt, qrExpiresAt: hold.endAt, tableId: table.id, lateByMin: newLateMin, lateReportedAt: newLateMin > 0 ? now : null },
      });

      // Courses not yet started follow the guest; ones already cooking stay where they are.
      const shift = newLateMin - res.lateByMin;
      const tasks = await tx.servingTask.findMany({
        where: { status: "PENDING", order: { reservationId: res.id, status: { in: ["CONFIRMED", "PREPARING"] } } },
      });
      for (const t of tasks) {
        await tx.servingTask.update({
          where: { id: t.id },
          data: {
            targetServeAt: addMinutes(t.targetServeAt, shift),
            suggestedStartAt: addMinutes(t.suggestedStartAt, shift),
            overrideStartAt: t.overrideStartAt ? addMinutes(t.overrideStartAt, shift) : null,
          },
        });
      }

      const moved = table.id !== res.tableId ? ` Moved to table ${table.label}.` : "";
      const courses = tasks.length ? ` ${tasks.length} pre-order course${tasks.length === 1 ? "" : "s"} retimed.` : "";
      await notify(
        r.ownerId,
        "BOOKING",
        newLateMin > 0 ? `Guest running ${newLateMin} min late` : "Guest back on time",
        `${customer.name}, party of ${res.partySize}, booked ${fmtTime(res.startAt)}: now expected ${fmtTime(arrival)} (reported by the guest).${moved}${courses}`,
        "/partner/reservations",
        tx,
      );
      await logActivity(customer.id, "RESERVATION_LATE", "Reservation", res.id, `${r.name} · +${newLateMin} min`, tx);
      return result;
    });
    return ok(updated);
  } catch (err) {
    if (err instanceof BusinessError) return fail(err.message);
    if (isWriteConflict(err)) return fail(BUSY_MESSAGE);
    throw err;
  }
}

export async function setReservationStatus(reservationId: string, restaurantId: string, status: string, staffId: string): Promise<Result> {
  const res = await prisma.reservation.findUnique({ where: { id: reservationId } });
  if (!res || res.restaurantId !== restaurantId) return fail("Reservation not found.");
  if (!(PARTNER_TRANSITIONS[res.status] ?? []).includes(status)) {
    return fail(`Cannot change a ${res.status.toLowerCase()} reservation to ${status.toLowerCase()}.`);
  }
  const now = new Date();
  if (status === "SEATED" && res.status === "CONFIRMED" && !canSeatNow(res.startAt, res.endAt, now)) {
    return fail(
      now < res.startAt
        ? `This party can be seated from ${fmtDateTime(addMinutes(res.startAt, -SEAT_EARLY_MIN))}.`
        : "This booking has already ended. Mark it as a no-show instead.",
    );
  }
  if (status === "NO_SHOW" && !canMarkNoShow(res.startAt, now, res.lateByMin)) {
    return fail(
      res.lateByMin > 0
        ? `The guest reported running ${res.lateByMin} min late. A no-show can be recorded after ${fmtDateTime(expectedArrival(res.startAt, res.lateByMin))}.`
        : `A no-show can be recorded after the booked time (${fmtDateTime(res.startAt)}).`,
    );
  }
  // Seating a guest who was not scanned also records their arrival.
  const extra =
    status === "SEATED"
      ? { seatedAt: now, ...(res.checkedInAt ? {} : { checkedInAt: now, checkedInById: staffId }) }
      : status === "NO_SHOW"
        ? REVOKED_PASS
        : {};
  // Conditional update: a concurrent status change cannot be overwritten.
  const changed = await prisma.reservation.updateMany({ where: { id: res.id, status: res.status }, data: { status, ...extra } });
  if (changed.count === 0) return fail("This reservation was just updated by someone else. Refresh and try again.");
  if (status === "NO_SHOW") {
    // Pre-orders the kitchen has not started are released for a no-show.
    await prisma.order.updateMany({ where: { reservationId: res.id, status: "CONFIRMED" }, data: { status: "CANCELLED" } });
    // The deposit is kept for a no-show; pre-orders the kitchen had not started go back.
    await settlePayments(res.id, "no-show: unstarted pre-order");
  }
  if (status === "COMPLETED") {
    await notify(res.customerId, "BOOKING", "Thanks for dining", "How was your meal? You can now leave a review.", `/restaurants/${res.restaurantId}#reviews`);
  }
  return ok(undefined);
}
