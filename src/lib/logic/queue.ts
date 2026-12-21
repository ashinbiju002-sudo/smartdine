// FR-06 Virtual queue and FR-12 cancellation recovery matching.

/**
 * Rule-based wait estimate (labelled in the UI): parties ahead are served in waves across
 * the tables that can seat them; each wave takes about half a table turn on average.
 */
export function ruleBasedWait(position: number, compatibleTables: number, turnMinutes: number): number {
  if (position <= 0) return 0;
  const waves = Math.ceil(position / Math.max(1, compatibleTables));
  return waves * Math.max(5, Math.round(turnMinutes / 2));
}

export interface WaitingEntry {
  id: string;
  customerId: string;
  partySize: number;
  preferredAt: Date | null;
  createdAt: Date;
  status: string;
}

export const PREFERRED_TIME_TOLERANCE_MIN = 60;

/**
 * First compatible waiting customer in queue order: party fits the released table, preferred
 * time (if any) is within tolerance, and the customer was not already offered this slot.
 */
export function findCompatibleEntry(
  entries: WaitingEntry[],
  slot: { startAt: Date; capacity: number },
  excludeCustomerIds: string[] = [],
  toleranceMin = PREFERRED_TIME_TOLERANCE_MIN,
): WaitingEntry | null {
  const sorted = [...entries].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  for (const e of sorted) {
    if (e.status !== "WAITING") continue;
    if (excludeCustomerIds.includes(e.customerId)) continue;
    if (e.partySize > slot.capacity) continue;
    if (e.preferredAt) {
      const diff = Math.abs(e.preferredAt.getTime() - slot.startAt.getTime()) / 60_000;
      if (diff > toleranceMin) continue;
    }
    return e;
  }
  return null;
}
