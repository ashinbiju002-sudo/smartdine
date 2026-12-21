// "Running late" rules. Pure, so the diner page, the partner views and the service share them.
//
// A late report never moves the booked time (startAt). It records how late the diner expects to
// be and extends the table hold (endAt) by the same amount, so the party keeps its full dining time.

import { addMinutes } from "./time";

/** Delays a diner can report, in minutes after the booked time. */
export const LATE_OPTIONS = [10, 20, 30, 45] as const;
export const LATE_MAX_MIN = 45;
/** The button appears this many minutes before the booked time. */
export const LATE_OPEN_BEFORE_MIN = 60;
/** ...and stays until this long after the expected arrival. */
export const LATE_GRACE_MIN = 15;

/** Expected arrival: the booked time plus the reported delay. */
export function expectedArrival(startAt: Date, lateByMin: number): Date {
  return addMinutes(startAt, Math.max(0, lateByMin));
}

/** Whether a confirmed booking can report (or change) a delay now. */
export function canReportLate(status: string, startAt: Date, lateByMin: number, now = new Date()): boolean {
  if (status !== "CONFIRMED") return false;
  return now >= addMinutes(startAt, -LATE_OPEN_BEFORE_MIN) && now < addMinutes(expectedArrival(startAt, lateByMin), LATE_GRACE_MIN);
}

/** Checks a requested delay. Returns an error message, or null when it can be applied. */
export function lateRequestError(startAt: Date, newLateMin: number, now = new Date()): string | null {
  if (!Number.isInteger(newLateMin) || newLateMin < 0 || newLateMin > LATE_MAX_MIN) {
    return `Choose a delay of up to ${LATE_MAX_MIN} minutes.`;
  }
  if (newLateMin > 0 && expectedArrival(startAt, newLateMin) <= now) {
    return "That arrival time has already passed. Choose a longer delay.";
  }
  return null;
}

/** The table hold for a booking with a delay: from the booked time until the extended end. */
export function lateHold(startAt: Date, endAt: Date, oldLateMin: number, newLateMin: number): { startAt: Date; endAt: Date } {
  return { startAt, endAt: addMinutes(endAt, newLateMin - oldLateMin) };
}

/** Short label for staff, e.g. "+20 min · reported 18:42". */
export function lateLabel(lateByMin: number, reportedAt: Date | null, fmt: (d: Date) => string): string | null {
  if (lateByMin <= 0) return null;
  return `+${lateByMin} min${reportedAt ? ` · reported ${fmt(reportedAt)}` : ""}`;
}
