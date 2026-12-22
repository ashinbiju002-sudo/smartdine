// FR-12 Intelligent Cancellation Recovery.
// Cancelled slot -> compatible waiting customer gets a time-limited offer -> on acceptance
// availability is re-checked inside a transaction before the reservation is assigned.

import { prisma } from "../db";
import { addMinutes } from "../logic/time";
import { findCompatibleEntry } from "../logic/queue";
import { pickTable } from "../logic/availability";
import { notify } from "../notify";
import { fmtDateTime } from "../format";
import { BusinessError, fail, ok, type Result } from "../result";
import { isWriteConflict, withLock } from "../lock";
import { inBackground } from "../background";
import { ACTIVE_STATUSES } from "../logic/status";
import { bookingsBetween, customerLockKey, restaurantLockKey } from "./reservations";
import { queueSince } from "./queue";
import { sendBookingEmails } from "./bookingEmails";
import { ensurePass } from "./qrPass";

async function offerNext(reservationId: string): Promise<void> {
  const res = await prisma.reservation.findUnique({
    where: { id: reservationId },
    include: { table: true, restaurant: true },
  });
  if (!res || res.status !== "CANCELLED" || res.startAt <= new Date()) return;
  if (res.restaurant.status !== "APPROVED") return; // no new guests for a hidden restaurant

  const offers = await prisma.cancellationOffer.findMany({ where: { reservationId } });
  if (offers.some((o) => o.status === "PENDING" || o.status === "ACCEPTED")) return;

  const entries = await prisma.waitlistEntry.findMany({
    where: { restaurantId: res.restaurantId, status: "WAITING", createdAt: { gte: queueSince() } },
  });
  const entry = findCompatibleEntry(
    entries,
    { startAt: res.startAt, capacity: res.table.capacity },
    offers.map((o) => o.customerId),
  );
  if (!entry) {
    if (offers.length === 0) {
      await notify(res.restaurant.ownerId, "CANCELLATION", "Slot released", `Table ${res.table.label} at ${fmtDateTime(res.startAt)} is free. No compatible waitlist customer was found.`, "/partner");
    }
    return;
  }

  await prisma.$transaction(async (tx) => {
    // Claim the waitlist entry atomically so two recoveries can't offer to the same party.
    const claimed = await tx.waitlistEntry.updateMany({
      where: { id: entry.id, status: "WAITING" },
      data: { status: "OFFERED" },
    });
    if (claimed.count === 0) return;
    // Never later than the slot itself.
    const expiresAt = new Date(Math.min(addMinutes(new Date(), res.restaurant.offerWindowMin).getTime(), res.startAt.getTime()));
    await tx.cancellationOffer.create({
      data: {
        reservationId: res.id,
        restaurantId: res.restaurantId,
        tableId: res.tableId,
        waitlistEntryId: entry.id,
        customerId: entry.customerId,
        startAt: res.startAt,
        endAt: res.endAt,
        expiresAt,
      },
    });
    await notify(
      entry.customerId,
      "CANCELLATION",
      "A table opened up for you",
      `${res.restaurant.name} has a table at ${fmtDateTime(res.startAt)}. Accept within ${res.restaurant.offerWindowMin} minutes.`,
      "/dashboard",
      tx,
    );
    await notify(res.restaurant.ownerId, "CANCELLATION", "Recovery offer sent", `Released slot at ${fmtDateTime(res.startAt)} offered to the next compatible waitlist party.`, "/partner", tx);
  });
}

export async function triggerRecovery(reservationId: string): Promise<void> {
  await offerNext(reservationId);
}

/** Expires overdue offers and moves each slot to the next compatible customer. Called lazily on page loads. */
export async function processExpiredOffers(restaurantId?: string): Promise<void> {
  const expired = await prisma.cancellationOffer.findMany({
    where: { status: "PENDING", expiresAt: { lt: new Date() }, ...(restaurantId ? { restaurantId } : {}) },
  });
  for (const offer of expired) {
    const changed = await prisma.$transaction(async (tx) => {
      const u = await tx.cancellationOffer.updateMany({
        where: { id: offer.id, status: "PENDING" },
        data: { status: "EXPIRED", respondedAt: new Date() },
      });
      if (u.count === 0) return false;
      await tx.waitlistEntry.updateMany({ where: { id: offer.waitlistEntryId, status: "OFFERED" }, data: { status: "WAITING" } });
      await notify(offer.customerId, "CANCELLATION", "Table offer expired", `The offer for ${fmtDateTime(offer.startAt)} expired. You are still in the queue.`, "/dashboard", tx);
      return true;
    });
    if (changed) await offerNext(offer.reservationId);
  }
}

