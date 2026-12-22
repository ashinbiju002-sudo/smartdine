"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { lockRow } from "@/lib/lock";
import { requireUser } from "@/lib/auth";
import { withMessage } from "@/lib/format";
import { ALLERGENS } from "@/lib/logic/allergens";
import { combineDateTime, toDateInput } from "@/lib/logic/time";
import { cancelReservation, createReservation, modifyReservation, reportRunningLate } from "@/lib/services/reservations";
import { cancelOrder, createPreorder, type OrderLineInput } from "@/lib/services/orders";
import { joinQueue, leaveQueue } from "@/lib/services/queue";
import { acceptOffer, declineOffer } from "@/lib/services/recovery";
import { claimDeal, setDealAlerts } from "@/lib/services/deals";
import { confirmCheckout, startCheckout } from "@/lib/services/payments";
import { regeneratePass } from "@/lib/services/qrPass";
import { safePath } from "@/lib/safe";
import { MUTABLE_TYPES } from "@/lib/notify";
import { getCurrentUser } from "@/lib/auth";

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

function back(fd: FormData, fallback: string): string {
  return safePath(str(fd, "back"), fallback);
}

/** Reads "qty_<menuItemId>" and "cust_<menuItemId>" fields into order lines. */
function orderLines(fd: FormData): OrderLineInput[] {
  const lines: OrderLineInput[] = [];
  for (const [key, value] of fd.entries()) {
    if (!key.startsWith("qty_")) continue;
    const quantity = Number(value);
    if (!Number.isInteger(quantity) || quantity <= 0) continue;
    const id = key.slice(4);
    lines.push({ menuItemId: id, quantity: Math.min(quantity, 20), customization: str(fd, `cust_${id}`) });
  }
  return lines;
}

const profileSchema = z.object({
  name: z.string().trim().min(2).max(60),
  phone: z.string().trim().max(20),
  dietType: z.enum(["ANY", "VEGETARIAN", "VEGAN"]),
  spiceMax: z.coerce.number().int().min(0).max(4),
  dislikes: z.string().max(200),
});

export async function updateProfileAction(fd: FormData) {
  const user = await requireUser();
  const parsed = profileSchema.safeParse({
    name: fd.get("name"),
    phone: fd.get("phone") ?? "",
    dietType: fd.get("dietType"),
    spiceMax: fd.get("spiceMax"),
    dislikes: fd.get("dislikes") ?? "",
  });
  if (!parsed.success) redirect(withMessage("/profile", "error", "Please check the profile fields."));
  const allergies = fd
    .getAll("allergies")
    .map(String)
    .filter((a) => (ALLERGENS as readonly string[]).includes(a));
  const dislikes = parsed.data.dislikes
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .join(",");
  await prisma.user.update({
    where: { id: user.id },
    data: { ...parsed.data, phone: parsed.data.phone || null, dislikes, allergies: allergies.join(",") },
  });
  redirect(withMessage("/profile", "ok", "Preferences saved."));
}

export async function reserveAction(fd: FormData) {
  const user = await requireUser(["CUSTOMER"]);
  const restaurantId = str(fd, "restaurantId");
  const fallback = `/restaurants/${restaurantId}`;
  const startAt = combineDateTime(str(fd, "date"), str(fd, "time"));
  const partySize = Number(str(fd, "partySize"));
  if (!startAt) redirect(withMessage(back(fd, fallback), "error", "Choose a valid date and time."));
  if (str(fd, "confirm") !== "on") redirect(withMessage(back(fd, fallback), "error", "Please tick the confirmation box to book."));
  const lines = orderLines(fd);
  const source = str(fd, "source") === "AUTOPILOT" ? "AUTOPILOT" : "DIRECT";

  const res = await createReservation({
    customerId: user.id,
    restaurantId,
    startAt,
    partySize,
    notes: str(fd, "notes"),
    source,
    tableId: str(fd, "tableId") || undefined,
  });
  if (!res.ok) redirect(withMessage(back(fd, fallback), "error", res.error));
  const payHint = res.value.depositPerGuest ? " Pay the deposit below to finish." : "";

  if (lines.length > 0) {
    const order = await createPreorder(res.value.id, user.id, lines, null);
    if (!order.ok) {
      redirect(withMessage(`/reservations/${res.value.id}`, "error", `Reservation confirmed, but the pre-order failed: ${order.error}`));
    }
    redirect(withMessage(`/reservations/${res.value.id}`, "ok", `Reservation and pre-order confirmed.${payHint || " You can pay online below."}`));
  }
  redirect(withMessage(`/reservations/${res.value.id}`, "ok", `Reservation confirmed.${payHint}`));
}

