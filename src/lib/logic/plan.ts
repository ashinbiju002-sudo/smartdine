// The SmartDine Pro plan for restaurants. Pure, so pages, the billing service and the tests share one rule.

export const PRO_PRICE = 499; // INR per month
/** A renewal can take a few days to clear, so Pro does not blink off on the renewal date. */
export const PRO_GRACE_DAYS = 3;
/** Featured places at the top of the default restaurant list. */
export const MAX_FEATURED = 3;

/** Razorpay subscription states that still need attention. The rest (cancelled, completed, expired) are final. */
export const OPEN_STATES = ["created", "authenticated", "active", "pending", "halted"];

export function isPro(r: { proUntil: Date | null }, now = new Date()): boolean {
  return r.proUntil !== null && r.proUntil > now;
}

export interface PlanState {
  status: string;
  currentEnd: Date | null; // end of the last month that was paid for
  cancelAtEnd: boolean;
}

/** How long one subscription keeps Pro on. Null until the first payment. */
export function proUntilFor(s: PlanState): Date | null {
  if (!s.currentEnd) return null;
  const renewing = (s.status === "active" || s.status === "pending") && !s.cancelAtEnd;
  return renewing ? new Date(s.currentEnd.getTime() + PRO_GRACE_DAYS * 86_400_000) : s.currentEnd;
}

/**
 * Our record after hearing from Razorpay. A paid-until date is taken only from a paid cycle: while a renewal is
 * failing Razorpay can already report the next, unpaid one.
 */
export function nextPlanState(row: PlanState, g: { status: string; paid_count: number; current_end: number | null }): PlanState {
  const paidCycle = g.paid_count > 0 && g.current_end && (g.status === "active" || (!row.currentEnd && ["cancelled", "completed"].includes(g.status)));
  return {
    // Razorpay says "created" until the first charge, also when the partner's bank has already approved the mandate.
    status: g.status === "created" && row.status === "authenticated" ? "authenticated" : g.status,
    currentEnd: paidCycle ? new Date(g.current_end! * 1000) : row.currentEnd,
    cancelAtEnd: row.cancelAtEnd,
  };
}

/** Moves up to MAX_FEATURED Pro restaurants to the front and keeps every other position. */
export function featureFirst<T extends { id: string; proUntil: Date | null }>(list: T[], now = new Date()): { list: T[]; featured: Set<string> } {
  const top = list.filter((r) => isPro(r, now)).slice(0, MAX_FEATURED);
  const featured = new Set(top.map((r) => r.id));
  return { list: [...top, ...list.filter((r) => !featured.has(r.id))], featured };
}
