"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { createSession, destroySession, dummyPasswordHash, getCurrentUser, hashPassword, homeFor, requireUser, verifyPassword } from "@/lib/auth";
import { withMessage } from "@/lib/format";
import { safePath } from "@/lib/safe";
import { clearFailures, isLimited, recordAttempt, undoFailure } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";
import { logActivity } from "@/lib/activity";

const registerSchema = z.object({
  name: z.string().trim().min(2, "Name is too short").max(60, "Name is too long"),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(120),
  phone: z
    .string()
    .trim()
    .max(20)
    .regex(/^[+\d][\d\s-]{6,19}$/, "Enter a valid phone number")
    .optional(),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(100)
    .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), "Password needs at least one letter and one number"),
  role: z.enum(["CUSTOMER", "PARTNER"]),
});

const FAIL_WINDOW_MS = 15 * 60_000;
const MAX_PER_EMAIL = 5;
const MAX_PER_IP = 25;

const REGISTER_WINDOW_MS = 60 * 60_000;
const MAX_REGISTER_PER_IP = 20;

export async function registerAction(formData: FormData) {
  const parsed = registerSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    phone: formData.get("phone") || undefined,
    password: formData.get("password"),
    role: formData.get("role") ?? "CUSTOMER",
  });
  const role = formData.get("role") === "PARTNER" ? "PARTNER" : "CUSTOMER";
  if (!parsed.success) redirect(withMessage(`/register?role=${role}`, "error", parsed.error.issues[0].message));
  const { name, email, phone, password } = parsed.data;
  // Slows down bulk sign-ups and checking which emails have accounts.
  const registerKey = `register:ip:${await clientIp()}`;
  if ((await recordAttempt(registerKey, MAX_REGISTER_PER_IP, REGISTER_WINDOW_MS)).limited) {
    redirect(withMessage(`/register?role=${role}`, "error", "Too many sign-ups from this connection. Please try again in an hour."));
  }
  const exists = await prisma.user.findUnique({ where: { email } });
  if (exists) redirect(withMessage(`/register?role=${role}`, "error", "An account with this email already exists. Try signing in."));
  const user = await prisma.user.create({
    data: { name, email, phone, role: parsed.data.role, passwordHash: await hashPassword(password) },
  });
  await createSession(user.id);
  await logActivity(user.id, "AUTH_REGISTER", "User", user.id, `${parsed.data.role.toLowerCase()} account created`);
  redirect(parsed.data.role === "PARTNER" ? "/partner/onboarding" : withMessage("/profile", "ok", "Account created. Set your food preferences for better recommendations."));
}

export async function loginAction(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase().slice(0, 120);
  const password = String(formData.get("password") ?? "").slice(0, 200);
  const next = String(formData.get("next") ?? "");
  const loginUrl = next ? `/login?next=${encodeURIComponent(safePath(next, ""))}` : "/login";
  const ip = await clientIp();
  const emailKey = `login:email:${email}`;
  const ipKey = `login:ip:${ip}`;

  let [byEmail, byIp] = await Promise.all([isLimited(emailKey, MAX_PER_EMAIL), isLimited(ipKey, MAX_PER_IP)]);
  if (!byEmail.limited && !byIp.limited) {
    // Counted before the slow password check, so a burst of parallel guesses cannot slip past the limit.
    [byEmail, byIp] = await Promise.all([recordAttempt(emailKey, MAX_PER_EMAIL, FAIL_WINDOW_MS), recordAttempt(ipKey, MAX_PER_IP, FAIL_WINDOW_MS)]);
  }
  if (byEmail.limited || byIp.limited) {
    const mins = Math.ceil(Math.max(byEmail.retryAfterSec, byIp.retryAfterSec) / 60);
    await logActivity(null, "AUTH_LOGIN_BLOCKED", "User", null, `Too many attempts for ${email || "(blank)"}`);
    redirect(withMessage(loginUrl, "error", `Too many sign-in attempts. Please wait ${mins} minute${mins === 1 ? "" : "s"} and try again.`));
  }

  const user = email ? await prisma.user.findUnique({ where: { email } }) : null;
  // Always run bcrypt so response time does not reveal whether the email exists.
  const valid = await verifyPassword(password, user?.passwordHash ?? (await dummyPasswordHash()));
  if (!user || !valid) {
    await logActivity(user?.id ?? null, "AUTH_LOGIN_FAILED", "User", user?.id ?? null, `Failed sign-in for ${email || "(blank)"}`);
    redirect(withMessage(loginUrl, "error", "Incorrect email or password."));
  }
  await undoFailure(ipKey);
  if (user.status !== "ACTIVE") redirect(withMessage("/login", "error", "This account is suspended. Contact the administrator."));
  await clearFailures(emailKey);
  await createSession(user.id);
  await logActivity(user.id, "AUTH_LOGIN", "User", user.id, `${user.role.toLowerCase()} signed in`);
  redirect(safePath(next, homeFor(user.role)));
}

export async function logoutAction() {
  const user = await getCurrentUser();
  await destroySession();
  if (user) await logActivity(user.id, "AUTH_LOGOUT", "User", user.id, "signed out");
  redirect("/");
}

const newPasswordSchema = registerSchema.shape.password;

/** Change password: verifies the current one, then signs out every other session. */
export async function changePasswordAction(formData: FormData) {
  const user = await requireUser();
  const back = safePath(String(formData.get("back") ?? ""), "/profile");
  const current = String(formData.get("current") ?? "").slice(0, 200);
  const next = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  const key = `pwchange:${user.id}`;
  if ((await recordAttempt(key, MAX_PER_EMAIL, FAIL_WINDOW_MS)).limited) redirect(withMessage(back, "error", "Too many attempts. Please wait 15 minutes."));
  if (!(await verifyPassword(current, user.passwordHash))) {
    redirect(withMessage(back, "error", "Your current password is incorrect."));
  }
  await clearFailures(key);
  const parsed = newPasswordSchema.safeParse(next);
  if (!parsed.success) redirect(withMessage(back, "error", parsed.error.issues[0].message));
  if (next !== confirm) redirect(withMessage(back, "error", "The new passwords do not match."));
  if (next === current) redirect(withMessage(back, "error", "Choose a password different from the current one."));
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(next) } });
  await prisma.session.deleteMany({ where: { userId: user.id } });
  await createSession(user.id);
  await logActivity(user.id, "SETTINGS_CHANGED", "User", user.id, "password changed; other sessions signed out");
  redirect(withMessage(back, "ok", "Password changed. Other devices have been signed out."));
}