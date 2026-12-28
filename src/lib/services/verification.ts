// Partner verification: drafts, documents, submission, admin decisions and daily upkeep.
// This is the only code that writes PartnerApplication.status, Restaurant.status or Restaurant.verifiedAt.
import { createHash, randomUUID } from "node:crypto";
import type { PartnerApplication, PartnerDocument, User } from "@prisma/client";
import { z } from "zod";
import { inBackground } from "../background";
import { prisma, type Tx } from "../db";
import { appUrl, sendEmail } from "../email";
import { emailCodesAvailable } from "./contactCodes";
import { parseHM } from "../logic/time";
import {
  adminTransition,
  BUSINESS_TYPES,
  canEdit,
  DOCUMENT_KINDS,
  DOCUMENTS,
  documentProblems,
  isExpired,
  listingStatusFor,
  normaliseMobile,
  parseNotApplicable,
  reminderDue,
  STATES,
  STATUS_LABEL,
  TERMS_VERSION,
  validContactNumber,
  validFssai,
  validGstin,
  type AdminAction,
  type DocumentKind,
  type VerificationStatus,
} from "../logic/verification";
import { logActivity } from "../activity";
import { notify } from "../notify";
import { recordAttempt } from "../rateLimit";
import { BusinessError, fail, ok, type Result } from "../result";
import { ABANDONED_DRAFT_DAYS, REJECTED_RETENTION_DAYS, REMOVED_RETENTION_DAYS } from "../retention";
import { DOCUMENT_BUCKET, PHOTO_BUCKET, publicUrl, putFile, removeFiles, storageConfigured } from "../storage";
import { checkDocument, checkPhoto, displayName } from "../uploads";
import { renderEmail } from "../emailTemplate";

export const MAX_OTHER_DOCUMENTS = 5;
export const MAX_PHOTOS = 6;
const FROZEN = "Your application is being reviewed, so it cannot be changed right now.";
const NO_STORAGE = "Uploads are not available yet. Your progress is saved; please try again later.";

// ---------- shared helpers ----------

type Actor = { id: string | null; name: string; role: "PARTNER" | "ADMIN" | "SYSTEM" };
const actorOf = (u: User): Actor => ({ id: u.id, name: u.name, role: u.role === "ADMIN" ? "ADMIN" : "PARTNER" });

async function addEvent(tx: Tx, app: { id: string }, actor: Actor, action: string, from: string, to: string, reason = "") {
  await tx.verificationEvent.create({ data: { applicationId: app.id, actorId: actor.id, actorName: actor.name, actorRole: actor.role, action, fromStatus: from, toStatus: to, reason } });
}

async function lockApplication(tx: Tx, id: string): Promise<PartnerApplication> {
  await tx.$executeRaw`SELECT 1 FROM "PartnerApplication" WHERE "id" = ${id} FOR UPDATE`;
  return tx.partnerApplication.findUniqueOrThrow({ where: { id } });
}

/** Keeps the public listing in step with the verification status. */
async function syncListing(tx: Tx, app: PartnerApplication, status: VerificationStatus, note: string | null) {
  if (!app.restaurantId) return;
  const r = await tx.restaurant.findUniqueOrThrow({ where: { id: app.restaurantId } });
  const verified = status === "VERIFIED";
  await tx.restaurant.update({
    where: { id: r.id },
    data: { status: listingStatusFor(status, r.listedBeforeVerification), verifiedAt: verified ? new Date() : null, statusNote: note, ...(verified ? { listedBeforeVerification: false } : {}) },
  });
}

/** In-app always; email as well when SMTP is configured. */
async function tellPartner(app: { ownerId: string }, title: string, body: string, tx?: Tx) {
  await notify(app.ownerId, "ACCOUNT", title, body, "/partner/verification", tx);
}
function emailPartner(ownerId: string, title: string, body: string) {
  inBackground(async () => {
    try {
      const u = await prisma.user.findUnique({ where: { id: ownerId }, select: { email: true, name: true } });
      if (u) await sendEmail(renderEmail({ to: u.email, subject: title, greeting: `Hi ${u.name.split(" ")[0]},`, intro: body, rows: [], cta: { label: "Open your application", href: appUrl("/partner/verification") } }));
    } catch (err) {
      console.error("[email] verification email failed:", err instanceof Error ? err.message : err);
    }
  });
}

