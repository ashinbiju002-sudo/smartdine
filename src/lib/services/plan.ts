// SmartDine Pro billing: a monthly Razorpay Subscription (card or UPI autopay) per restaurant.
// Razorpay charges each month by itself. We learn the result when the partner opens the plan page and from
// the daily job, and only ever trust what Razorpay's API says. Restaurant.proUntil is written only here.

import type { PartnerSubscription, Restaurant, User } from "@prisma/client";
import { prisma, type Tx } from "../db";
import { withLock } from "../lock";
import { notify } from "../notify";
import { logActivity } from "../activity";
import { fmtFullDate } from "../format";
import { fail, ok, type Result } from "../result";
import { nextPlanState, OPEN_STATES, PRO_PRICE, proUntilFor } from "../logic/plan";
import {
  cancelSubscription,
  createPlan,
  createSubscription,
  fetchSubscription,
  fetchSubscriptionInvoices,
  razorpayKeyId,
  razorpayMode,
  verifySubscriptionSignature,
  type RzpInvoice,
  type RzpSubscription,
} from "../razorpay";

const LINK = "/partner/plan";
const NO_ANSWER = "The payment service did not respond. Please try again in a moment.";

/** One billing change at a time per restaurant, on every server. Covers up to four gateway calls. */
const planLock = <T>(restaurantId: string, fn: (tx: Tx) => Promise<T>) => withLock(`plan:${restaurantId}`, fn, { timeout: 70_000 });

const openRows = (tx: Tx, restaurantId: string) =>
  tx.partnerSubscription.findMany({ where: { restaurantId, mode: razorpayMode(), status: { in: OPEN_STATES } }, orderBy: { createdAt: "desc" } });

/** Saves what Razorpay reported, tells the partner when something changed, and updates the restaurant's Pro date. */
async function apply(tx: Tx, row: PartnerSubscription, g: Pick<RzpSubscription, "status" | "paid_count" | "current_end">, cancelAtEnd = row.cancelAtEnd): Promise<PartnerSubscription> {
  const next = { ...nextPlanState(row, g), cancelAtEnd };
  const saved = await tx.partnerSubscription.update({ where: { id: row.id }, data: { ...next, syncedAt: new Date() } });
  const all = await tx.partnerSubscription.findMany({ where: { restaurantId: row.restaurantId, mode: row.mode } });
  const until = all.map(proUntilFor).reduce<Date | null>((max, d) => (d && (!max || d > max) ? d : max), null);
  await tx.restaurant.update({ where: { id: row.restaurantId }, data: { proUntil: until } });
  if (next.status !== row.status) {
    if (next.status === "active") {
      await notify(row.ownerId, "ACCOUNT", "SmartDine Pro is active", `Paid until ${fmtFullDate(saved.currentEnd ?? new Date())}. Autopay renews it each month until you cancel.`, LINK, tx);
    } else if (next.status === "pending") {
      await notify(row.ownerId, "ACCOUNT", "Pro renewal failed", "Your bank declined the autopay charge. Razorpay will try again. Check your card or UPI app.", LINK, tx);
    } else if (next.status === "halted") {
      await notify(row.ownerId, "ACCOUNT", "Autopay has stopped", "The Pro renewal failed several times. Subscribe again to keep Pro.", LINK, tx);
    }
  }
  return saved;
}

/** The Razorpay plan for this key and price. Made once, then remembered. */
async function planId(tx: Tx): Promise<string> {
  const key = `razorpay.plan.${razorpayKeyId()}.${PRO_PRICE}`;
  const known = await tx.setting.findUnique({ where: { key } });
  if (known) return known.value;
  const plan = await createPlan("SmartDine Pro", PRO_PRICE);
  // Two restaurants subscribing at once can both make one: either works.
  await tx.setting.upsert({ where: { key }, create: { key, value: plan.id }, update: {} });
  return plan.id;
}

export interface SubscribeStart {
  subscriptionId: string; // ours
  keyId: string;
  gatewaySubscriptionId: string;
  prefill: { name: string; email: string; contact: string };
}

/** Opens a subscription for checkout. An unpaid one is reused, so two tabs can never set up autopay twice. */
export async function startSubscription(restaurant: Restaurant, user: User): Promise<Result<SubscribeStart>> {
  const keyId = razorpayKeyId();
  if (!keyId) return fail("Online payment is not set up on this server yet.");
  if (restaurant.ownerId !== user.id) return fail("Restaurant not found.");
  if (restaurant.status !== "APPROVED") return fail("Your restaurant needs to be listed before you can subscribe.");
  try {
    return await planLock(restaurant.id, async (tx) => {
      let open: PartnerSubscription | null = null;
      for (const old of await openRows(tx, restaurant.id)) {
        const row = await apply(tx, old, await fetchSubscription(old.gatewaySubscriptionId));
        if (row.status === "active") return fail(row.cancelAtEnd ? "Pro is already paid for. You can subscribe again when it ends." : "Autopay is already on for this restaurant.");
        if (row.status === "authenticated") return fail("Your payment is being confirmed. Refresh in a moment.");
        if (row.status === "pending") return fail("Razorpay is retrying your last payment. Cancel autopay first to start again.");
        if (row.status === "created" && row.price === PRO_PRICE && !open) open = row;
        else if (OPEN_STATES.includes(row.status)) await apply(tx, row, await cancelSubscription(row.gatewaySubscriptionId, false));
      }
      if (!open) {
        const g = await createSubscription(await planId(tx), { restaurantId: restaurant.id, restaurant: restaurant.name });
        open = await tx.partnerSubscription.create({
          data: { restaurantId: restaurant.id, ownerId: user.id, price: PRO_PRICE, mode: razorpayMode(), gatewaySubscriptionId: g.id },
        });
      }
      return ok({ subscriptionId: open.id, keyId, gatewaySubscriptionId: open.gatewaySubscriptionId, prefill: { name: user.name, email: user.email, contact: user.phone ?? "" } });
    });
  } catch (err) {
    console.error("razorpay subscribe", err);
    return fail("Autopay could not be started. You have not been charged. Please try again later.");
  }
}

