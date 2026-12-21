"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { withMessage } from "@/lib/format";
import { notify } from "@/lib/notify";
import { logActivity } from "@/lib/activity";
import { safePath } from "@/lib/safe";

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}
function back(fd: FormData, fallback: string): string {
  return safePath(str(fd, "back"), fallback);
}

const RESTAURANT_STATUSES = ["APPROVED", "REJECTED", "SUSPENDED", "PENDING"];
const ROLES = ["CUSTOMER", "PARTNER", "ADMIN"];

export async function setRestaurantStatusAction(fd: FormData) {
  const admin = await requireUser(["ADMIN"]);
  const to = back(fd, "/admin/restaurants");
  const status = str(fd, "status");
  if (!RESTAURANT_STATUSES.includes(status)) redirect(withMessage(to, "error", "Unknown status."));
  const r = await prisma.restaurant.findUnique({ where: { id: str(fd, "restaurantId") } });
  if (!r) redirect(withMessage(to, "error", "Restaurant not found."));
  if (r.status === status) redirect(withMessage(to, "ok", `${r.name} is already ${status.toLowerCase()}.`));
  const note = str(fd, "note").slice(0, 200) || null;
  if ((status === "REJECTED" || status === "SUSPENDED") && !note) {
    redirect(withMessage(to, "error", "Give the partner a reason when rejecting or suspending."));
  }
  // Conditional update so two admins acting at once cannot silently overwrite each other.
  const changed = await prisma.restaurant.updateMany({ where: { id: r.id, status: r.status }, data: { status, statusNote: note } });
  if (changed.count === 0) redirect(withMessage(to, "error", "This listing was just changed by someone else. Refresh and try again."));
  await notify(
    r.ownerId,
    "ACCOUNT",
    `Restaurant ${status.toLowerCase()}`,
    status === "APPROVED" ? `${r.name} is approved and now listed for bookings.` : `${r.name} status changed to ${status.toLowerCase()}.${note ? ` Note: ${note}` : ""}`,
    "/partner",
  );
  await logActivity(admin.id, "RESTAURANT_STATUS", "Restaurant", r.id, `${r.name}: ${r.status} → ${status}${note ? ` (${note})` : ""}`);
  revalidatePath("/", "layout");
  redirect(withMessage(to, "ok", `${r.name} is now ${status.toLowerCase()}.`));
}

export async function setUserStatusAction(fd: FormData) {
  const admin = await requireUser(["ADMIN"]);
  const to = back(fd, "/admin/users");
  const userId = str(fd, "userId");
  if (userId === admin.id) redirect(withMessage(to, "error", "You cannot suspend yourself."));
  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) redirect(withMessage(to, "error", "User not found."));
  const status = str(fd, "status") === "SUSPENDED" ? "SUSPENDED" : "ACTIVE";
  if (target.status === status) redirect(withMessage(to, "ok", `Account already ${status.toLowerCase()}.`));
  await prisma.user.update({ where: { id: target.id }, data: { status } });
  if (status === "SUSPENDED") await prisma.session.deleteMany({ where: { userId: target.id } });
  await logActivity(admin.id, "USER_STATUS", "User", target.id, `${target.email}: ${target.status} → ${status}`);
  redirect(withMessage(to, "ok", `${target.name}'s account is now ${status.toLowerCase()}.`));
}

/**
 * Role change (role-based access control). Guards: an admin cannot change their own role, the last
 * active admin cannot be demoted, and a partner who owns a restaurant cannot lose the partner role.
 */
export async function setUserRoleAction(fd: FormData) {
  const admin = await requireUser(["ADMIN"]);
  const to = back(fd, "/admin/users");
  const role = str(fd, "role");
  if (!ROLES.includes(role)) redirect(withMessage(to, "error", "Unknown role."));
  const target = await prisma.user.findUnique({ where: { id: str(fd, "userId") }, include: { _count: { select: { restaurants: true } } } });
  if (!target) redirect(withMessage(to, "error", "User not found."));
  if (target.id === admin.id) redirect(withMessage(to, "error", "You cannot change your own role."));
  if (target.role === role) redirect(withMessage(to, "ok", `${target.name} is already ${role.toLowerCase()}.`));
  if (target.role === "ADMIN") {
    const admins = await prisma.user.count({ where: { role: "ADMIN", status: "ACTIVE" } });
    if (admins <= 1) redirect(withMessage(to, "error", "At least one active admin is required."));
  }
  if (target.role === "PARTNER" && target._count.restaurants > 0) {
    redirect(withMessage(to, "error", "This partner owns a restaurant. Suspend the listing instead of changing the role."));
  }
  await prisma.$transaction([
    prisma.user.update({ where: { id: target.id }, data: { role } }),
    // Permissions change immediately: existing sessions are ended.
    prisma.session.deleteMany({ where: { userId: target.id } }),
  ]);
  await notify(target.id, "ACCOUNT", "Your account role changed", `Your SmartDine role is now ${role.toLowerCase()}.`, "/");
  await logActivity(admin.id, "USER_ROLE", "User", target.id, `${target.email}: ${target.role} → ${role}`);
  redirect(withMessage(to, "ok", `${target.name} is now ${role.toLowerCase()}. They will need to sign in again.`));
}

export async function resolveReportAction(fd: FormData) {
  const admin = await requireUser(["ADMIN"]);
  const to = back(fd, "/admin/reports");
  const id = str(fd, "reportId");
  const changed = await prisma.report.updateMany({ where: { id, status: "OPEN" }, data: { status: "RESOLVED" } });
  if (changed.count === 0) redirect(withMessage(to, "error", "Report not found or already resolved."));
  await logActivity(admin.id, "REPORT_RESOLVED", "Report", id, "resolved");
  redirect(withMessage(to, "ok", "Report resolved."));
}

export async function saveCategoriesAction(fd: FormData) {
  const admin = await requireUser(["ADMIN"]);
  const value = str(fd, "cuisines")
    .split(",")
    .map((c) => c.trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 40)
    .join(", ");
  if (!value) redirect(withMessage(back(fd, "/admin/restaurants"), "error", "Enter at least one cuisine."));
  await prisma.setting.upsert({ where: { key: "cuisines" }, update: { value }, create: { key: "cuisines", value } });
  await logActivity(admin.id, "SETTINGS_CHANGED", "Setting", "cuisines", value.slice(0, 200));
  redirect(withMessage(back(fd, "/admin/restaurants"), "ok", "Cuisine categories saved."));
}
