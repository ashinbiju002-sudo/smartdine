// What a diner owes online for a reservation, and what goes back when plans change. Pure, so the
// diner page, the partner views, the service and the tests share one rule. Amounts are whole INR.
//
// Owed = deposit (per guest x party) + active pre-orders. The deposit is kept for a no-show and
// returned when the booking is cancelled; pre-orders are returned once cancelled, but food the
// kitchen already started stays charged. Money paid counts towards the deposit first.

import { ACTIVE_STATUSES } from "./status";

export interface PaidLite {
  id: string;
  amount: number;
  refundedAmount: number;
  paidAt: Date | null;
}

export function depositRequired(perGuest: number, partySize: number): number {
  return Math.max(0, Math.round(perGuest)) * Math.max(0, partySize);
}

/** What the restaurant may keep for the booking in its current state. */
export function stillOwed(status: string, deposit: number, activeOrdersTotal: number): number {
  return (status === "CANCELLED" ? 0 : deposit) + activeOrdersTotal;
}

export function netPaid(payments: PaidLite[]): number {
  return payments.reduce((s, p) => s + p.amount - p.refundedAmount, 0);
}

export interface Due {
  deposit: number;
  preorder: number;
  total: number;
}

/** What is still to pay, split into deposit and pre-order. Nothing is due once a booking is closed. */
export function amountDue(status: string, deposit: number, activeOrdersTotal: number, paid: number): Due {
  if (!ACTIVE_STATUSES.includes(status)) return { deposit: 0, preorder: 0, total: 0 };
  const depositPaid = Math.min(paid, deposit);
  const preorderPaid = paid - depositPaid;
  const d = deposit - depositPaid;
  const p = Math.max(0, activeOrdersTotal - preorderPaid);
  return { deposit: d, preorder: p, total: d + p };
}

/** Money to return: anything paid beyond what is still owed. */
export function refundDue(paid: number, owed: number): number {
  return Math.max(0, paid - owed);
}

/** Splits a refund across paid payments, newest first, never beyond what each has left. */
export function refundPlan(payments: PaidLite[], amount: number): { id: string; amount: number }[] {
  const plan: { id: string; amount: number }[] = [];
  let left = Math.max(0, amount);
  const newestFirst = [...payments].sort((a, b) => (b.paidAt?.getTime() ?? 0) - (a.paidAt?.getTime() ?? 0));
  for (const p of newestFirst) {
    if (left <= 0) break;
    const take = Math.min(left, p.amount - p.refundedAmount);
    if (take > 0) {
      plan.push({ id: p.id, amount: take });
      left -= take;
    }
  }
  return plan;
}