export async function acceptOffer(offerId: string, userId: string): Promise<Result<string>> {
  await processExpiredOffers();
  const target = await prisma.cancellationOffer.findUnique({ where: { id: offerId }, select: { restaurantId: true, customerId: true } });
  if (!target || target.customerId !== userId) return fail("Offer not found.");
  try {
    const reservationId = await withLock([restaurantLockKey(target.restaurantId), customerLockKey(userId)], async (tx) => {
      const offer = await tx.cancellationOffer.findUnique({
        where: { id: offerId },
        include: { restaurant: { include: { tables: true } }, waitlistEntry: true },
      });
      if (!offer || offer.customerId !== userId) throw new BusinessError("Offer not found.");
      if (offer.status !== "PENDING") throw new BusinessError("This offer is no longer open.");
      if (offer.expiresAt < new Date()) throw new BusinessError("This offer has expired.");
      // The same rules as any new booking.
      if (offer.startAt <= new Date()) throw new BusinessError("This offer has expired: the slot has already started.");
      if (offer.restaurant.status !== "APPROVED" || !offer.restaurant.acceptingBookings) {
        throw new BusinessError("This restaurant is not accepting bookings right now.");
      }
      const own = await tx.reservation.findFirst({
        where: { customerId: userId, status: { in: ACTIVE_STATUSES }, startAt: { lt: offer.endAt }, endAt: { gt: offer.startAt } },
        include: { restaurant: { select: { name: true } } },
      });
      if (own) throw new BusinessError(`You already have a booking at ${own.restaurant.name} at ${fmtDateTime(own.startAt)} that overlaps this time.`);

      // Re-check availability atomically before assigning.
      const bookings = await bookingsBetween(tx, offer.restaurantId, offer.startAt, offer.endAt);
      const party = offer.waitlistEntry.partySize;
      const tables = offer.restaurant.tables;
      const original = tables.find((t) => t.id === offer.tableId);
      const table =
        original && original.active && original.capacity >= party && !bookings.some((b) => b.tableId === original.id)
          ? original
          : pickTable(tables, bookings, party, { startAt: offer.startAt, endAt: offer.endAt });

      if (!table) {
        await tx.cancellationOffer.update({ where: { id: offer.id }, data: { status: "FAILED", respondedAt: new Date() } });
        await tx.waitlistEntry.update({ where: { id: offer.waitlistEntryId }, data: { status: "WAITING" } });
        await notify(offer.restaurant.ownerId, "CANCELLATION", "Recovery failed", `Offer for ${fmtDateTime(offer.startAt)} could not be assigned - the slot was taken.`, "/partner", tx);
        return null;
      }

      const created = await tx.reservation.create({
        data: {
          customerId: userId,
          restaurantId: offer.restaurantId,
          tableId: table.id,
          startAt: offer.startAt,
          endAt: offer.endAt,
          partySize: party,
          source: "RECOVERY",
          depositPerGuest: offer.restaurant.depositPerGuest,
        },
      });
      await tx.cancellationOffer.update({ where: { id: offer.id }, data: { status: "ACCEPTED", respondedAt: new Date() } });
      await tx.waitlistEntry.update({ where: { id: offer.waitlistEntryId }, data: { status: "CONVERTED" } });
      await notify(userId, "BOOKING", "Reservation confirmed", `${offer.restaurant.name}, table ${table.label}, ${fmtDateTime(offer.startAt)}.`, `/reservations/${created.id}`, tx);
      await notify(offer.restaurant.ownerId, "CANCELLATION", "Released slot filled", `Waitlist party of ${party} accepted ${fmtDateTime(offer.startAt)} (table ${table.label}).`, "/partner", tx);
      return created.id;
    });
    if (!reservationId) return fail("Sorry - that slot was just taken. You remain in the queue.");
    await ensurePass(reservationId);
    inBackground(() => sendBookingEmails(reservationId));
    return ok(reservationId);
  } catch (err) {
    if (err instanceof BusinessError) return fail(err.message);
    if (isWriteConflict(err)) return fail("Several people are booking right now. Please try again in a moment.");
    throw err;
  }
}

export async function declineOffer(offerId: string, userId: string): Promise<Result> {
  const offer = await prisma.cancellationOffer.findUnique({ where: { id: offerId } });
  if (!offer || offer.customerId !== userId) return fail("Offer not found.");
  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.cancellationOffer.updateMany({
      where: { id: offerId, status: "PENDING" },
      data: { status: "DECLINED", respondedAt: new Date() },
    });
    if (u.count === 0) return false;
    await tx.waitlistEntry.updateMany({ where: { id: offer.waitlistEntryId, status: "OFFERED" }, data: { status: "WAITING" } });
    return true;
  });
  if (!updated) return fail("This offer is no longer open.");
  await offerNext(offer.reservationId);
  return ok(undefined);
}