async function tellAdmins(title: string, body: string, link: string) {
  const admins = await prisma.user.findMany({ where: { role: "ADMIN", status: "ACTIVE" }, select: { id: true } });
  for (const a of admins) await notify(a.id, "ACCOUNT", title, body, link);
}

const guard = async <T>(fn: () => Promise<T>): Promise<Result<T>> => {
  try {
    return ok(await fn());
  } catch (err) {
    if (err instanceof BusinessError) return fail(err.message);
    throw err;
  }
};

// ---------- the partner's draft ----------

/** The partner's application, created on first use. Partners from before verification start as "Not submitted". */
export async function ensureApplication(owner: { id: string }): Promise<PartnerApplication> {
  const found = await prisma.partnerApplication.findUnique({ where: { ownerId: owner.id } });
  if (found) return found;
  const [u, r] = await Promise.all([prisma.user.findUniqueOrThrow({ where: { id: owner.id } }), prisma.restaurant.findFirst({ where: { ownerId: owner.id }, orderBy: { createdAt: "asc" } })]);
  return prisma.partnerApplication.upsert({
    where: { ownerId: owner.id },
    update: {},
    create: {
      ownerId: owner.id,
      restaurantId: r?.id,
      status: r ? (r.status === "SUSPENDED" ? "SUSPENDED" : "NOT_SUBMITTED") : "DRAFT",
      ...(r ? { name: r.name, description: r.description, addressLine: r.address, area: r.area, cuisines: r.cuisines, openTime: r.openTime, closeTime: r.closeTime } : {}),
      contactPhone: u.phone ?? "",
      contactEmail: u.email,
    },
  });
}

const hm = z.string().refine((v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v), "Enter opening and closing times");
export const restaurantStepSchema = z.object({
  name: z.string().min(2, "Enter the restaurant name"),
  description: z.string(),
  businessType: z.string().refine((v) => v in BUSINESS_TYPES, "Choose a business type"),
  addressLine: z.string().min(5, "Enter the building and street"),
  area: z.string().min(2, "Enter the area or locality"),
  city: z.string().min(2, "Enter the city"),
  state: z.string().refine((v) => STATES.includes(v), "Choose the state"),
  pincode: z.string().regex(/^[1-9]\d{5}$/, "Enter a 6-digit PIN code"),
  latitude: z.number({ invalid_type_error: "Mark the restaurant on the map" }).min(6).max(38),
  longitude: z.number({ invalid_type_error: "Mark the restaurant on the map" }).min(68).max(98),
  contactPhone: z.string().refine(validContactNumber, "Enter a valid restaurant phone number, with the area code for landlines"),
  contactEmail: z.string().email("Enter a valid business email"),
  cuisines: z.string().min(2, "Enter at least one cuisine"),
  openTime: hm,
  closeTime: hm,
  website: z.string().refine((v) => v === "" || /^https?:\/\/[^\s/.]+\.[^\s]+$/i.test(v), "Enter the full website address, starting with https://"),
});
export type RestaurantStep = { [K in keyof z.infer<typeof restaurantStepSchema>]: K extends "latitude" | "longitude" ? number | null : string };

const LIMITS: Partial<Record<keyof RestaurantStep, number>> = { name: 80, description: 500, businessType: 30, addressLine: 160, area: 60, city: 60, state: 60, pincode: 6, contactPhone: 20, contactEmail: 120, cuisines: 120, openTime: 5, closeTime: 5, website: 200 };

export function restaurantProblems(d: RestaurantStep): Partial<Record<keyof RestaurantStep, string>> {
  const p = restaurantStepSchema.safeParse(d);
  const out: Partial<Record<keyof RestaurantStep, string>> = {};
  if (!p.success) for (const i of p.error.issues) out[i.path[0] as keyof RestaurantStep] ??= i.message;
  if (!out.openTime && !out.closeTime) {
    let span = parseHM(d.closeTime) - parseHM(d.openTime);
    if (span <= 0) span += 24 * 60;
    if (d.openTime === d.closeTime || span < 90) out.closeTime = "Opening hours must cover at least one 90-minute sitting";
  }
  if (out.longitude && !out.latitude) out.latitude = out.longitude;
  delete out.longitude;
  return out;
}

