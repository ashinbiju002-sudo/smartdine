// Issues and shows the diner's QR pass. One pass per reservation; it also covers its pre-orders.

import QRCode from "qrcode";
import type { User } from "@prisma/client";
import { prisma } from "../db";
import { logActivity } from "../activity";
import { fail, ok, type Result } from "../result";
import { razorpayKeyId } from "../razorpay";
import { hashQrToken, MIN_SECRET_LENGTH, newNonce, passState, tokenFor, type PassState } from "../logic/checkin";
import { amountDue, depositRequired, netPaid } from "../logic/payments";

function qrSecret(): string | null {
  const s = process.env.QR_SECRET?.trim() ?? "";
  return s.length >= MIN_SECRET_LENGTH ? s : null;
}

async function load(reservationId: string) {
  const res = await prisma.reservation.findUnique({
    where: { id: reservationId },
    include: {
      orders: { where: { status: { not: "CANCELLED" } }, select: { total: true } },
      payments: { where: { status: "PAID" } },
    },
  });
  if (!res) return null;
  const due = amountDue(
    res.status,
    depositRequired(res.depositPerGuest, res.partySize),
    res.orders.reduce((s, o) => s + o.total, 0),
    netPaid(res.payments),
  );
  const state = passState(res, { depositDue: due.deposit, canPayOnline: Boolean(razorpayKeyId()), hasSecret: Boolean(qrSecret()) });
  return { res, state };
}

export interface Pass {
  state: PassState;
  /** SVG data URI; only when state is READY. */
  qr: string | null;
}

/**
 * Issues the pass if the booking qualifies, and returns it. Safe to call repeatedly: the same token
 * comes back until it is regenerated. Also re-hashes after a QR_SECRET change. Never throws, so a
 * problem here cannot undo a booking or a payment.
 */
export async function ensurePass(reservationId: string): Promise<Pass> {
  try {
    const s = await load(reservationId);
    if (!s) return { state: "CLOSED", qr: null };
    const secret = qrSecret();
    if (s.state !== "READY" || !secret) return { state: s.state, qr: null };
    let nonce = s.res.qrNonce;
    if (!nonce) {
      const fresh = newNonce();
      // Conditional: two requests at once must agree on one pass.
      await prisma.reservation.updateMany({
        where: { id: reservationId, status: "CONFIRMED", qrNonce: null },
        data: { qrNonce: fresh, qrTokenHash: hashQrToken(tokenFor(fresh, secret)), qrExpiresAt: s.res.endAt },
      });
      nonce = (await prisma.reservation.findUnique({ where: { id: reservationId }, select: { qrNonce: true } }))?.qrNonce ?? null;
      if (!nonce) return { state: "CLOSED", qr: null };
    }
    const token = tokenFor(nonce, secret);
    const hash = hashQrToken(token);
    if (s.res.qrNonce && s.res.qrTokenHash !== hash) {
      await prisma.reservation.updateMany({ where: { id: reservationId, qrNonce: nonce }, data: { qrTokenHash: hash } });
    }
    const svg = await QRCode.toString(token, { type: "svg", errorCorrectionLevel: "M", margin: 2, color: { dark: "#2e1d18", light: "#ffffff" } });
    return { state: "READY", qr: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}` };
  } catch (err) {
    console.error("qr pass", err);
    return { state: "UNAVAILABLE", qr: null };
  }
}

/** Replaces the diner's QR, for example after sharing a screenshot by mistake. The old code stops working at once. */
export async function regeneratePass(reservationId: string, customer: User): Promise<Result> {
  const s = await load(reservationId);
  if (!s || s.res.customerId !== customer.id) return fail("Reservation not found.");
  const secret = qrSecret();
  if (s.state !== "READY" || !secret) return fail("This booking has no active QR code to replace.");
  const nonce = newNonce();
  const changed = await prisma.reservation.updateMany({
    where: { id: reservationId, status: "CONFIRMED" },
    data: { qrNonce: nonce, qrTokenHash: hashQrToken(tokenFor(nonce, secret)), qrExpiresAt: s.res.endAt },
  });
  if (changed.count === 0) return fail("This reservation was just updated. Refresh and try again.");
  await logActivity(customer.id, "RESERVATION_QR_REGENERATED", "Reservation", reservationId, "QR pass replaced; the old code no longer works");
  return ok(undefined);
}