export async function modifyReservationAction(fd: FormData) {
  const user = await requireUser(["CUSTOMER"]);
  const id = str(fd, "reservationId");
  const startAt = combineDateTime(str(fd, "date"), str(fd, "time"));
  if (!startAt) redirect(withMessage(`/reservations/${id}`, "error", "Choose a valid date and time."));
  const r = await modifyReservation(id, user, startAt, Number(str(fd, "partySize")));
  redirect(withMessage(`/reservations/${id}`, r.ok ? "ok" : "error", r.ok ? "Reservation updated." : r.error));
}

export async function runningLateAction(fd: FormData) {
  const user = await requireUser(["CUSTOMER"]);
  const id = str(fd, "reservationId");
  const minutes = Number(str(fd, "lateByMin"));
  const r = await reportRunningLate(id, user, minutes);
  const message = !r.ok
    ? r.error
    : minutes > 0
      ? `The restaurant knows you are running ${minutes} min late. Your table is held.`
      : "The restaurant knows you are on time.";
  redirect(withMessage(`/reservations/${id}`, r.ok ? "ok" : "error", message));
}

export async function cancelReservationAction(fd: FormData) {
  const user = await requireUser();
  const id = str(fd, "reservationId");
  const r = await cancelReservation(id, user);
  redirect(withMessage(back(fd, `/reservations/${id}`), r.ok ? "ok" : "error", r.ok ? "Reservation cancelled. The slot has been released." : r.error));
}

export async function preorderAction(fd: FormData) {
  const user = await requireUser(["CUSTOMER"]);
  const id = str(fd, "reservationId");
  if (str(fd, "confirm") !== "on") redirect(withMessage(`/reservations/${id}`, "error", "Please confirm the pre-order."));
  const res = await prisma.reservation.findUnique({ where: { id } });
  const serveTime = str(fd, "serveTime");
  const serveAt = res && serveTime ? combineDateTime(toDateInput(res.startAt), serveTime) : null;
  const r = await createPreorder(id, user.id, orderLines(fd), serveAt);
  redirect(withMessage(`/reservations/${id}`, r.ok ? "ok" : "error", r.ok ? "Pre-order sent to the kitchen." : r.error));
}

export async function cancelOrderAction(fd: FormData) {
  const user = await requireUser(["CUSTOMER"]);
  const r = await cancelOrder(str(fd, "orderId"), user.id);
  redirect(withMessage(back(fd, "/dashboard"), r.ok ? "ok" : "error", r.ok ? "Pre-order cancelled." : r.error));
}

export async function joinQueueAction(fd: FormData) {
  const user = await requireUser(["CUSTOMER"]);
  const restaurantId = str(fd, "restaurantId");
  const date = str(fd, "date");
  const time = str(fd, "preferredTime");
  const preferredAt = date && time ? combineDateTime(date, time) : null;
  const r = await joinQueue(user.id, restaurantId, Number(str(fd, "partySize")), preferredAt);
  redirect(withMessage(r.ok ? "/dashboard" : `/restaurants/${restaurantId}`, r.ok ? "ok" : "error", r.ok ? "You joined the queue." : r.error));
}

export async function leaveQueueAction(fd: FormData) {
  const user = await requireUser(["CUSTOMER"]);
  const r = await leaveQueue(str(fd, "entryId"), user.id);
  redirect(withMessage("/dashboard", r.ok ? "ok" : "error", r.ok ? "You left the queue." : r.error));
}

export async function acceptOfferAction(fd: FormData) {
  const user = await requireUser(["CUSTOMER"]);
  const r = await acceptOffer(str(fd, "offerId"), user.id);
  if (r.ok) redirect(withMessage(`/reservations/${r.value}`, "ok", "Table secured from the waitlist."));
  redirect(withMessage("/dashboard", "error", r.error));
}

