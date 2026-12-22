import { parseHM } from "../logic/time";
import { fmtHM } from "../format";

export type OperatingState = "open" | "closed" | "paused" | "unlisted";

export interface OperatingStatus {
  state: OperatingState;
  /** Short label for the status pill, e.g. "Open". */
  label: string;
  /** Longer detail, e.g. "until 11:00 pm". */
  detail: string;
}

/**
 * Whether the restaurant is serving right now, from its declared opening hours, listing status
 * and the "accepting online bookings" switch. Handles hours that run past midnight (22:00-02:00).
 */
export function operatingStatus(
  r: { status: string; acceptingBookings: boolean; openTime: string; closeTime: string },
  now = new Date(),
): OperatingStatus {
  if (r.status !== "APPROVED") {
    return { state: "unlisted", label: r.status === "PENDING" ? "Pending approval" : r.status === "DRAFT" ? "Draft" : r.status === "SUSPENDED" ? "Suspended" : "Not listed", detail: "Diners cannot book yet" };
  }
  const open = parseHM(r.openTime);
  const close = parseHM(r.closeTime);
  const mins = now.getHours() * 60 + now.getMinutes();
  const overnight = close <= open;
  const isOpen = overnight ? mins >= open || mins < close : mins >= open && mins < close;
  if (!r.acceptingBookings) {
    return { state: "paused", label: "Bookings paused", detail: isOpen ? `Open until ${fmtHM(r.closeTime)}` : `Opens ${fmtHM(r.openTime)}` };
  }
  return isOpen
    ? { state: "open", label: "Open", detail: `until ${fmtHM(r.closeTime)}` }
    : { state: "closed", label: "Closed", detail: `opens ${fmtHM(r.openTime)}` };
}

/** "Good morning" / "Good afternoon" / "Good evening" for the restaurant's local clock. */
export function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

/** Percentage change, or null when there is nothing to compare against. */
export function deltaPct(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return ((current - previous) / previous) * 100;
}
