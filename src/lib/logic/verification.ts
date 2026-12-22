// Partner verification rules. Pure, so the services, pages and tests share one source of truth.

export const VERIFICATION_STATUSES = ["NOT_SUBMITTED", "DRAFT", "PENDING", "UNDER_REVIEW", "INFO_REQUIRED", "VERIFIED", "REJECTED", "SUSPENDED"] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const STATUS_LABEL: Record<VerificationStatus, string> = {
  NOT_SUBMITTED: "Not submitted",
  DRAFT: "Draft",
  PENDING: "Pending verification",
  UNDER_REVIEW: "Under review",
  INFO_REQUIRED: "Additional information required",
  VERIFIED: "Verified",
  REJECTED: "Rejected",
  SUSPENDED: "Suspended",
};

/** What the partner sees under the status, and does next. */
export const STATUS_NEXT: Record<VerificationStatus, string> = {
  NOT_SUBMITTED: "Complete the application and add your business documents to get verified.",
  DRAFT: "Your progress is saved. Finish the remaining steps, then submit.",
  PENDING: "We have your application. An administrator will pick it up; you will be notified when the review starts.",
  UNDER_REVIEW: "An administrator is checking your details and documents. You do not need to do anything now.",
  INFO_REQUIRED: "Update what the reviewer asked for, then submit again.",
  VERIFIED: "Your restaurant is listed and can take bookings, payments and QR check-ins.",
  REJECTED: "Read the reason below. You can correct your application and submit it again.",
  SUSPENDED: "New bookings, payments and QR check-in are off. Existing guests can still be seated from Reservations.",
};

export type AdminAction = "START_REVIEW" | "APPROVE" | "REQUEST_INFO" | "REJECT" | "SUSPEND" | "REVOKE" | "REINSTATE";

const ADMIN_TRANSITIONS: Record<AdminAction, { from: VerificationStatus[]; to: VerificationStatus; reason: boolean }> = {
  START_REVIEW: { from: ["PENDING"], to: "UNDER_REVIEW", reason: false },
  APPROVE: { from: ["UNDER_REVIEW"], to: "VERIFIED", reason: false },
  REQUEST_INFO: { from: ["UNDER_REVIEW"], to: "INFO_REQUIRED", reason: true },
  REJECT: { from: ["UNDER_REVIEW"], to: "REJECTED", reason: true },
  // Any listing can be suspended, including ones listed before verification existed.
  SUSPEND: { from: ["NOT_SUBMITTED", "DRAFT", "PENDING", "UNDER_REVIEW", "INFO_REQUIRED", "VERIFIED", "REJECTED"], to: "SUSPENDED", reason: true },
  REVOKE: { from: ["VERIFIED"], to: "INFO_REQUIRED", reason: true },
  // Never straight back to VERIFIED: the application is reviewed again first.
  REINSTATE: { from: ["SUSPENDED"], to: "UNDER_REVIEW", reason: true },
};

export function adminTransition(action: AdminAction, from: string): { to: VerificationStatus; reason: boolean } | null {
  const t = ADMIN_TRANSITIONS[action];
  return t && (t.from as string[]).includes(from) ? { to: t.to, reason: t.reason } : null;
}

export const adminActionsFor = (status: string): AdminAction[] =>
  (Object.keys(ADMIN_TRANSITIONS) as AdminAction[]).filter((a) => adminTransition(a, status));

/** While someone is reviewing, the application is frozen so the admin approves exactly what they saw. */
export const canEdit = (status: string) => ["NOT_SUBMITTED", "DRAFT", "INFO_REQUIRED", "REJECTED"].includes(status);

/** Restaurant.status that goes with a verification status. Only VERIFIED makes a new listing public. */
export function listingStatusFor(status: VerificationStatus, listedBefore: boolean): string {
  if (status === "SUSPENDED") return "SUSPENDED";
  if (status === "VERIFIED" || listedBefore) return "APPROVED";
  if (status === "REJECTED") return "REJECTED";
  return status === "NOT_SUBMITTED" || status === "DRAFT" ? "DRAFT" : "PENDING";
}

export const isVerified = (r: { status: string; verifiedAt: Date | null }) => r.status === "APPROVED" && r.verifiedAt !== null;

// ---------- documents ----------

