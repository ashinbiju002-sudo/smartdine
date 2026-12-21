// When staff may change a booking's status. Pure, so pages and the service share one rule.

import { addMinutes } from "./time";

/** Guests may be seated this many minutes before their booked time (early arrivals). */
export const SEAT_EARLY_MIN = 60;

/** Whether staff can seat this booking now: from SEAT_EARLY_MIN before the start until it ends. */
export function canSeatNow(startAt: Date, endAt: Date, now = new Date()): boolean {
  return now >= addMinutes(startAt, -SEAT_EARLY_MIN) && now < endAt;
}

/**
 * A booking can only be marked a no-show once its start time has passed, and, when the diner
 * reported running late, once the reported arrival time has passed too.
 */
export function canMarkNoShow(startAt: Date, now = new Date(), lateByMin = 0): boolean {
  return now >= addMinutes(startAt, Math.max(0, lateByMin));
}
