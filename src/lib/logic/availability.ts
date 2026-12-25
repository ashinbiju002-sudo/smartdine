import { addMinutes, combineDateTime, parseHM, toDateInput } from "./time";

export interface Interval {
  startAt: Date;
  endAt: Date;
}

export interface TableLite {
  id: string;
  label: string;
  capacity: number;
  active: boolean;
}

export interface BookingLite extends Interval {
  tableId: string;
  /** Reservation status when known; SEATED marks the table occupied on the floor plan. */
  status?: string;
}

/** Half-open interval overlap: [aStart, aEnd) and [bStart, bEnd). Back-to-back bookings do not overlap. */
export function overlaps(a: Interval, b: Interval): boolean {
  return a.startAt.getTime() < b.endAt.getTime() && b.startAt.getTime() < a.endAt.getTime();
}

/**
 * All reservable start times for a day: every `slotMinutes` from opening until the
 * last start that still allows `diningMinutes` before closing. Supports closing after midnight.
 */
export function slotTimes(
  date: string,
  openTime: string,
  closeTime: string,
  slotMinutes: number,
  diningMinutes: number,
): Date[] {
  const open = combineDateTime(date, openTime);
  if (!open || slotMinutes <= 0) return [];
  let closeOffset = parseHM(closeTime) - parseHM(openTime);
  if (closeOffset <= 0) closeOffset += 24 * 60;
  const slots: Date[] = [];
  for (let t = 0; t + diningMinutes <= closeOffset; t += slotMinutes) {
    slots.push(addMinutes(open, t));
  }
  return slots;
}

/** True when the requested window lies inside the restaurant's opening hours for that date. */
export function withinHours(
  startAt: Date,
  diningMinutes: number,
  date: string,
  openTime: string,
  closeTime: string,
): boolean {
  const open = combineDateTime(date, openTime);
  if (!open) return false;
  let closeOffset = parseHM(closeTime) - parseHM(openTime);
  if (closeOffset <= 0) closeOffset += 24 * 60;
  const close = addMinutes(open, closeOffset);
  return startAt >= open && addMinutes(startAt, diningMinutes) <= close;
}

/**
 * True when the window fits any service, including one that opened the evening before and runs past
 * midnight: 00:30 on Sunday belongs to Saturday's 18:00-02:00.
 */
export function withinService(startAt: Date, minutes: number, openTime: string, closeTime: string): boolean {
  const dayBefore = new Date(startAt.getFullYear(), startAt.getMonth(), startAt.getDate() - 1);
  return [startAt, dayBefore].some((d) => withinHours(startAt, minutes, toDateInput(d), openTime, closeTime));
}

const previousDay = (d: Date) => toDateInput(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1));

type Hours = { openTime: string; closeTime: string; slotMinutes: number; diningMinutes: number };

/**
 * Start times still bookable for `date`. Today also includes what is left of the service that opened
 * the evening before: at 00:10 the 00:30 and 01:00 tables of an 18:00-02:00 restaurant can be booked.
 */
export function upcomingSlots(r: Hours, date: string, now: Date): Date[] {
  const days = date === toDateInput(now) ? [previousDay(now), date] : [date];
  return days.flatMap((d) => slotTimes(d, r.openTime, r.closeTime, r.slotMinutes, r.diningMinutes)).filter((s) => s > now);
}

/** Last seating time of the service running at `now` (it may have opened yesterday), or null when closed for seating. */
export function currentLastSeating(r: Hours, now: Date): Date | null {
  for (const d of [previousDay(now), toDateInput(now)]) {
    const open = combineDateTime(d, r.openTime);
    if (!open) continue;
    let length = parseHM(r.closeTime) - parseHM(r.openTime);
    if (length <= 0) length += 24 * 60;
    const last = addMinutes(open, length - r.diningMinutes);
    if (now >= open && now <= last) return last;
  }
  return null;
}

export function freeTables(tables: TableLite[], bookings: BookingLite[], window: Interval): TableLite[] {
  return tables.filter(
    (t) => t.active && !bookings.some((b) => b.tableId === t.id && overlaps(b, window)),
  );
}

/** Gaps (minutes) left free on a table directly before and after the window. Infinity = no neighbour. */
export function idleGaps(tableId: string, bookings: BookingLite[], window: Interval): { before: number; after: number } {
  let before = Infinity;
  let after = Infinity;
  for (const b of bookings) {
    if (b.tableId !== tableId) continue;
    if (b.endAt.getTime() <= window.startAt.getTime()) {
      before = Math.min(before, (window.startAt.getTime() - b.endAt.getTime()) / 60_000);
    } else if (b.startAt.getTime() >= window.endAt.getTime()) {
      after = Math.min(after, (b.startAt.getTime() - window.endAt.getTime()) / 60_000);
    }
  }
  return { before, after };
}

