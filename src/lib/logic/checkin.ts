// QR pass and check-in rules. Pure apart from node:crypto, so the service and the tests share them.
//
// The QR holds an opaque token: "SD1." + HMAC-SHA256(QR_SECRET, nonce). The database stores the nonce
// and the token's SHA-256, never the token, so neither a database leak nor a scanned code alone says
// anything about the guest or lets someone make another pass.

import crypto from "node:crypto";
import { expectedArrival } from "./lateness";
import { SEAT_EARLY_MIN } from "./seating";
import { ACTIVE_STATUSES } from "./status";
import { addMinutes } from "./time";

const PREFIX = "SD1.";
const TOKEN_RE = /^SD1\.[A-Za-z0-9_-]{43}$/;
export const MIN_SECRET_LENGTH = 32;

export function newNonce(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function tokenFor(nonce: string, secret: string): string {
  return PREFIX + crypto.createHmac("sha256", secret).update(nonce).digest("base64url");
}

export function hashQrToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function isQrToken(text: string): boolean {
  return TOKEN_RE.test(text);
}

/** "SD-AB12CD", "sd ab12cd" or "ab12cd" to the id suffix it stands for; null when it is not a reference. */
export function refSuffix(input: string): string | null {
  const m = /^(?:SD[-\s]?)?([A-Z0-9]{6})$/i.exec(input.trim());
  return m ? m[1].toLowerCase() : null;
}

export type CheckInState =
  | "VALID"
  | "ALREADY_CHECKED_IN"
  | "CANCELLED"
  | "EXPIRED"
  | "TOO_EARLY"
  | "WRONG_RESTAURANT"
  | "INVALID";

export interface CheckInSubject {
  restaurantId: string;
  status: string;
  startAt: Date;
  endAt: Date;
  qrExpiresAt: Date | null;
}

/** What a scan by `restaurantId` means now. Ownership comes first, so another restaurant learns nothing else. */
export function checkInState(res: CheckInSubject | null, restaurantId: string, now = new Date()): CheckInState {
  if (!res) return "INVALID";
  if (res.restaurantId !== restaurantId) return "WRONG_RESTAURANT";
  if (res.status === "CANCELLED") return "CANCELLED";
  if (res.status === "CHECKED_IN" || res.status === "SEATED") return "ALREADY_CHECKED_IN";
  if (res.status !== "CONFIRMED") return "EXPIRED"; // completed or no-show
  if (now >= (res.qrExpiresAt ?? res.endAt)) return "EXPIRED";
  if (now < checkInOpensAt(res.startAt)) return "TOO_EARLY";
  return "VALID";
}

/** Check-in opens with the seating window. */
export function checkInOpensAt(startAt: Date): Date {
  return addMinutes(startAt, -SEAT_EARLY_MIN);
}

export type PassState = "READY" | "ARRIVED" | "DEPOSIT_DUE" | "EXPIRED" | "CLOSED" | "UNAVAILABLE";

/**
 * Whether the diner may see a QR. A required deposit holds it back, unless this server cannot take
 * online payments: then the deposit is settled at the restaurant and the pass says so.
 */
export function passState(
  res: { status: string; endAt: Date },
  opts: { depositDue: number; canPayOnline: boolean; hasSecret: boolean },
  now = new Date(),
): PassState {
  if (res.status === "CHECKED_IN" || res.status === "SEATED") return "ARRIVED";
  if (!ACTIVE_STATUSES.includes(res.status)) return "CLOSED";
  if (now >= res.endAt) return "EXPIRED";
  if (opts.depositDue > 0 && opts.canPayOnline) return "DEPOSIT_DUE";
  return opts.hasSecret ? "READY" : "UNAVAILABLE";
}

/** Expected by now (including any delay the guest reported) but not checked in, while the table is still held. */
export function isLateArrival(r: { status: string; startAt: Date; endAt: Date; lateByMin: number }, now = new Date()): boolean {
  return r.status === "CONFIRMED" && now > expectedArrival(r.startAt, r.lateByMin) && now < r.endAt;
}
