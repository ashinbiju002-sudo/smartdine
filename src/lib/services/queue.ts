// FR-06 Virtual Waiting Queue.

import type { Restaurant, RestaurantTable, WaitlistEntry } from "@prisma/client";
import { prisma } from "../db";
import { maxCapacity } from "../logic/availability";
import { ruleBasedWait } from "../logic/queue";
import { minutesBetween } from "../logic/time";
import { withLock } from "../lock";
import { notify } from "../notify";
import { fail, ok, type Result } from "../result";

export const OPEN_QUEUE_STATUSES = ["WAITING", "OFFERED", "NOTIFIED"];
/**
 * A queue entry lives for one service. Entries older than this were never closed by staff (the guest
 * left, or service ended); they no longer count as waiting, block a re-join, or receive released tables.
 */
export const QUEUE_TTL_HOURS = 12;
export const queueSince = (now = new Date()) => new Date(now.getTime() - QUEUE_TTL_HOURS * 3_600_000);
/** Prisma filter for entries still in today's queue. */
export const openQueueWhere = (now = new Date()) => ({ status: { in: OPEN_QUEUE_STATUSES }, createdAt: { gte: queueSince(now) } });
export const STAFF_ESTIMATE_FRESH_MIN = 120;

export async function joinQueue(
  customerId: string,
  restaurantId: string,
  partySize: number,
  preferredAt: Date | null,
): Promise<Result<WaitlistEntry>> {
  const r = await prisma.restaurant.findUnique({ where: { id: restaurantId }, include: { tables: true } });
  if (!r || r.status !== "APPROVED") return fail("This restaurant is not accepting queue entries.");
  if (!Number.isInteger(partySize) || partySize < 1) return fail("Enter how many people are in your party.");
  if (partySize > maxCapacity(r.tables)) {
    return fail(`Parties of ${partySize} can't be seated here (largest table seats ${maxCapacity(r.tables)}).`);
  }
  // One at a time per diner, so a double tap cannot add two entries.
  const entry = await withLock(`queue:${restaurantId}:${customerId}`, async () => {
    const existing = await prisma.waitlistEntry.findFirst({ where: { restaurantId, customerId, ...openQueueWhere() } });
    return existing ? null : prisma.waitlistEntry.create({ data: { restaurantId, customerId, partySize, preferredAt } });
  });
  if (!entry) return fail("You are already in this restaurant's queue.");
  await notify(r.ownerId, "QUEUE", "New queue entry", `Party of ${partySize} joined the queue.`, "/partner");
  return ok(entry);
}

export async function leaveQueue(entryId: string, customerId: string): Promise<Result> {
  const u = await prisma.waitlistEntry.updateMany({
    where: { id: entryId, customerId, status: { in: ["WAITING", "NOTIFIED"] } },
    data: { status: "CANCELLED" },
  });
  return u.count ? ok(undefined) : fail("Queue entry not found or already closed.");
}

export interface QueueEstimate {
  position: number;
  ruleBasedMinutes: number;
  staffMinutes: number | null;
  staffUpdatedMinAgo: number | null;
}

/** Position and estimates for an entry. Rule-based estimate is always labelled as such in the UI. */
export async function estimateForEntry(
  entry: WaitlistEntry,
  restaurant: Restaurant & { tables: RestaurantTable[] },
): Promise<QueueEstimate> {
  const ahead = await prisma.waitlistEntry.count({
    where: {
      restaurantId: restaurant.id,
      status: { in: OPEN_QUEUE_STATUSES },
      createdAt: { lt: entry.createdAt, gte: queueSince() },
    },
  });
  const position = ahead + 1;
  const compatible = restaurant.tables.filter((t) => t.active && t.capacity >= entry.partySize).length;
  const fresh =
    restaurant.walkInWaitMin != null &&
    restaurant.walkInWaitAt != null &&
    minutesBetween(restaurant.walkInWaitAt, new Date()) <= STAFF_ESTIMATE_FRESH_MIN;
  return {
    position,
    ruleBasedMinutes: ruleBasedWait(position, compatible, restaurant.diningMinutes),
    staffMinutes: fresh ? restaurant.walkInWaitMin : null,
    staffUpdatedMinAgo: fresh && restaurant.walkInWaitAt ? minutesBetween(restaurant.walkInWaitAt, new Date()) : null,
  };
}

/** Staff actions on a queue entry. */
export async function staffQueueAction(
  entryId: string,
  restaurantId: string,
  action: "notify" | "seat" | "remove",
): Promise<Result> {
  const entry = await prisma.waitlistEntry.findUnique({ where: { id: entryId }, include: { restaurant: true } });
  if (!entry || entry.restaurantId !== restaurantId) return fail("Queue entry not found.");
  if (!["WAITING", "NOTIFIED"].includes(entry.status)) return fail("This entry has an open offer or is closed.");
  // Conditional: an offer or another staff member may have changed the entry since it was read.
  const status = action === "notify" ? "NOTIFIED" : action === "seat" ? "SEATED" : "CANCELLED";
  const changed = await prisma.waitlistEntry.updateMany({ where: { id: entryId, status: entry.status }, data: { status } });
  if (changed.count === 0) return fail("This entry was just updated. Refresh and try again.");
  if (action === "notify") {
    await notify(entry.customerId, "QUEUE", "Your table is ready", `${entry.restaurant.name} is ready to seat your party of ${entry.partySize}. Please come to the host stand.`, "/dashboard");
  } else if (action === "remove") {
    await notify(entry.customerId, "QUEUE", "Removed from queue", `${entry.restaurant.name} closed your queue entry.`, "/dashboard");
  }
  return ok(undefined);
}
