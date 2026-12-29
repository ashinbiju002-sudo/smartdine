import { prisma, type Tx } from "./db";

export type ActivityAction =
  | "AUTH_LOGIN"
  | "AUTH_LOGIN_FAILED"
  | "AUTH_LOGIN_BLOCKED"
  | "AUTH_LOGOUT"
  | "AUTH_REGISTER"
  | "RESTAURANT_SUBMITTED"
  | "RESTAURANT_STATUS"
  | "RESTAURANT_UPDATED"
  | "RESTAURANT_BOOKINGS_TOGGLED"
  | "VERIFICATION_DECISION"
  | "VERIFICATION_DOCUMENT_VIEWED"
  | "USER_STATUS"
  | "USER_ROLE"
  | "RESERVATION_CREATE"
  | "RESERVATION_MODIFY"
  | "RESERVATION_LATE"
  | "RESERVATION_CANCEL"
  | "RESERVATION_STATUS"
  | "RESERVATION_CHECKIN"
  | "RESERVATION_QR_REGENERATED"
  | "REVIEW_REPLY"
  | "REPORT_RESOLVED"
  | "SETTINGS_CHANGED"
  | "SUBSCRIPTION_STARTED"
  | "SUBSCRIPTION_CANCELLED";

/**
 * Appends to the audit trail shown in Admin > Activity. Never stores secrets (no passwords,
 * tokens or full request bodies). On its own it never throws: logging must not break the user's action.
 * Inside a transaction it does, because PostgreSQL has already aborted the whole transaction by then and
 * hiding the error would report a success that was rolled back.
 */
export async function logActivity(
  actorId: string | null,
  action: ActivityAction,
  entity = "",
  entityId: string | null = null,
  detail = "",
  tx: Tx = prisma,
): Promise<void> {
  try {
    await tx.activityLog.create({ data: { actorId, action, entity, entityId, detail: detail.slice(0, 300) } });
  } catch (err) {
    if (tx !== prisma) throw err;
    console.error("activity log failed", err);
  }
}
