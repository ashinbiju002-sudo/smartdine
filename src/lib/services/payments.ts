// Online payment after booking: deposit + pre-order through Razorpay, and automatic refunds when a
// booking is cancelled, a pre-order is cancelled, the party shrinks or the guest does not show.

import type { Payment, User } from "@prisma/client";
import { prisma } from "../db";
import { serialise, withLock } from "../lock";
import { notify } from "../notify";
import { inr } from "../format";
import { fail, ok, type Result } from "../result";
import { amountDue, depositRequired, netPaid, refundDue, refundPlan, stillOwed, type Due } from "../logic/payments";
import {
  capturePayment,
  createOrder,
  fetchOrderPayments,
  fetchPayment,
  razorpayKeyId,
  razorpayMode,
  refundPayment,
  toPaise,
  verifyCheckoutSignature,
  type RzpPayment,
} from "../razorpay";
import { ensurePass } from "./qrPass";
import { bookingRef } from "./reservations";

const PAID = ["PAID"];

/**
 * One settlement or payment record at a time per booking, on every server. The transaction only holds the
 * lock: each write below is saved on its own, so a refund the gateway accepted stays recorded even if a
 * later step fails. That needs a second connection, hence one holder at a time in this process.
 */
function paymentLock<T>(reservationId: string, fn: () => Promise<T>): Promise<T> {
  return serialise("payments", () => withLock(`payment:${reservationId}`, fn, { timeout: 90_000 }));
}

export interface PaymentSummary {
  deposit: number;
  preorders: number;
  paid: number;
  refunded: number;
  due: Due;
  payments: Payment[];
  configured: boolean;
}

