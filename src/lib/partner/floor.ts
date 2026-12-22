// Live table states for the partner floor views. Derived only from stored reservations:
// SmartDine has no "cleaning" signal, so a table is available, reserved, occupied or inactive.

export type TableState = "available" | "reserved" | "occupied" | "inactive";

export const RESERVED_LOOKAHEAD_MIN = 120;

interface TableLike {
  id: string;
  active: boolean;
}
interface BookingLike {
  tableId: string;
  status: string;
  startAt: Date;
  endAt: Date;
}

/**
 * - occupied: a party has been checked in and is seated at the table (SEATED);
 * - reserved: a confirmed booking is due now or starts within the next two hours
 *   or a checked-in party is waiting to be seated (the table is not occupied until they sit down);
 * - inactive: taken out of service by the restaurant;
 * - available: none of the above.
 */
export function tableStates(tables: TableLike[], bookings: BookingLike[], now = new Date()): Record<string, TableState> {
  const horizon = now.getTime() + RESERVED_LOOKAHEAD_MIN * 60_000;
  const out: Record<string, TableState> = {};
  for (const t of tables) {
    if (!t.active) {
      out[t.id] = "inactive";
      continue;
    }
    const mine = bookings.filter((b) => b.tableId === t.id);
    // A seated party occupies the table until staff complete the booking, even if it overruns.
    if (mine.some((b) => b.status === "SEATED")) out[t.id] = "occupied";
    else if (mine.some((b) => b.status === "CHECKED_IN")) out[t.id] = "reserved";
    else if (mine.some((b) => b.status === "CONFIRMED" && b.endAt.getTime() > now.getTime() && b.startAt.getTime() < horizon)) out[t.id] = "reserved";
    else out[t.id] = "available";
  }
  return out;
}

export function countStates(states: Record<string, TableState>): Record<TableState, number> {
  const c: Record<TableState, number> = { available: 0, reserved: 0, occupied: 0, inactive: 0 };
  for (const s of Object.values(states)) c[s]++;
  return c;
}

export const STATE_LABEL: Record<TableState, string> = {
  available: "Available",
  reserved: "Reserved",
  occupied: "Occupied",
  inactive: "Out of service",
};