export async function declineOfferAction(fd: FormData) {
  const user = await requireUser(["CUSTOMER"]);
  const r = await declineOffer(str(fd, "offerId"), user.id);
  redirect(withMessage("/dashboard", r.ok ? "ok" : "error", r.ok ? "Offer declined. You are still in the queue." : r.error));
}

/** Back to the deals page, keeping the shopper's filters (only /deals paths are accepted). */
function dealsBack(fd: FormData): string {
  const p = back(fd, "/deals");
  return p === "/deals" || p.startsWith("/deals?") ? p : "/deals";
}

export async function claimDealAction(fd: FormData) {
  const user = await requireUser(["CUSTOMER"]);
  const to = dealsBack(fd);
  if (str(fd, "confirm") !== "on") redirect(withMessage(to, "error", "Please confirm the pickup window."));
  const r = await claimDeal(str(fd, "dealId"), user.id, Number(str(fd, "quantity") || "1"));
  revalidatePath("/deals");
  redirect(withMessage(to, r.ok ? "ok" : "error", r.ok ? "Deal reserved. See your dashboard for pickup details." : r.error));
}

export async function dealAlertsAction(fd: FormData) {
  const user = await requireUser(["CUSTOMER"]);
  const on = str(fd, "on") === "1";
  await setDealAlerts(user.id, on);
  revalidatePath("/deals");
  redirect(
    withMessage(dealsBack(fd), "ok", on ? "You'll get a notification when a restaurant publishes a new deal." : "Deal alerts turned off."),
  );
}

export async function reviewAction(fd: FormData) {
  const user = await requireUser(["CUSTOMER"]);
  const restaurantId = str(fd, "restaurantId");
  const rating = Number(str(fd, "rating"));
  const path = `/restaurants/${restaurantId}`;
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) redirect(withMessage(path, "error", "Rating must be 1-5."));
  const visited = await prisma.reservation.findFirst({ where: { customerId: user.id, restaurantId, status: "COMPLETED" } });
  if (!visited) redirect(withMessage(path, "error", "You can review after a completed visit."));
  const comment = str(fd, "comment").slice(0, 500);

  await prisma.$transaction(async (tx) => {
    await lockRow(tx, "Restaurant", restaurantId); // the average is read, then rewritten
    const r = await tx.restaurant.findUniqueOrThrow({ where: { id: restaurantId } });
    const existing = await tx.review.findUnique({ where: { restaurantId_customerId: { restaurantId, customerId: user.id } } });
    let total = r.rating * r.ratingCount;
    let count = r.ratingCount;
    if (existing) total -= existing.rating;
    else count += 1;
    total += rating;
    await tx.review.upsert({
      where: { restaurantId_customerId: { restaurantId, customerId: user.id } },
      update: { rating, comment },
      create: { restaurantId, customerId: user.id, rating, comment },
    });
    await tx.restaurant.update({ where: { id: restaurantId }, data: { rating: count ? total / count : 0, ratingCount: count } });
  });
  redirect(withMessage(path, "ok", "Thanks for your review."));
}

export async function reportAction(fd: FormData) {
  const user = await requireUser();
  const requested = str(fd, "restaurantId");
  // An unknown id would violate the foreign key and crash the action, so it is checked first.
  const restaurantId = requested
    ? (await prisma.restaurant.findUnique({ where: { id: requested }, select: { id: true } }))?.id ?? null
    : null;
  if (requested && !restaurantId) redirect(withMessage("/restaurants", "error", "That restaurant no longer exists."));
  const message = str(fd, "message").slice(0, 500);
  const path = restaurantId ? `/restaurants/${restaurantId}` : "/dashboard";
  if (message.length < 5) redirect(withMessage(path, "error", "Please describe the issue."));
  await prisma.report.create({ data: { reporterId: user.id, restaurantId, message } });
  redirect(withMessage(path, "ok", "Report sent to the SmartDine admin team."));
}

export async function markNotificationsReadAction() {
  const user = await requireUser();
  await prisma.notification.updateMany({ where: { userId: user.id, read: false }, data: { read: true } });
  revalidatePath("/", "layout");
  redirect(withMessage("/notifications", "ok", "All notifications marked as read."));
}