export const stepOf = (a: PartnerApplication): RestaurantStep => ({
  name: a.name, description: a.description, businessType: a.businessType, addressLine: a.addressLine, area: a.area, city: a.city, state: a.state, pincode: a.pincode, latitude: a.latitude, longitude: a.longitude,
  contactPhone: a.contactPhone, contactEmail: a.contactEmail, cuisines: a.cuisines, openTime: a.openTime, closeTime: a.closeTime, website: a.website,
});

const listingData = (d: PartnerApplication | RestaurantStep) => ({
  name: d.name, description: d.description, area: d.area, address: [d.addressLine, d.area, [d.city, d.pincode].filter(Boolean).join(" ")].filter(Boolean).join(", "), cuisines: d.cuisines, openTime: d.openTime, closeTime: d.closeTime,
  ...(d.latitude !== null && d.longitude !== null ? { latitude: d.latitude, longitude: d.longitude } : {}),
});

/** Saves whatever was typed. Once it is complete, the draft restaurant exists and its menu and tables can be prepared. */
export async function saveRestaurantStep(owner: User, input: RestaurantStep): Promise<Result<{ problems: ReturnType<typeof restaurantProblems> }>> {
  const d = { ...input };
  for (const [k, max] of Object.entries(LIMITS)) (d as Record<string, unknown>)[k] = String(d[k as keyof RestaurantStep] ?? "").trim().slice(0, max);
  d.contactEmail = d.contactEmail.toLowerCase();
  d.cuisines = d.cuisines.split(",").map((c) => c.trim()).filter(Boolean).join(", ");
  if (d.latitude === null || d.longitude === null || !Number.isFinite(d.latitude) || !Number.isFinite(d.longitude)) d.latitude = d.longitude = null;
  const problems = restaurantProblems(d);
  const app = await ensureApplication(owner);
  return guard(() =>
    prisma.$transaction(async (tx) => {
      const a = await lockApplication(tx, app.id);
      if (!canEdit(a.status)) throw new BusinessError(FROZEN);
      let restaurantId = a.restaurantId;
      if (Object.keys(problems).length === 0) {
        if (!restaurantId) restaurantId = (await tx.restaurant.create({ data: { ...listingData(d), ownerId: owner.id, status: "DRAFT" } })).id;
        // A listed restaurant keeps its public details until an admin approves the new ones.
        else await tx.restaurant.updateMany({ where: { id: restaurantId, status: { not: "APPROVED" } }, data: listingData(d) });
      }
      await tx.partnerApplication.update({ where: { id: a.id }, data: { ...d, restaurantId, ...(a.status === "NOT_SUBMITTED" ? { status: "DRAFT" } : {}) } });
      return { problems };
    }),
  );
}

export async function setNotApplicable(owner: User, kind: string, reason: string): Promise<Result> {
  if (!(kind in DOCUMENTS) || kind === "OTHER" || !DOCUMENTS[kind as DocumentKind].optOut) return fail("This document is required.");
  const why = reason.trim().slice(0, 200);
  if (why && why.length < 5) return fail("Say briefly why this document does not apply.");
  const app = await ensureApplication(owner);
  return guard(() =>
    prisma.$transaction(async (tx) => {
      const a = await lockApplication(tx, app.id);
      if (!canEdit(a.status)) throw new BusinessError(FROZEN);
      const na = parseNotApplicable(a.notApplicable);
      if (why) na[kind as DocumentKind] = why;
      else delete na[kind as DocumentKind];
      await tx.partnerApplication.update({ where: { id: a.id }, data: { notApplicable: JSON.stringify(na) } });
      return undefined;
    }),
  );
}

// ---------- files ----------

const uploadsLimited = async (userId: string) => (await recordAttempt(`upload:${userId}`, 40, 3_600_000)).limited;

export interface UploadInput {
  kind: string;
  number: string;
  expiresOn: string; // YYYY-MM-DD or ""
  fileName: string;
  data: Buffer;
}

