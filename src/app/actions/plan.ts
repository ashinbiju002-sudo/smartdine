"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePartner } from "@/lib/auth";
import { fmtFullDate, withMessage } from "@/lib/format";
import { cancelPlan, confirmSubscription, startSubscription } from "@/lib/services/plan";

export async function startPlanAction() {
  const { user, restaurant } = await requirePartner();
  return startSubscription(restaurant, user);
}

/** Verifies a finished checkout on the server before Pro turns on. */
export async function confirmPlanAction(id: string, response: { paymentId: string; signature: string }): Promise<{ ok: boolean; message: string }> {
  const { user } = await requirePartner();
  const r = await confirmSubscription(String(id), user, { paymentId: String(response?.paymentId ?? ""), signature: String(response?.signature ?? "") });
  if (!r.ok) return { ok: false, message: r.error };
  revalidatePath("/partner/plan");
  return { ok: true, message: r.value.status === "active" ? "SmartDine Pro is on. Autopay renews it each month." : "Autopay is approved. Pro turns on when the first payment clears." };
}

export async function cancelPlanAction() {
  const { user, restaurant } = await requirePartner();
  const r = await cancelPlan(restaurant, user);
  if (!r.ok) redirect(withMessage("/partner/plan", "error", r.error));
  const until = r.value.currentEnd;
  redirect(withMessage("/partner/plan", "ok", until && until > new Date() ? `Autopay is off. Pro stays on until ${fmtFullDate(until)}.` : "Autopay is off. You will not be charged again."));
}