/** Opens a notification: marks it read (only the owner's) and follows its link. */
export async function openNotificationAction(fd: FormData) {
  const user = await requireUser();
  const n = await prisma.notification.findFirst({ where: { id: str(fd, "id"), userId: user.id } });
  if (!n) redirect("/notifications");
  if (!n.read) await prisma.notification.update({ where: { id: n.id }, data: { read: true } });
  revalidatePath("/", "layout");
  redirect(safePath(n.link, "/notifications"));
}

export async function clearReadNotificationsAction() {
  const user = await requireUser();
  const r = await prisma.notification.deleteMany({ where: { userId: user.id, read: true } });
  revalidatePath("/", "layout");
  redirect(withMessage("/notifications", "ok", `${r.count} read notification${r.count === 1 ? "" : "s"} cleared.`));
}

export async function notificationSettingsAction(fd: FormData) {
  const user = await requireUser();
  const enabled = new Set(fd.getAll("enabled").map(String));
  const muted = MUTABLE_TYPES.map((m) => m.type).filter((t) => !enabled.has(t));
  await prisma.user.update({ where: { id: user.id }, data: { mutedNotifications: muted.join(",") } });
  redirect(withMessage("/notifications?tab=settings", "ok", "Notification settings saved."));
}

/**
 * Favourite toggle for the client heart button. Returns the new state instead of redirecting,
 * so the page does not reload; guests get { needsLogin: true }.
 */
export async function toggleFavoriteAction(restaurantId: string): Promise<{ favorite: boolean; needsLogin?: boolean; error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { favorite: false, needsLogin: true };
  if (user.role !== "CUSTOMER") return { favorite: false, error: "Favourites are for diner accounts." };
  const r = await prisma.restaurant.findFirst({ where: { id: String(restaurantId), status: "APPROVED" }, select: { id: true } });
  if (!r) return { favorite: false, error: "Restaurant not found." };
  const existing = await prisma.favorite.findUnique({ where: { userId_restaurantId: { userId: user.id, restaurantId: r.id } } });
  if (existing) {
    // deleteMany: a quick double tap can race two deletes, and delete() would throw on the second.
    await prisma.favorite.deleteMany({ where: { id: existing.id } });
  } else {
    await prisma.favorite.upsert({
      where: { userId_restaurantId: { userId: user.id, restaurantId: r.id } },
      update: {},
      create: { userId: user.id, restaurantId: r.id },
    });
  }
  revalidatePath("/favorites");
  revalidatePath("/dashboard");
  return { favorite: !existing };
}

/** Starts a Razorpay checkout for what is due on a booking. Returns the options for Checkout.js. */
export async function startPaymentAction(reservationId: string) {
  const user = await getCurrentUser();
  if (!user || user.role !== "CUSTOMER") return { ok: false as const, error: "Please log in again." };
  return startCheckout(String(reservationId), user);
}

/** Verifies a finished checkout on the server before the booking counts as paid. */
export async function confirmPaymentAction(
  paymentId: string,
  response: { orderId: string; paymentId: string; signature: string },
): Promise<{ ok: boolean; message: string }> {
  const user = await getCurrentUser();
  if (!user || user.role !== "CUSTOMER") return { ok: false, message: "Please log in again." };
  const r = await confirmCheckout(String(paymentId), user, {
    orderId: String(response?.orderId ?? ""),
    paymentId: String(response?.paymentId ?? ""),
    signature: String(response?.signature ?? ""),
  });
  if (r.ok) revalidatePath(`/reservations/${r.value.reservationId}`);
  return r.ok ? { ok: true, message: "Payment received. The restaurant will deduct it from your bill." } : { ok: false, message: r.error };
}

export async function regeneratePassAction(fd: FormData) {
  const user = await requireUser(["CUSTOMER"]);
  const id = str(fd, "reservationId");
  const r = await regeneratePass(id, user);
  redirect(withMessage(`/reservations/${id}`, r.ok ? "ok" : "error", r.ok ? "New QR code ready. The old one no longer works." : r.error));
}
