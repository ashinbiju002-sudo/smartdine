// Email verification for partners. A code counts only if the email was really handed to the mail server;
// nothing here ever reports success without one.
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import type { User } from "@prisma/client";
import { prisma } from "../db";
import { emailEnabled, sendEmail } from "../email";
import { withLock } from "../lock";
import { recordAttempt } from "../rateLimit";
import { fail, ok, type Result } from "../result";
import { renderEmail } from "../emailTemplate";
import { appUrl } from "../email";

export const CODE_MINUTES = 10;
export const RESEND_SECONDS = 60;
export const MAX_SENDS_PER_HOUR = 5;
export const MAX_ATTEMPTS = 5;

function secret(): string | null {
  const s = process.env.QR_SECRET?.trim() ?? "";
  return s.length >= 32 ? s : null;
}
const hashCode = (key: string, userId: string, target: string, code: string) => createHmac("sha256", key).update(`contact-code|${userId}|${target}|${code}`).digest("hex");

export const emailCodesAvailable = () => emailEnabled() && secret() !== null;

export async function sendEmailCode(user: User): Promise<Result> {
  if (user.emailVerifiedAt) return fail("Your email is already verified.");
  const key = secret();
  if (!emailEnabled() || !key) return fail("Email verification is not available yet. Your progress is saved; please try again later.");
  const last = await prisma.contactCode.findFirst({ where: { userId: user.id, channel: "EMAIL" }, orderBy: { createdAt: "desc" } });
  const wait = last ? RESEND_SECONDS - Math.floor((Date.now() - last.createdAt.getTime()) / 1000) : 0;
  if (wait > 0) return fail(`Please wait ${wait} seconds before asking for another code.`);
  if ((await recordAttempt(`email-code:${user.id}`, MAX_SENDS_PER_HOUR, 3_600_000)).limited) return fail("You have asked for several codes. Please try again in an hour.");

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  // A new code replaces older ones, and simultaneous requests leave one valid code.
  const row = await withLock(`contact-code:${user.id}`, async (tx) => {
    await tx.contactCode.updateMany({ where: { userId: user.id, channel: "EMAIL", consumedAt: null }, data: { expiresAt: new Date() } });
    return tx.contactCode.create({ data: { userId: user.id, channel: "EMAIL", target: user.email, codeHash: hashCode(key, user.id, user.email, code), expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000) } });
  });
  const sent = await sendEmail(
    renderEmail({
      to: user.email,
      subject: `${code} is your SmartDine code`,
      greeting: `Hi ${user.name.split(" ")[0]},`,
      intro: "Enter this code to verify your business email for SmartDine.",
      rows: [["Code", code], ["Valid for", `${CODE_MINUTES} minutes`]],
      note: "If you did not create a SmartDine partner account, ignore this email. Never share the code; SmartDine will not ask you for it.",
      cta: { label: "Continue your application", href: appUrl("/partner/onboarding?step=contact") },
    }),
  );
  if (!sent) {
    await prisma.contactCode.delete({ where: { id: row.id } });
    return fail("We could not send the email. Check that your address is correct and try again shortly.");
  }
  return ok(undefined);
}

export async function confirmEmailCode(user: User, input: string): Promise<Result> {
  if (user.emailVerifiedAt) return ok(undefined);
  const key = secret();
  const code = input.replace(/\s/g, "");
  if (!key || !/^\d{6}$/.test(code)) return fail("Enter the 6-digit code from the email.");
  const row = await prisma.contactCode.findFirst({ where: { userId: user.id, channel: "EMAIL", target: user.email, consumedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } });
  if (!row) return fail("That code has expired. Ask for a new one.");
  // The attempt is counted before comparing, in one statement, so parallel guesses cannot exceed the limit.
  const counted = await prisma.contactCode.updateMany({ where: { id: row.id, consumedAt: null, attempts: { lt: MAX_ATTEMPTS } }, data: { attempts: { increment: 1 } } });
  if (counted.count === 0) return fail("Too many wrong attempts. Ask for a new code.");
  const a = Buffer.from(hashCode(key, user.id, user.email, code));
  const b = Buffer.from(row.codeHash);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return fail("That code is not correct. Check the latest email and try again.");
  await prisma.$transaction([
    prisma.contactCode.update({ where: { id: row.id }, data: { consumedAt: new Date() } }),
    prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } }),
  ]);
  return ok(undefined);
}
