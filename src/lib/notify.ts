import { prisma, type Tx } from "./db";

export type NotificationType = "BOOKING" | "QUEUE" | "ORDER" | "CANCELLATION" | "DEAL" | "GROUP" | "ACCOUNT" | "REVIEW";

/**
 * Types a user may switch off in Notification settings. Booking confirmations, cancellations,
 * queue calls ("your table is ready") and account notices are always delivered.
 */
export const MUTABLE_TYPES: { type: NotificationType; label: string; hint: string }[] = [
  { type: "ORDER", label: "Order progress", hint: "Kitchen updates on your pre-orders" },
  { type: "GROUP", label: "Group dining", hint: "When friends join or submit choices" },
  { type: "DEAL", label: "Deals", hint: "Surplus-food deal updates" },
  { type: "REVIEW", label: "Review replies", hint: "When a restaurant replies to your review" },
];

/** In-app notification (SRS 6: in-app polling is the MVP notification channel). */
export async function notify(
  userId: string,
  type: NotificationType,
  title: string,
  body: string,
  link?: string,
  tx: Tx = prisma,
): Promise<void> {
  if (MUTABLE_TYPES.some((m) => m.type === type)) {
    const u = await tx.user.findUnique({ where: { id: userId }, select: { mutedNotifications: true } });
    if (u?.mutedNotifications.split(",").includes(type)) return;
  }
  await tx.notification.create({ data: { userId, type, title, body, link } });
}