export async function uploadDocument(owner: User, input: UploadInput): Promise<Result<PartnerDocument>> {
  if (!(DOCUMENT_KINDS as readonly string[]).includes(input.kind)) return fail("Unknown document type.");
  const kind = input.kind as DocumentKind;
  const spec = DOCUMENTS[kind];
  if (!storageConfigured()) return fail(NO_STORAGE);
  const app = await ensureApplication(owner);
  if (!canEdit(app.status)) return fail(FROZEN);

  const number = input.number.replace(/\s+/g, kind === "TRADE_LICENCE" ? " " : "").trim().toUpperCase().slice(0, 40);
  if (spec.numberLabel && !number) return fail(`Enter the ${spec.numberLabel}.`);
  if (kind === "FSSAI" && !validFssai(number)) return fail("An FSSAI number has 14 digits and starts with 1 or 2. Check it against the certificate.");
  if (kind === "GSTIN" && !validGstin(number)) return fail("That GSTIN is not valid. Check the 15 characters against the certificate.");
  let expiresOn: Date | null = null;
  if (spec.expiry !== "none" && input.expiresOn) {
    expiresOn = /^\d{4}-\d{2}-\d{2}$/.test(input.expiresOn) ? new Date(`${input.expiresOn}T23:59:59`) : null;
    if (!expiresOn || Number.isNaN(expiresOn.getTime()) || expiresOn.getFullYear() > 2100) return fail("Enter a valid expiry date.");
    if (isExpired(expiresOn)) return fail("This document has expired. Upload the renewed one.");
  }
  if (spec.expiry === "required" && !expiresOn) return fail("Enter the date the document is valid until.");
  if (await uploadsLimited(owner.id)) return fail("Too many uploads. Please try again in an hour.");

  const clean = await checkDocument(input.data);
  if (!clean.ok) return clean;
  const file = clean.value;
  // Random path: nothing about the business or the original name.
  const path = `${app.id}/${randomUUID()}.${file.ext}`;
  try {
    await putFile(DOCUMENT_BUCKET, path, file.data, file.mime);
  } catch (err) {
    console.error("document upload", err instanceof Error ? err.message : err);
    return fail("The file could not be stored. Please try again.");
  }
  const saved = await guard(() =>
    prisma.$transaction(async (tx) => {
      const a = await lockApplication(tx, app.id);
      if (!canEdit(a.status)) throw new BusinessError(FROZEN);
      if (kind === "OTHER") {
        if ((await tx.partnerDocument.count({ where: { applicationId: a.id, kind, removedAt: null, status: { not: "REPLACE" } } })) >= MAX_OTHER_DOCUMENTS) throw new BusinessError(`You can add up to ${MAX_OTHER_DOCUMENTS} other documents.`);
        await tx.partnerDocument.updateMany({ where: { applicationId: a.id, kind, removedAt: null, status: "REPLACE" }, data: { removedAt: new Date() } });
      } else {
        await tx.partnerDocument.updateMany({ where: { applicationId: a.id, kind, removedAt: null }, data: { removedAt: new Date() } });
      }
      const na = parseNotApplicable(a.notApplicable);
      delete na[kind];
      await tx.partnerApplication.update({ where: { id: a.id }, data: { notApplicable: JSON.stringify(na), ...(a.status === "NOT_SUBMITTED" ? { status: "DRAFT" } : {}) } });
      return tx.partnerDocument.create({
        data: { applicationId: a.id, kind, number, expiresOn, path, fileName: displayName(input.fileName), mime: file.mime, size: file.data.length, sha256: createHash("sha256").update(file.data).digest("hex") },
      });
    }),
  ).catch(async (err) => {
    await removeFiles(DOCUMENT_BUCKET, [path]).catch(() => undefined);
    throw err;
  });
  if (!saved.ok) await removeFiles(DOCUMENT_BUCKET, [path]).catch(() => undefined);
  return saved;
}

export async function removeDocument(owner: User, documentId: string): Promise<Result> {
  const doc = await prisma.partnerDocument.findFirst({ where: { id: documentId, removedAt: null, application: { ownerId: owner.id } } });
  if (!doc) return fail("Document not found.");
  return guard(() =>
    prisma.$transaction(async (tx) => {
      const a = await lockApplication(tx, doc.applicationId);
      if (!canEdit(a.status)) throw new BusinessError(FROZEN);
      await tx.partnerDocument.update({ where: { id: doc.id }, data: { removedAt: new Date() } });
      return undefined;
    }),
  );
}

/** The document if this user may open it: its owner while it is current, or any administrator. */
export async function documentFor(user: User, documentId: string): Promise<PartnerDocument | null> {
  const doc = await prisma.partnerDocument.findUnique({ where: { id: documentId }, include: { application: { select: { ownerId: true, name: true } } } });
  if (!doc || doc.purgedAt) return null;
  if (user.role === "ADMIN") {
    await logActivity(user.id, "VERIFICATION_DOCUMENT_VIEWED", "PartnerDocument", doc.id, `${DOCUMENTS[doc.kind as DocumentKind]?.label ?? doc.kind} · ${doc.application.name}`);
    return doc;
  }
  return user.role === "PARTNER" && doc.application.ownerId === user.id && !doc.removedAt ? doc : null;
}

