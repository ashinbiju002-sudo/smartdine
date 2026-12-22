import nodemailer, { type Transporter } from "nodemailer";

/**
 * Outgoing email over SMTP. Optional, like Gemini: with no SMTP settings in .env, mail is skipped
 * (logged once) and the app keeps working on in-app notifications alone. Sending never throws,
 * so a mail outage can never undo or block a booking.
 *
 *   SMTP_HOST, SMTP_PORT (587 STARTTLS or 465 TLS), SMTP_USER, SMTP_PASS, MAIL_FROM, APP_URL
 */

export type Email = { to: string; subject: string; text: string; html: string };

let transporter: Transporter | null | undefined;
let warned = false;

function getTransporter(): Transporter | null {
  if (transporter !== undefined) return transporter;
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
    transporter = null;
    return transporter;
  }
  const port = Number(SMTP_PORT) || 587;
  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: SMTP_USER, pass: SMTP_PASS },
  });
  return transporter;
}

export function emailEnabled(): boolean {
  return getTransporter() !== null;
}

/** Absolute base URL for links in emails, e.g. http://192.168.1.20:3000 for a phone on the same Wi-Fi. */
export function appUrl(path = ""): string {
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL; // set by Vercel, without https://
  const base = (process.env.APP_URL || (vercel ? `https://${vercel}` : "http://localhost:3000")).replace(/\/+$/, "");
  return `${base}${path}`;
}

/** Sends one email; returns whether it was handed to the SMTP server. */
export async function sendEmail(mail: Email): Promise<boolean> {
  const t = getTransporter();
  if (!t) {
    if (!warned) {
      warned = true;
      console.info("[email] SMTP is not configured (SMTP_HOST, SMTP_USER, SMTP_PASS); emails are skipped.");
    }
    return false;
  }
  try {
    await t.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, ...mail });
    return true;
  } catch (err) {
    console.error(`[email] Could not send "${mail.subject}" to ${mail.to}:`, err instanceof Error ? err.message : err);
    return false;
  }
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