export const DOCUMENT_KINDS = ["FSSAI", "TRADE_LICENCE", "GSTIN", "OWNERSHIP", "OTHER"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const DOCUMENTS: Record<DocumentKind, { label: string; help: string; numberLabel?: string; expiry: "required" | "optional" | "none"; optOut: boolean }> = {
  FSSAI: { label: "FSSAI registration or licence", help: "The certificate that shows your 14-digit number and validity.", numberLabel: "FSSAI number", expiry: "required", optOut: true },
  TRADE_LICENCE: { label: "Business registration or trade licence", help: "Issued by your panchayat, municipality or corporation, or your company registration.", numberLabel: "Licence or registration number", expiry: "optional", optOut: true },
  GSTIN: { label: "GST registration certificate", help: "Only if your business is registered for GST.", numberLabel: "GSTIN", expiry: "none", optOut: true },
  OWNERSHIP: { label: "Proof of ownership or authorisation", help: "For example a lease, a partnership deed, or a signed letter authorising you to manage the restaurant.", expiry: "none", optOut: false },
  OTHER: { label: "Other supporting document", help: "Only if it helps the review or an administrator asked for it.", expiry: "optional", optOut: true },
};

export const validFssai = (n: string) => /^[12]\d{13}$/.test(n);

const GST_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
/** Format and check digit of a GSTIN. Catches typing errors; it does not prove the registration exists. */
export function validGstin(input: string): boolean {
  const g = input.toUpperCase();
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const p = GST_CHARS.indexOf(g[i]) * (i % 2 ? 2 : 1);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return GST_CHARS[(36 - (sum % 36)) % 36] === g[14];
}

/** "+91 98765 43210", "098765 43210" or "9876543210" to "+919876543210"; null when it is not an Indian mobile. */
export function normaliseMobile(input: string): string | null {
  const m = /^(?:\+?91|0)?([6-9]\d{9})$/.exec(input.replace(/[\s()-]/g, ""));
  return m ? `+91${m[1]}` : null;
}

/** Restaurant numbers may also be landlines, e.g. 0484 234 5678. */
export function validContactNumber(input: string): boolean {
  const d = input.replace(/[\s()-]/g, "");
  return normaliseMobile(input) !== null || /^(?:\+?91|0)[1-9]\d{8,9}$/.test(d);
}

export const isExpired = (d: Date | null, now = new Date()) => d !== null && d.getTime() <= now.getTime();

export type DocLike = { kind: string; status: string; expiresOn: Date | null };

export function parseNotApplicable(json: string): Partial<Record<DocumentKind, string>> {
  try {
    const v: unknown = JSON.parse(json);
    if (!v || typeof v !== "object") return {};
    return Object.fromEntries(Object.entries(v).filter(([k, r]) => (DOCUMENT_KINDS as readonly string[]).includes(k) && typeof r === "string" && r));
  } catch {
    return {};
  }
}

/** What still blocks submission in the documents step, as sentences the partner can act on. */
export function documentProblems(docs: DocLike[], notApplicable: Partial<Record<DocumentKind, string>>, requested: string[], now = new Date()): string[] {
  const out: string[] = [];
  for (const kind of DOCUMENT_KINDS) {
    const d = DOCUMENTS[kind];
    const own = docs.filter((x) => x.kind === kind);
    if (own.some((x) => x.status === "REPLACE")) out.push(`Replace: ${d.label}.`);
    else if (own.some((x) => isExpired(x.expiresOn, now))) out.push(`${d.label} has expired. Upload the renewed document.`);
    else if (!own.length && (requested.includes(kind) || (kind !== "OTHER" && !(d.optOut && notApplicable[kind])))) {
      out.push(d.optOut && kind !== "OTHER" && !requested.includes(kind) ? `Add your ${d.label}, or say why it does not apply.` : `Add: ${d.label}.`);
    }
  }
  return out;
}

export const REMINDER_DAYS = [30, 7, 0] as const;
/** The reminder due now for a document, or null when none is due or it was already sent. */
export function reminderDue(expiresOn: Date, last: number | null, now = new Date()): number | null {
  const left = Math.ceil((expiresOn.getTime() - now.getTime()) / 86_400_000);
  const due = left <= 0 ? 0 : left <= 7 ? 7 : left <= 30 ? 30 : null;
  return due !== null && (last === null || due < last) ? due : null;
}

export const BUSINESS_TYPES: Record<string, string> = {
  RESTAURANT: "Restaurant",
  CAFE: "Café",
  BAKERY: "Bakery or dessert shop",
  HOTEL_RESTAURANT: "Hotel restaurant",
  CLOUD_KITCHEN_DINE_IN: "Kitchen with dine-in seating",
  BAR_RESTAURANT: "Bar and restaurant",
  OTHER: "Other",
};

export const STATES = ["Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh", "Chhattisgarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jammu and Kashmir", "Jharkhand", "Karnataka", "Kerala", "Ladakh", "Lakshadweep", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal"];

/** Change when the partner terms or privacy policy change; the accepted version is stored. */
export const TERMS_VERSION = "2026-12-22";