/**
 * Idle minutes this booking would strand next to neighbouring bookings: a gap shorter than a
 * full turn cannot be sold to another party. Back-to-back (0) and long gaps waste nothing.
 */
function gapWaste(tableId: string, bookings: BookingLite[], window: Interval, turnMinutes: number): { waste: number; closest: number } {
  const { before, after } = idleGaps(tableId, bookings, window);
  const waste = (g: number) => (g > 0 && g < turnMinutes ? g : 0);
  return { waste: waste(before) + waste(after), closest: Math.min(before, after) };
}

/**
 * Smart table allocation (FR-05). Among free active tables that fit the party it chooses:
 *  1. the fewest empty seats (keeps large tables free for large groups), then
 *  2. the table where the booking strands the least unsellable idle time next to other bookings,
 *  3. the table with the closest neighbouring booking (packs bookings back to back), then
 *  4. label order, for deterministic results.
 * Pass bookings from a window wider than the request so neighbouring bookings are known.
 */
export function pickTable(
  tables: TableLite[],
  bookings: BookingLite[],
  partySize: number,
  window: Interval,
): TableLite | null {
  const turn = (window.endAt.getTime() - window.startAt.getTime()) / 60_000;
  const candidates = freeTables(tables, bookings, window)
    .filter((t) => t.capacity >= partySize)
    .map((t) => ({ t, ...gapWaste(t.id, bookings, window, turn) }))
    .sort(
      (a, b) =>
        a.t.capacity - b.t.capacity ||
        a.waste - b.waste ||
        (a.closest === b.closest ? 0 : a.closest < b.closest ? -1 : 1) ||
        a.t.label.localeCompare(b.t.label),
    );
  return candidates[0]?.t ?? null;
}

export type TableState = "FREE" | "BOOKED" | "OCCUPIED" | "TOO_SMALL" | "INACTIVE";

/** Per-table state for one window, for the interactive floor plan. */
export function tableStates(
  tables: TableLite[],
  bookings: BookingLite[],
  partySize: number,
  window: Interval,
): { id: string; state: TableState }[] {
  return tables.map((t) => {
    if (!t.active) return { id: t.id, state: "INACTIVE" as const };
    const clashing = bookings.filter((b) => b.tableId === t.id && overlaps(b, window));
    if (clashing.some((b) => b.status === "SEATED")) return { id: t.id, state: "OCCUPIED" as const };
    if (clashing.length) return { id: t.id, state: "BOOKED" as const };
    if (t.capacity < partySize) return { id: t.id, state: "TOO_SMALL" as const };
    return { id: t.id, state: "FREE" as const };
  });
}

/**
 * Earliest time at or after `from` when a table that fits the party is free for a full turn,
 * computed from actual bookings (used for walk-in wait estimates). Candidate start times are
 * `from` and every booking end. Returns null when nothing fits before `latest`.
 */
export function nextFreeAt(
  tables: TableLite[],
  bookings: BookingLite[],
  partySize: number,
  from: Date,
  turnMinutes: number,
  latest?: Date,
): { at: Date; table: TableLite } | null {
  const candidates = [from, ...bookings.map((b) => b.endAt).filter((e) => e > from)].sort((a, b) => a.getTime() - b.getTime());
  for (const at of candidates) {
    if (latest && at > latest) break;
    const table = pickTable(tables, bookings, partySize, { startAt: at, endAt: addMinutes(at, turnMinutes) });
    if (table) return { at, table };
  }
  return null;
}

export interface SlotOption {
  startAt: Date;
  endAt: Date;
  table: TableLite | null;
  freeFittingTables: number;
}

export function slotOptions(
  slots: Date[],
  tables: TableLite[],
  bookings: BookingLite[],
  partySize: number,
  diningMinutes: number,
): SlotOption[] {
  return slots.map((startAt) => {
    const window = { startAt, endAt: addMinutes(startAt, diningMinutes) };
    const fitting = freeTables(tables, bookings, window).filter((t) => t.capacity >= partySize);
    return {
      ...window,
      table: pickTable(tables, bookings, partySize, window),
      freeFittingTables: fitting.length,
    };
  });
}

/** Largest party any single active table can seat. */
export function maxCapacity(tables: TableLite[]): number {
  return tables.filter((t) => t.active).reduce((m, t) => Math.max(m, t.capacity), 0);
}