/** After checkout: the signature proves the response is Razorpay's, then its API says what was paid. */
export async function confirmSubscription(id: string, user: User, response: { paymentId: string; signature: string }): Promise<Result<PartnerSubscription>> {
  const found = await prisma.partnerSubscription.findUnique({ where: { id } });
  if (!found || found.ownerId !== user.id) return fail("Subscription not found.");
  if (!verifySubscriptionSignature(response.paymentId, found.gatewaySubscriptionId, response.signature)) {
    return fail("We could not verify this payment. Refresh in a moment to see its status.");
  }
  try {
    return await planLock(found.restaurantId, async (tx) => {
      let row = await tx.partnerSubscription.findUniqueOrThrow({ where: { id } });
      const g = await fetchSubscription(row.gatewaySubscriptionId);
      if (row.status === "created") row = await tx.partnerSubscription.update({ where: { id }, data: { status: "authenticated" } });
      row = await apply(tx, row, g);
      await logActivity(user.id, "SUBSCRIPTION_STARTED", "Restaurant", row.restaurantId, `Pro, ₹${row.price} a month (${row.mode})`, tx);
      return ok(row);
    });
  } catch (err) {
    console.error("razorpay subscription confirm", err);
    return fail(NO_ANSWER);
  }
}

/** Turns autopay off. A paid month runs to its end; anything unpaid stops at once. */
export async function cancelPlan(restaurant: Restaurant, user: User): Promise<Result<PartnerSubscription>> {
  if (restaurant.ownerId !== user.id) return fail("Restaurant not found.");
  try {
    return await planLock(restaurant.id, async (tx) => {
      const rows = (await openRows(tx, restaurant.id)).filter((r) => r.status !== "created");
      if (!rows.length) return fail("Autopay is not on.");
      let last = rows[0];
      for (const old of rows) {
        last = await stop(tx, old);
        await logActivity(user.id, "SUBSCRIPTION_CANCELLED", "Restaurant", restaurant.id, "", tx);
      }
      return ok(last);
    });
  } catch (err) {
    console.error("razorpay subscription cancel", err);
    return fail("Autopay could not be turned off just now. Please try again in a moment.");
  }
}

async function stop(tx: Tx, old: PartnerSubscription): Promise<PartnerSubscription> {
  const row = await apply(tx, old, await fetchSubscription(old.gatewaySubscriptionId));
  if (!OPEN_STATES.includes(row.status) || row.cancelAtEnd) return row;
  const atEnd = row.status === "active";
  return apply(tx, row, await cancelSubscription(row.gatewaySubscriptionId, atEnd), atEnd);
}

/** The plan as shown to the partner. Asks Razorpay again when our copy may be out of date; never throws for that. */
export async function currentPlan(restaurantId: string): Promise<{ sub: PartnerSubscription | null; invoices: RzpInvoice[] | null }> {
  const latest = () => prisma.partnerSubscription.findFirst({ where: { restaurantId, mode: razorpayMode(), status: { not: "created" } }, orderBy: { createdAt: "desc" } });
  if (!razorpayKeyId()) return { sub: await latest(), invoices: null };
  try {
    const stale = (r: PartnerSubscription) => Date.now() - r.syncedAt.getTime() > (r.status === "active" ? 3_600_000 : 20_000);
    if ((await openRows(prisma, restaurantId)).some(stale)) {
      await planLock(restaurantId, async (tx) => {
        for (const r of (await openRows(tx, restaurantId)).filter(stale)) await apply(tx, r, await fetchSubscription(r.gatewaySubscriptionId));
      });
    }
  } catch (err) {
    console.error("razorpay subscription sync", err);
  }
  const sub = await latest();
  const invoices = sub ? await fetchSubscriptionInvoices(sub.gatewaySubscriptionId).catch(() => null) : [];
  return { sub, invoices };
}

/** Daily: picks up renewals, failures and cancellations, and stops charging restaurants that are not listed. */
export async function syncSubscriptions(): Promise<{ synced: number; failed: number }> {
  let synced = 0;
  let failed = 0;
  if (!razorpayKeyId()) return { synced, failed };
  const rows = await prisma.partnerSubscription.findMany({ where: { mode: razorpayMode(), status: { in: OPEN_STATES.filter((s) => s !== "created") } }, orderBy: { syncedAt: "asc" }, take: 100, include: { restaurant: { select: { status: true } } } });
  for (const { restaurant, ...row } of rows) {
    try {
      await planLock(row.restaurantId, async (tx) => {
        const fresh = await tx.partnerSubscription.findUniqueOrThrow({ where: { id: row.id } });
        if (restaurant.status === "APPROVED" || fresh.cancelAtEnd) return void (await apply(tx, fresh, await fetchSubscription(fresh.gatewaySubscriptionId)));
        await stop(tx, fresh);
        await notify(row.ownerId, "ACCOUNT", "Autopay turned off", "Your restaurant is not listed right now, so Pro will not renew.", LINK, tx);
      });
      synced++;
    } catch (err) {
      console.error("razorpay subscription sync", err);
      failed++;
    }
  }
  return { synced, failed };
}