async function state(reservationId: string) {
  const res = await prisma.reservation.findUnique({
    where: { id: reservationId },
    include: {
      restaurant: { select: { id: true, name: true, ownerId: true, status: true } },
      orders: { where: { status: { not: "CANCELLED" } }, select: { total: true } },
      payments: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!res) return null;
  const deposit = depositRequired(res.depositPerGuest, res.partySize);
  const preorders = res.orders.reduce((s, o) => s + o.total, 0);
  const paidRows = res.payments.filter((p) => PAID.includes(p.status));
  const paid = netPaid(paidRows);
  return { res, deposit, preorders, paidRows, paid };
}

export async function paymentSummary(reservationId: string): Promise<PaymentSummary | null> {
  const s = await state(reservationId);
  if (!s) return null;
  return {
    deposit: s.deposit,
    preorders: s.preorders,
    paid: s.paid,
    refunded: s.paidRows.reduce((t, p) => t + p.refundedAmount, 0),
    due: amountDue(s.res.status, s.deposit, s.preorders, s.paid),
    payments: s.res.payments.filter((p) => p.status !== "CREATED"),
    configured: Boolean(razorpayKeyId()),
  };
}

export interface CheckoutStart {
  paymentId: string;
  keyId: string;
  gatewayOrderId: string;
  amountPaise: number;
  restaurantName: string;
  description: string;
  prefill: { name: string; email: string; contact: string };
}

/** Creates a Razorpay order for what is due now and records it as a pending payment. */
export async function startCheckout(reservationId: string, customer: User): Promise<Result<CheckoutStart>> {
  const keyId = razorpayKeyId();
  if (!keyId) return fail("Online payment is not set up on this server yet. You can pay at the restaurant.");
  let s = await state(reservationId);
  if (!s || s.res.customerId !== customer.id) return fail("Reservation not found.");
  // Only starting a payment is refused. One already made is still recorded, and refunds always run.
  if (s.res.restaurant.status !== "APPROVED") return fail("This restaurant cannot take online payments right now.");
  // An earlier payment may have gone through without the browser coming back: never charge twice.
  try {
    if ((await reconcile(reservationId)) > 0) {
      s = (await state(reservationId))!;
      if (amountDue(s.res.status, s.deposit, s.preorders, s.paid).total <= 0) {
        return fail("Your earlier payment went through, so nothing more is due. Refresh the page to see it.");
      }
    }
  } catch (err) {
    console.error("razorpay reconcile", err);
    return fail("The payment service did not respond. Please try again in a moment.");
  }
  const due = amountDue(s.res.status, s.deposit, s.preorders, s.paid);
  if (due.total <= 0) return fail("Nothing is due for this booking.");
  let order;
  try {
    order = await createOrder(due.total, bookingRef(s.res.id), { reservationId: s.res.id, restaurant: s.res.restaurant.name });
  } catch (err) {
    console.error("razorpay order", err);
    return fail("The payment service did not respond. Please try again in a moment.");
  }
  const row = await prisma.payment.create({
    data: {
      reservationId: s.res.id,
      customerId: customer.id,
      restaurantId: s.res.restaurant.id,
      depositAmount: due.deposit,
      preorderAmount: due.preorder,
      amount: due.total,
      mode: razorpayMode(),
      gatewayOrderId: order.id,
    },
  });
  const parts = [due.deposit ? "deposit" : "", due.preorder ? "pre-order" : ""].filter(Boolean).join(" and ");
  return ok({
    paymentId: row.id,
    keyId,
    gatewayOrderId: order.id,
    amountPaise: toPaise(due.total),
    restaurantName: s.res.restaurant.name,
    description: `${bookingRef(s.res.id)} · ${parts}`,
    prefill: { name: customer.name, email: customer.email, contact: customer.phone ?? "" },
  });
}

/**
 * Confirms a checkout. The signature proves the response came from Razorpay; the payment is then
 * fetched to check its order, amount and currency, and captured if the account does not auto-capture.
 */
export async function confirmCheckout(
  paymentId: string,
  customer: User,
  response: { orderId: string; paymentId: string; signature: string },
): Promise<Result<Payment>> {
  const row = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!row || row.customerId !== customer.id) return fail("Payment not found.");
  if (row.status === "PAID") return ok(row);
  if (row.gatewayOrderId !== response.orderId || !verifyCheckoutSignature(response.orderId, response.paymentId, response.signature)) {
    await prisma.payment.update({ where: { id: row.id }, data: { note: "Checkout response failed signature check" } });
    return fail("We could not verify this payment. If money left your account, it will be refunded by Razorpay.");
  }
  let p;
  try {
    p = await fetchPayment(response.paymentId);
    if (p.status === "authorized") p = await capturePayment(p.id, row.amount);
  } catch (err) {
    console.error("razorpay verify", err);
    return fail("The payment service did not respond. Refresh in a moment to see the payment status.");
  }
  if (p.order_id !== row.gatewayOrderId || p.amount !== toPaise(row.amount) || p.currency !== "INR" || p.status !== "captured") {
    await prisma.payment.update({ where: { id: row.id }, data: { status: "FAILED", gatewayPaymentId: p.id, note: `Gateway status ${p.status}` } });
    return fail("The payment did not complete. You have not been charged for this booking.");
  }
  return ok(await markPaid(row, p.id));
}

/** Records a captured payment. FAILED is included: a payment can be captured after a first failed check. */
async function markPaid(row: Payment, gatewayPaymentId: string): Promise<Payment> {
  const result = await paymentLock(row.reservationId, async () => {
    const changed = await prisma.payment.updateMany({
      where: { id: row.id, status: { in: ["CREATED", "FAILED"] } },
      data: { status: "PAID", gatewayPaymentId, paidAt: new Date(), note: "" },
    });
    return changed.count;
  });
  const paid = await prisma.payment.findUniqueOrThrow({ where: { id: row.id }, include: { restaurant: true, customer: { select: { name: true } } } });
  if (result > 0) {
    await notify(
      paid.restaurant.ownerId,
      "BOOKING",
      "Paid online",
      `${paid.customer.name} paid ${inr(paid.amount)} for ${bookingRef(paid.reservationId)}${paid.depositAmount ? ` (deposit ${inr(paid.depositAmount)})` : ""}. Deduct it from the bill.`,
      "/partner/reservations",
    );
    // Two tabs paying at once, or a change while the checkout was open, can overpay: return the rest.
    await settle(paid.reservationId, "overpayment");
    // The deposit may have been the last thing holding back the QR pass.
    await ensurePass(paid.reservationId);
  }
  return paid;
}

/**
 * Asks Razorpay about checkouts that were opened but never confirmed (browser closed, connection lost)
 * and records any that were paid. Returns how many were found. Throws when Razorpay cannot be reached.
 */
async function reconcile(reservationId: string): Promise<number> {
  if (!razorpayKeyId()) return 0;
  const open = await prisma.payment.findMany({ where: { reservationId, status: { in: ["CREATED", "FAILED"] } }, orderBy: { createdAt: "desc" }, take: 5 });
  const isFor = (row: Payment, p: RzpPayment) => p.amount === toPaise(row.amount) && p.currency === "INR";
  const found = await Promise.all(
    open.map(async (row) => {
      const all = await fetchOrderPayments(row.gatewayOrderId);
      let p = all.find((x) => x.status === "captured" && isFor(row, x)) ?? all.find((x) => x.status === "authorized" && isFor(row, x));
      if (p?.status === "authorized") p = await capturePayment(p.id, row.amount);
      return p?.status === "captured" ? { row, id: p.id } : null;
    }),
  );
  let n = 0;
  for (const f of found) {
    if (!f) continue;
    await markPaid(f.row, f.id);
    n++;
  }
  return n;
}

/**
 * Refunds whatever was paid beyond what the restaurant may keep now. Call after any change to the
 * booking or its pre-orders. Never throws: a failed refund is recorded for staff and the diner is told.
 */
export async function settlePayments(reservationId: string, reason: string): Promise<number> {
  try {
    await reconcile(reservationId);
  } catch (err) {
    console.error("razorpay reconcile", err);
  }
  return settle(reservationId, reason);
}

async function settle(reservationId: string, reason: string): Promise<number> {
  try {
    return await paymentLock(reservationId, async () => {
      const s = await state(reservationId);
      if (!s || s.paid <= 0) return 0;
      const owed = stillOwed(s.res.status, s.deposit, s.preorders);
      const back = refundDue(s.paid, owed);
      if (back <= 0) return 0;
      let refunded = 0;
      for (const step of refundPlan(s.paidRows, back)) {
        const p = s.paidRows.find((x) => x.id === step.id)!;
        try {
          await refundPayment(p.gatewayPaymentId!, step.amount, { reason, reservationId });
          await prisma.payment.update({ where: { id: p.id }, data: { refundedAmount: { increment: step.amount }, note: "" } });
          refunded += step.amount;
        } catch (err) {
          console.error("razorpay refund", err);
          await prisma.payment.update({ where: { id: p.id }, data: { note: `Refund of ${inr(step.amount)} failed: ${String((err as Error).message).slice(0, 120)}` } });
        }
      }
      if (refunded > 0) {
        await notify(s.res.customerId, "BOOKING", "Refund started", `${inr(refunded)} is on its way back to you for ${s.res.restaurant.name}. Banks usually take 5–7 working days.`, `/reservations/${s.res.id}`);
      }
      if (refunded < back) {
        const missing = inr(back - refunded);
        await notify(s.res.customerId, "BOOKING", "Refund delayed", `We could not start a refund of ${missing} automatically. ${s.res.restaurant.name} has been told.`, `/reservations/${s.res.id}`);
        await notify(s.res.restaurant.ownerId, "BOOKING", "Refund needs attention", `A refund of ${missing} for ${bookingRef(s.res.id)} failed. Refund it from the Razorpay dashboard.`, "/partner/reservations");
      }
      return refunded;
    });
  } catch (err) {
    console.error("settle payments", err);
    return 0;
  }
}

/** Short label for staff, e.g. "Paid ₹1,240" or "Deposit due ₹400". */
export function paymentLabel(due: Due, paid: number): string | null {
  if (paid > 0 && due.total === 0) return `Paid ${inr(paid)}`;
  if (paid > 0) return `Paid ${inr(paid)} · ${inr(due.total)} due`;
  if (due.total > 0) return `${due.deposit ? "Deposit" : "Pre-order"} due ${inr(due.total)}`;
  return null;
}