export async function uploadPhoto(owner: User, data: Buffer): Promise<Result<{ id: string; url: string }>> {
  if (!storageConfigured()) return fail(NO_STORAGE);
  const r = await prisma.restaurant.findFirst({ where: { ownerId: owner.id }, orderBy: { createdAt: "asc" } });
  if (!r) return fail("Save the restaurant details first, then add photos.");
  if (await uploadsLimited(owner.id)) return fail("Too many uploads. Please try again in an hour.");
  const clean = await checkPhoto(data);
  if (!clean.ok) return clean;
  const path = `${r.id}/${randomUUID()}.jpg`;
  try {
    await putFile(PHOTO_BUCKET, path, clean.value.data, clean.value.mime);
  } catch (err) {
    console.error("photo upload", err instanceof Error ? err.message : err);
    return fail("The photo could not be stored. Please try again.");
  }
  const url = publicUrl(path);
  const saved = await guard(() =>
    prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "Restaurant" WHERE "id" = ${r.id} FOR UPDATE`;
      if ((await tx.restaurantPhoto.count({ where: { restaurantId: r.id } })) >= MAX_PHOTOS) throw new BusinessError(`You can add up to ${MAX_PHOTOS} photos.`);
      const photo = await tx.restaurantPhoto.create({ data: { restaurantId: r.id, path, url } });
      await tx.restaurant.updateMany({ where: { id: r.id, imageUrl: "" }, data: { imageUrl: url } });
      return { id: photo.id, url };
    }),
  );
  if (!saved.ok) await removeFiles(PHOTO_BUCKET, [path]).catch(() => undefined);
  return saved;
}

export async function removePhoto(owner: User, photoId: string): Promise<Result> {
  const p = await prisma.restaurantPhoto.findFirst({ where: { id: photoId, restaurant: { ownerId: owner.id } } });
  if (!p) return fail("Photo not found.");
  await prisma.$transaction(async (tx) => {
    await tx.restaurantPhoto.deleteMany({ where: { id: p.id } });
    const next = await tx.restaurantPhoto.findFirst({ where: { restaurantId: p.restaurantId }, orderBy: { createdAt: "asc" } });
    await tx.restaurant.updateMany({ where: { id: p.restaurantId, imageUrl: p.url }, data: { imageUrl: next?.url ?? "" } });
  });
  await removeFiles(PHOTO_BUCKET, [p.path]).catch((err) => console.error("photo delete", err instanceof Error ? err.message : err));
  return ok(undefined);
}

// ---------- submission ----------

export type StepKey = "contact" | "restaurant" | "documents";
/** Everything that still blocks submission, by step. Checked again on the server when submitting. */
export function submissionProblems(app: PartnerApplication, owner: Pick<User, "emailVerifiedAt" | "phone">, docs: PartnerDocument[]): Record<StepKey, string[]> {
  return {
    contact: [
      // Without a mail server no code can be sent: the address stays "Not verified" and administrators see that.
      ...(owner.emailVerifiedAt || !emailCodesAvailable() ? [] : ["Verify your business email."]),
      ...(normaliseMobile(owner.phone ?? "") ? [] : ["Add a valid mobile number."]),
      ...(app.designation ? [] : ["Say whether you are the owner or an authorised representative."]),
    ],
    restaurant: Object.values(restaurantProblems(stepOf(app))).map((m) => `${m}.`),
    documents: documentProblems(docs, parseNotApplicable(app.notApplicable), app.requestedKinds.split(",").filter(Boolean)),
  };
}

export async function submitApplication(owner: User, acceptedTerms: boolean): Promise<Result> {
  if (!acceptedTerms) return fail("Accept the partner terms and privacy policy to submit.");
  const app = await ensureApplication(owner);
  const r = await guard(() =>
    prisma.$transaction(async (tx) => {
      const a = await lockApplication(tx, app.id);
      if (!canEdit(a.status)) throw new BusinessError(a.status === "SUSPENDED" ? "Your account is suspended." : "This application has already been submitted.");
      const [u, docs] = await Promise.all([tx.user.findUniqueOrThrow({ where: { id: owner.id } }), tx.partnerDocument.findMany({ where: { applicationId: a.id, removedAt: null } })]);
      const first = Object.values(submissionProblems(a, u, docs)).flat()[0];
      if (first) throw new BusinessError(first);
      const now = new Date();
      const next = await tx.partnerApplication.update({
        where: { id: a.id },
        data: { status: "PENDING", submittedAt: now, submissions: { increment: 1 }, termsVersion: TERMS_VERSION, termsAcceptedAt: now, decisionNote: null, requestedKinds: "" },
      });
      await syncListing(tx, next, "PENDING", null);
      await addEvent(tx, a, actorOf(owner), a.submissions ? "RESUBMITTED" : "SUBMITTED", a.status, "PENDING");
      await tellPartner(a, "Application submitted", `We received your application for ${a.name}. You will be notified when the review starts.`, tx);
      return next;
    }),
  );
  if (!r.ok) return r;
  await tellAdmins(r.value.submissions > 1 ? "Partner application resubmitted" : "New partner application", `${r.value.name} is waiting for verification.`, `/admin/verification/${r.value.id}`);
  await logActivity(owner.id, "RESTAURANT_SUBMITTED", "PartnerApplication", r.value.id, r.value.name);
  emailPartner(owner.id, "Application submitted", `We received your application for ${r.value.name}. You will be notified when the review starts.`);
  return ok(undefined);
}

// ---------- administrators ----------

export interface Duplicate {
  key: string;
  name: string;
  detail: string;
  reasons: string[];
  applicationId: string | null;
}

/** Other businesses that share a licence, GSTIN, file, phone or name and place. A hint for the reviewer, not proof. */
export async function findDuplicates(app: PartnerApplication, docs: PartnerDocument[]): Promise<Duplicate[]> {
  const out = new Map<string, Duplicate>();
  const add = (key: string, name: string, detail: string, applicationId: string | null, reason: string) => {
    const d = out.get(key) ?? { key, name, detail, reasons: [], applicationId };
    if (!d.reasons.includes(reason)) d.reasons.push(reason);
    out.set(key, d);
  };
  const live = docs.filter((d) => !d.removedAt);
  const numbered = live.filter((d) => d.number && d.kind !== "OTHER");
  const phone = normaliseMobile(app.contactPhone) ?? app.contactPhone.replace(/\D/g, "");
  const [others, sameDocs, restaurants] = await Promise.all([
    prisma.partnerApplication.findMany({
      where: { id: { not: app.id }, OR: [...(app.name ? [{ name: { equals: app.name, mode: "insensitive" as const } }] : []), ...(phone ? [{ contactPhone: { not: "" } }] : [])] },
      select: { id: true, name: true, city: true, pincode: true, status: true, contactPhone: true, restaurantId: true },
    }),
    live.length
      ? prisma.partnerDocument.findMany({
          where: { applicationId: { not: app.id }, removedAt: null, OR: [{ sha256: { in: live.map((d) => d.sha256) } }, ...numbered.map((d) => ({ kind: d.kind, number: d.number }))] },
          include: { application: { select: { id: true, name: true, city: true, status: true } } },
        })
      : [],
    app.name ? prisma.restaurant.findMany({ where: { name: { equals: app.name, mode: "insensitive" }, ownerId: { not: app.ownerId }, application: null }, select: { id: true, name: true, area: true, status: true } }) : [],
  ]);
  const label = (s: string) => STATUS_LABEL[s as VerificationStatus] ?? s;
  for (const o of others) {
    const detail = [o.city, label(o.status)].filter(Boolean).join(" · ");
    if (o.name && o.name.toLowerCase() === app.name.toLowerCase()) add(o.id, o.name, detail, o.id, o.pincode && o.pincode === app.pincode ? "Same name and PIN code" : "Same name");
    const p = normaliseMobile(o.contactPhone) ?? o.contactPhone.replace(/\D/g, "");
    if (p && p === phone) add(o.id, o.name || "Unnamed draft", detail, o.id, "Same restaurant phone");
  }
  for (const d of sameDocs) {
    const detail = [d.application.city, label(d.application.status)].filter(Boolean).join(" · ");
    if (numbered.some((x) => x.kind === d.kind && x.number === d.number)) add(d.application.id, d.application.name || "Unnamed draft", detail, d.application.id, `Same ${DOCUMENTS[d.kind as DocumentKind].numberLabel}`);
    if (live.some((x) => x.sha256 === d.sha256)) add(d.application.id, d.application.name || "Unnamed draft", detail, d.application.id, "Same file uploaded");
  }
  for (const r of restaurants) add(r.id, r.name, `${r.area} · listed before verification`, null, "Same name");
  return [...out.values()].sort((a, b) => b.reasons.length - a.reasons.length);
}

const DECISION: Record<AdminAction, { title: string; body: (name: string, reason: string) => string; done: string }> = {
  START_REVIEW: { title: "Verification started", body: (n) => `An administrator has started reviewing ${n}.`, done: "Review started." },
  APPROVE: { title: "You are verified", body: (n) => `${n} is approved and now listed on SmartDine with the Verified badge.`, done: "Approved. The restaurant is now listed." },
  REQUEST_INFO: { title: "More information needed", body: (n, r) => `We need more details to verify ${n}: ${r}`, done: "The partner has been asked for more information." },
  REJECT: { title: "Application not approved", body: (n, r) => `${n} was not approved. Reason: ${r}`, done: "Application rejected." },
  SUSPEND: { title: "Account suspended", body: (n, r) => `${n} is suspended and cannot take new bookings. Reason: ${r}`, done: "Suspended. The listing is hidden." },
  REVOKE: { title: "Verification withdrawn", body: (n, r) => `The verification of ${n} was withdrawn and the listing is hidden. Reason: ${r}`, done: "Verification revoked. The listing is hidden." },
  REINSTATE: { title: "Suspension lifted", body: (n) => `The suspension of ${n} was lifted. Your application is back under review.`, done: "Suspension lifted. Review the application to verify it." },
};

export async function decide(
  admin: User,
  applicationId: string,
  action: AdminAction,
  opts: { reason?: string; requested?: string[]; duplicatesChecked?: boolean } = {},
): Promise<Result<string>> {
  if (admin.role !== "ADMIN" || admin.status !== "ACTIVE") return fail("Only an administrator can do this.");
  const reason = (opts.reason ?? "").trim().slice(0, 500);
  const app = await prisma.partnerApplication.findUnique({ where: { id: applicationId } });
  if (!app) return fail("Application not found.");
  if (app.ownerId === admin.id) return fail("You cannot review your own application.");
  const requested = (opts.requested ?? []).filter((k): k is DocumentKind => (DOCUMENT_KINDS as readonly string[]).includes(k));

  if (action === "APPROVE" && !opts.duplicatesChecked) {
    const docs = await prisma.partnerDocument.findMany({ where: { applicationId, removedAt: null } });
    if ((await findDuplicates(app, docs)).length) return fail("Possible duplicates were found. Check them and tick the box before approving.");
  }

  const r = await guard(() =>
    prisma.$transaction(async (tx) => {
      const a = await lockApplication(tx, applicationId);
      const t = adminTransition(action, a.status);
      if (!t) throw new BusinessError(`This application is now "${STATUS_LABEL[a.status as VerificationStatus]}". Refresh the page.`);
      if (t.reason && reason.length < 5) throw new BusinessError("Give the partner a clear reason.");
      const now = new Date();
      if (action === "APPROVE") {
        const [u, docs] = await Promise.all([tx.user.findUniqueOrThrow({ where: { id: a.ownerId } }), tx.partnerDocument.findMany({ where: { applicationId: a.id, removedAt: null } })]);
        const first = Object.values(submissionProblems(a, u, docs)).flat()[0];
        if (first) throw new BusinessError(`Cannot approve yet. ${first}`);
        if (!a.restaurantId || !a.termsAcceptedAt) throw new BusinessError("Cannot approve: the application is incomplete.");
        if (u.status !== "ACTIVE") throw new BusinessError("Cannot approve: the partner's account is suspended.");
        await tx.partnerDocument.updateMany({ where: { applicationId: a.id, removedAt: null }, data: { status: "ACCEPTED" } });
        await tx.restaurant.update({ where: { id: a.restaurantId }, data: listingData(a) });
      }
      if (action === "REQUEST_INFO" && requested.length) {
        await tx.partnerDocument.updateMany({ where: { applicationId: a.id, removedAt: null, kind: { in: requested } }, data: { status: "REPLACE" } });
      }
      const note = t.reason ? reason : null;
      const next = await tx.partnerApplication.update({
        where: { id: a.id },
        data: { status: t.to, reviewerId: admin.id, decisionNote: action === "REINSTATE" ? null : note, requestedKinds: action === "REQUEST_INFO" ? requested.join(",") : a.requestedKinds, ...(action === "START_REVIEW" ? {} : { decidedAt: now }) },
      });
      await syncListing(tx, next, t.to, action === "REINSTATE" ? null : note);
      await addEvent(tx, a, actorOf(admin), action, a.status, t.to, reason);
      await tellPartner(a, DECISION[action].title, DECISION[action].body(a.name || "your restaurant", reason), tx);
      return { from: a.status, to: t.to, name: a.name };
    }),
  );
  if (!r.ok) return r;
  await logActivity(admin.id, "VERIFICATION_DECISION", "PartnerApplication", applicationId, `${r.value.name}: ${STATUS_LABEL[r.value.from as VerificationStatus]} → ${STATUS_LABEL[r.value.to]}${reason ? ` (${reason})` : ""}`);
  emailPartner(app.ownerId, DECISION[action].title, DECISION[action].body(app.name || "your restaurant", reason));
  return ok(DECISION[action].done);
}

/** A verified partner changed the listing's name or address: allowed, but recorded and shown to admins. */
export async function recordDetailsChange(owner: User, restaurantId: string, summary: string): Promise<void> {
  const app = await prisma.partnerApplication.findFirst({ where: { restaurantId, status: "VERIFIED" } });
  if (!app) return;
  await addEvent(prisma, app, actorOf(owner), "DETAILS_CHANGED", app.status, app.status, summary.slice(0, 500));
  await tellAdmins("Verified restaurant changed its details", `${app.name}: ${summary}`.slice(0, 300), `/admin/verification/${app.id}`);
}

// ---------- daily upkeep ----------


export async function runDailyUpkeep(now = new Date()): Promise<{ reminders: number; purged: number; codes: number }> {
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);
  let reminders = 0;
  const expiring = await prisma.partnerDocument.findMany({
    where: { removedAt: null, expiresOn: { lt: new Date(now.getTime() + 31 * 86_400_000) }, application: { status: "VERIFIED" } },
    include: { application: { select: { id: true, ownerId: true, name: true } } },
  });
  for (const d of expiring) {
    const due = reminderDue(d.expiresOn!, d.remindedDays, now);
    if (due === null) continue;
    // Claimed first, so two runs at once send one reminder.
    const claimed = await prisma.partnerDocument.updateMany({ where: { id: d.id, remindedDays: d.remindedDays }, data: { remindedDays: due } });
    if (!claimed.count) continue;
    const label = DOCUMENTS[d.kind as DocumentKind].label;
    const date = d.expiresOn!.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
    const title = due === 0 ? "A verification document has expired" : "A verification document expires soon";
    const body = due === 0 ? `Your ${label} was valid until ${date}. Contact SmartDine with the renewed document.` : `Your ${label} is valid until ${date}. Please renew it in time.`;
    await tellPartner(d.application, title, body);
    emailPartner(d.application.ownerId, title, body);
    if (due === 0) await tellAdmins("Verification document expired", `${d.application.name}: ${label} was valid until ${date}.`, `/admin/verification/${d.application.id}`);
    reminders++;
  }

  let purged = 0;
  if (storageConfigured()) {
    const old = await prisma.partnerDocument.findMany({
      where: {
        purgedAt: null,
        OR: [
          { removedAt: { lt: daysAgo(REMOVED_RETENTION_DAYS) } },
          { application: { status: "REJECTED", decidedAt: { lt: daysAgo(REJECTED_RETENTION_DAYS) } } },
          { application: { status: { in: ["DRAFT", "NOT_SUBMITTED"] }, updatedAt: { lt: daysAgo(ABANDONED_DRAFT_DAYS) } } },
        ],
      },
      take: 200,
    });
    if (old.length) {
      await removeFiles(DOCUMENT_BUCKET, old.map((d) => d.path));
      await prisma.partnerDocument.updateMany({ where: { id: { in: old.map((d) => d.id) } }, data: { purgedAt: now } });
      await prisma.partnerDocument.updateMany({ where: { id: { in: old.map((d) => d.id) }, removedAt: null }, data: { removedAt: now } });
      purged = old.length;
    }
  }
  const codes = (await prisma.contactCode.deleteMany({ where: { createdAt: { lt: daysAgo(1) } } })).count;
  return { reminders, purged, codes };
}
