// Minimal Razorpay client over its REST API (no SDK dependency). Server-only: it reads the secret.
// Keys come from RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET. Test keys (rzp_test_...) move no real money.

import { createHmac, timingSafeEqual } from "node:crypto";

const API = "https://api.razorpay.com/v1";

export function razorpayKeyId(): string | null {
  const id = process.env.RAZORPAY_KEY_ID?.trim();
  return id && process.env.RAZORPAY_KEY_SECRET?.trim() ? id : null;
}

export function razorpayMode(): "TEST" | "LIVE" {
  return (process.env.RAZORPAY_KEY_ID ?? "").startsWith("rzp_live_") ? "LIVE" : "TEST";
}

function secret(): string {
  const s = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!s) throw new Error("Razorpay is not configured");
  return s;
}

async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const auth = Buffer.from(`${razorpayKeyId()}:${secret()}`).toString("base64");
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Basic ${auth}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: { description?: string } };
  if (!res.ok) throw new Error(json.error?.description ?? `Razorpay ${method} ${path} failed (${res.status})`);
  return json;
}

export interface RzpOrder {
  id: string;
  amount: number;
  currency: string;
  status: string;
}
export interface RzpPayment {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: "created" | "authorized" | "captured" | "refunded" | "failed";
}

/** Amounts here are whole INR; Razorpay works in paise. */
export const toPaise = (inr: number) => Math.round(inr * 100);

export function createOrder(amountInr: number, receipt: string, notes: Record<string, string>): Promise<RzpOrder> {
  return call<RzpOrder>("POST", "/orders", { amount: toPaise(amountInr), currency: "INR", receipt: receipt.slice(0, 40), notes });
}

export function fetchPayment(paymentId: string): Promise<RzpPayment> {
  return call<RzpPayment>("GET", `/payments/${encodeURIComponent(paymentId)}`);
}

/** Every payment attempt made against an order. */
export async function fetchOrderPayments(orderId: string): Promise<RzpPayment[]> {
  return (await call<{ items?: RzpPayment[] }>("GET", `/orders/${encodeURIComponent(orderId)}/payments`)).items ?? [];
}

export function capturePayment(paymentId: string, amountInr: number): Promise<RzpPayment> {
  return call<RzpPayment>("POST", `/payments/${encodeURIComponent(paymentId)}/capture`, { amount: toPaise(amountInr), currency: "INR" });
}

export function refundPayment(paymentId: string, amountInr: number, notes: Record<string, string>): Promise<{ id: string }> {
  return call<{ id: string }>("POST", `/payments/${encodeURIComponent(paymentId)}/refund`, { amount: toPaise(amountInr), notes });
}

export interface RzpSubscription {
  id: string;
  status: "created" | "authenticated" | "active" | "pending" | "halted" | "cancelled" | "completed" | "expired";
  paid_count: number;
  current_end: number | null; // unix seconds
}
export interface RzpInvoice {
  id: string;
  status: string; // issued | paid | cancelled | expired ...
  amount: number; // paise
  date: number | null; // unix seconds
  paid_at: number | null;
  short_url: string | null;
}

export function createPlan(name: string, amountInr: number): Promise<{ id: string }> {
  return call<{ id: string }>("POST", "/plans", { period: "monthly", interval: 1, item: { name, amount: toPaise(amountInr), currency: "INR" } });
}

/** Monthly autopay, starting with the first payment at checkout. Razorpay needs an end: ten years. */
export function createSubscription(planId: string, notes: Record<string, string>): Promise<RzpSubscription> {
  return call<RzpSubscription>("POST", "/subscriptions", { plan_id: planId, total_count: 120, quantity: 1, customer_notify: true, notes });
}

export function fetchSubscription(id: string): Promise<RzpSubscription> {
  return call<RzpSubscription>("GET", `/subscriptions/${encodeURIComponent(id)}`);
}

export function cancelSubscription(id: string, atCycleEnd: boolean): Promise<RzpSubscription> {
  return call<RzpSubscription>("POST", `/subscriptions/${encodeURIComponent(id)}/cancel`, { cancel_at_cycle_end: atCycleEnd });
}

export async function fetchSubscriptionInvoices(id: string): Promise<RzpInvoice[]> {
  return (await call<{ items?: RzpInvoice[] }>("GET", `/invoices?subscription_id=${encodeURIComponent(id)}&count=12`)).items ?? [];
}

/** Checkout signature: HMAC-SHA256(order_id + "|" + payment_id) with the key secret. */
export function verifyCheckoutSignature(orderId: string, paymentId: string, signature: string, key = secret()): boolean {
  return signed(`${orderId}|${paymentId}`, signature, key);
}

/** For subscriptions Razorpay signs the other way round: payment_id + "|" + subscription_id. */
export function verifySubscriptionSignature(paymentId: string, subscriptionId: string, signature: string, key = secret()): boolean {
  return signed(`${paymentId}|${subscriptionId}`, signature, key);
}

function signed(message: string, signature: string, key: string): boolean {
  const expected = createHmac("sha256", key).update(message).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature));
  return a.length === b.length && timingSafeEqual(a, b);
}
