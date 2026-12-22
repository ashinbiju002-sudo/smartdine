"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { createSession, hashPassword, requireUser, verifyPassword } from "@/lib/auth";
import { withMessage } from "@/lib/format";
import { passwordSchema } from "@/lib/passwordRules";
import { recordAttempt } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";
import { logActivity } from "@/lib/activity";
import { canEdit, normaliseMobile } from "@/lib/logic/verification";
import { confirmEmailCode, sendEmailCode } from "@/lib/services/contactCodes";
import { ensureApplication, removeDocument, removePhoto, saveRestaurantStep, setNotApplicable, submitApplication } from "@/lib/services/verification";

const str = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();
const step = (s: string) => `/partner/onboarding?step=${s}`;
const DESIGNATIONS = ["OWNER", "REPRESENTATIVE"];

const accountSchema = z.object({
  name: z.string().trim().min(2, "Enter your full name").max(60, "Name is too long"),
  email: z.string().trim().toLowerCase().email("Enter a valid business email").max(120),
  phone: z.string().transform((v, ctx) => {
    const n = normaliseMobile(v);
    if (!n) ctx.addIssue({ code: "custom", message: "Enter a valid 10-digit Indian mobile number" });
    return n ?? "";
  }),
  password: passwordSchema,
  designation: z.enum(["OWNER", "REPRESENTATIVE"], { errorMap: () => ({ message: "Say whether you are the owner or an authorised representative" }) }),
});

/** Step 1. Creates the partner account and an empty draft application. */
export async function registerPartnerAction(fd: FormData) {
  const to = "/register/partner";
  const p = accountSchema.safeParse({ name: fd.get("name") ?? "", email: fd.get("email") ?? "", phone: str(fd, "phone"), password: fd.get("password") ?? "", designation: fd.get("designation") });
  if (!p.success) redirect(withMessage(to, "error", p.error.issues[0].message));
  if ((await recordAttempt(`register:ip:${await clientIp()}`, 20, 3_600_000)).limited) redirect(withMessage(to, "error", "Too many sign-ups from this connection. Please try again in an hour."));
  const { name, email, phone, password, designation } = p.data;
  if (await prisma.user.findUnique({ where: { email } })) redirect(withMessage(to, "error", "An account with this email already exists. Try signing in."));
  const user = await prisma.user.create({
    data: { name, email, phone, role: "PARTNER", passwordHash: await hashPassword(password), partnerApplication: { create: { designation, contactPhone: phone, contactEmail: email } } },
  });
  await createSession(user.id);
  await logActivity(user.id, "AUTH_REGISTER", "User", user.id, "partner account created");
  redirect(step("contact"));
}

export async function sendEmailCodeAction() {
  const user = await requireUser(["PARTNER"]);
  const r = await sendEmailCode(user);
  redirect(withMessage(step("contact"), r.ok ? "ok" : "error", r.ok ? `Code sent to ${user.email}.` : r.error));
}

export async function confirmEmailCodeAction(fd: FormData) {
  const user = await requireUser(["PARTNER"]);
  const r = await confirmEmailCode(user, str(fd, "code"));
  redirect(withMessage(step("contact"), r.ok ? "ok" : "error", r.ok ? "Email verified." : r.error));
}

/** For a mistyped address. Only before it is verified, and only with the password. */
export async function changeUnverifiedEmailAction(fd: FormData) {
  const user = await requireUser(["PARTNER"]);
  const to = step("contact");
  if (user.emailVerifiedAt) redirect(withMessage(to, "error", "Your email is already verified."));
  if ((await recordAttempt(`email-change:${user.id}`, 5, 3_600_000)).limited) redirect(withMessage(to, "error", "Too many attempts. Please try again in an hour."));
  const email = accountSchema.shape.email.safeParse(str(fd, "email"));
  if (!email.success) redirect(withMessage(to, "error", email.error.issues[0].message));
  if (!(await verifyPassword(String(fd.get("password") ?? "").slice(0, 200), user.passwordHash))) redirect(withMessage(to, "error", "Your password is incorrect."));
  if (await prisma.user.findUnique({ where: { email: email.data } })) redirect(withMessage(to, "error", "An account with this email already exists."));
  // Conditional, so it cannot replace an address that was verified a moment ago in another tab.
  const changed = await prisma.user.updateMany({ where: { id: user.id, emailVerifiedAt: null }, data: { email: email.data } });
  if (changed.count) await logActivity(user.id, "SETTINGS_CHANGED", "User", user.id, "unverified email address corrected");
  redirect(withMessage(to, changed.count ? "ok" : "error", changed.count ? "Email address updated. Send a code to verify it." : "Your email is already verified."));
}

