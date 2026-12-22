// FR-11 Smart Surplus Food Deals: quantity and expiry are enforced at claim time.

import type { SurplusDeal } from "@prisma/client";
import { prisma } from "../db";
import { notify } from "../notify";
import { impactTotals } from "../logic/dealFilters";
import { BusinessError, fail, ok, type Result } from "../result";

export function dealIsClaimable(deal: SurplusDeal, now = new Date()): boolean {
  return deal.active && deal.safetyConfirmed && deal.claimed < deal.quantity && deal.expiresAt > now;
}

/** Portions one customer can hold of a single deal, across all their claims. */
export const MAX_PER_CUSTOMER = 5;

export async function claimDeal(dealId: string, customerId: string, quantity: number): Promise<Result> {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_PER_CUSTOMER) {
    return fail(`You can claim between 1 and ${MAX_PER_CUSTOMER} portions.`);
  }
  try {
    await prisma.$transaction(async (tx) => {
      const deal = await tx.surplusDeal.findUnique({ where: { id: dealId }, include: { restaurant: true } });
      if (!deal || deal.restaurant.status !== "APPROVED") throw new BusinessError("Deal not found.");
      if (!dealIsClaimable(deal)) {
        throw new BusinessError(
          deal.claimed >= deal.quantity ? "This deal is sold out." : deal.expiresAt <= new Date() ? "This deal has expired." : "This deal is no longer available.",
        );
      }
      if (deal.claimed + quantity > deal.quantity) {
        throw new BusinessError(`Only ${deal.quantity - deal.claimed} portion(s) left.`);
      }
      const mine = await tx.dealClaim.aggregate({ where: { dealId: deal.id, customerId, status: { not: "CANCELLED" } }, _sum: { quantity: true } });
      const allowed = MAX_PER_CUSTOMER - (mine._sum.quantity ?? 0);
      if (allowed <= 0) throw new BusinessError(`You have already reserved the maximum of ${MAX_PER_CUSTOMER} portions of this deal.`);
      if (quantity > allowed) throw new BusinessError(`You can reserve ${allowed} more portion${allowed === 1 ? "" : "s"} of this deal (limit ${MAX_PER_CUSTOMER} per customer).`);
      // Optimistic concurrency: only succeeds if nobody claimed since we read the row.
      const u = await tx.surplusDeal.updateMany({
        where: { id: deal.id, claimed: deal.claimed },
        data: { claimed: { increment: quantity } },
      });
      if (u.count === 0) throw new BusinessError("Someone just claimed this deal. Please try again.");
      await tx.dealClaim.create({ data: { dealId: deal.id, customerId, quantity } });
      await notify(customerId, "DEAL", "Deal claimed", `${quantity} x ${deal.title} at ${deal.restaurant.name}. Pick up during the pickup window.`, "/dashboard", tx);
      await notify(deal.restaurant.ownerId, "DEAL", "Surplus deal claimed", `${quantity} x ${deal.title} claimed.`, "/partner/deals", tx);
    });
    return ok(undefined);
  } catch (err) {
    if (err instanceof BusinessError) return fail(err.message);
    throw err;
  }
}

/** Platform-wide impact, computed from recorded claims (cancelled claims excluded). */
export async function dealImpact() {
  const claims = await prisma.dealClaim.findMany({
    where: { status: { not: "CANCELLED" } },
    select: { quantity: true, deal: { select: { originalPrice: true, dealPrice: true, portionGrams: true } } },
  });
  return impactTotals(claims.map((c) => ({ quantity: c.quantity, ...c.deal })));
}

/** "Notify me": turning alerts on also un-mutes DEAL notifications, otherwise nothing would arrive. */
export async function setDealAlerts(userId: string, on: boolean): Promise<void> {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { mutedNotifications: true } });
  const muted = on ? u.mutedNotifications.split(",").filter((t) => t && t !== "DEAL").join(",") : u.mutedNotifications;
  await prisma.user.update({ where: { id: userId }, data: { dealAlerts: on, mutedNotifications: muted } });
}

/** Tells every subscribed, active customer about a newly published deal. Returns how many were notified. */
export async function notifyDealSubscribers(deal: { title: string; dealPrice: number; originalPrice: number }, restaurant: { name: string; area: string }): Promise<number> {
  const subs = await prisma.user.findMany({ where: { dealAlerts: true, role: "CUSTOMER", status: "ACTIVE" }, select: { id: true } });
  const off = Math.round((1 - deal.dealPrice / deal.originalPrice) * 100);
  for (const s of subs) {
    await notify(s.id, "DEAL", "New surplus deal", `${deal.title} at ${restaurant.name}, ${restaurant.area}: ${off}% off while portions last.`, "/deals");
  }
  return subs.length;
}