export async function saveContactAction(fd: FormData) {
  const user = await requireUser(["PARTNER"]);
  const app = await ensureApplication(user);
  if (!canEdit(app.status)) redirect(withMessage("/partner/verification", "error", "Your application cannot be changed right now."));
  const phone = normaliseMobile(str(fd, "phone"));
  const designation = str(fd, "designation");
  if (!phone) redirect(withMessage(step("contact"), "error", "Enter a valid 10-digit Indian mobile number."));
  if (!DESIGNATIONS.includes(designation)) redirect(withMessage(step("contact"), "error", "Say whether you are the owner or an authorised representative."));
  await prisma.$transaction([prisma.user.update({ where: { id: user.id }, data: { phone } }), prisma.partnerApplication.update({ where: { id: app.id }, data: { designation } })]);
  redirect(step("restaurant"));
}

export async function saveRestaurantStepAction(fd: FormData) {
  const user = await requireUser(["PARTNER"]);
  const num = (k: string) => (str(fd, k) === "" ? null : Number(str(fd, k)));
  const r = await saveRestaurantStep(user, {
    name: str(fd, "name"), description: str(fd, "description"), businessType: str(fd, "businessType"), addressLine: str(fd, "addressLine"), area: str(fd, "area"), city: str(fd, "city"), state: str(fd, "state"), pincode: str(fd, "pincode"),
    latitude: num("latitude"), longitude: num("longitude"), contactPhone: str(fd, "contactPhone"), contactEmail: str(fd, "contactEmail"), cuisines: str(fd, "cuisines"), openTime: str(fd, "openTime"), closeTime: str(fd, "closeTime"), website: str(fd, "website"),
  });
  if (!r.ok) redirect(withMessage("/partner/verification", "error", r.error));
  revalidatePath("/partner", "layout");
  if (str(fd, "intent") === "later") redirect(withMessage("/partner/verification", "ok", "Progress saved."));
  const missing = Object.keys(r.value.problems).length;
  if (missing) redirect(`${step("restaurant")}&check=1`);
  redirect(withMessage(step("restaurant"), "ok", "Restaurant details saved.") + "#photos");
}

export async function setNotApplicableAction(fd: FormData) {
  const user = await requireUser(["PARTNER"]);
  const clear = str(fd, "clear") === "1";
  if (!clear && !str(fd, "reason")) redirect(withMessage(step("documents"), "error", "Say briefly why this document does not apply."));
  const r = await setNotApplicable(user, str(fd, "kind"), clear ? "" : str(fd, "reason"));
  redirect(r.ok ? step("documents") : withMessage(step("documents"), "error", r.error));
}

export async function removeDocumentAction(fd: FormData) {
  const user = await requireUser(["PARTNER"]);
  const r = await removeDocument(user, str(fd, "documentId"));
  redirect(withMessage(step("documents"), r.ok ? "ok" : "error", r.ok ? "Document removed." : r.error));
}

export async function removePhotoAction(fd: FormData) {
  const user = await requireUser(["PARTNER"]);
  const r = await removePhoto(user, str(fd, "photoId"));
  redirect(withMessage(step("restaurant"), r.ok ? "ok" : "error", r.ok ? "Photo removed." : r.error) + "#photos");
}

export async function submitApplicationAction(fd: FormData) {
  const user = await requireUser(["PARTNER"]);
  const r = await submitApplication(user, str(fd, "terms") === "on");
  if (!r.ok) redirect(withMessage(step("review"), "error", r.error));
  revalidatePath("/partner", "layout");
  redirect(withMessage("/partner/verification", "ok", "Application submitted."));
}
