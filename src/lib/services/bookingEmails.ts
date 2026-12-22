import { prisma } from "../db";
import { appUrl, escapeHtml, sendEmail } from "../email";
import { fmtDateTime, fullAddress } from "../format";

/**
 * Booking emails: a confirmation to the diner and a new-reservation notice to the restaurant owner.
 * Sent after the booking has committed, alongside (not instead of) the in-app notifications.
 * Never throws: a failed email leaves the booking and its notifications untouched.
 */
export async function sendBookingEmails(reservationId: string): Promise<void> {
  try {
    const res = await prisma.reservation.findUnique({
      where: { id: reservationId },
      include: {
        customer: { select: { name: true, email: true, phone: true } },
        table: { select: { label: true } },
        restaurant: { include: { owner: { select: { name: true, email: true } } } },
      },
    });
    if (!res) return;
    const r = res.restaurant;
    const when = fmtDateTime(res.startAt);
    const where = fullAddress(r);
    const party = `${res.partySize} ${res.partySize === 1 ? "guest" : "guests"}`;

    const diner = sendEmail(
      renderEmail({
        to: res.customer.email,
        subject: `Booking confirmed: ${r.name}, ${when}`,
        greeting: `Hi ${res.customer.name.split(" ")[0]},`,
        intro: `Your table at ${r.name} is booked.`,
        rows: [
          ["Restaurant", r.name],
          ["When", when],
          ["Party", party],
          ["Table", res.table.label],
          ...(where ? ([["Address", where]] as [string, string][]) : []),
          ...(res.notes ? ([["Your notes", res.notes]] as [string, string][]) : []),
        ],
        note: `You can change or cancel this booking up to ${r.cancelCutoffMin} minutes before the start time.`,
        cta: { label: "View your booking", href: appUrl(`/reservations/${res.id}`) },
      }),
    );

    const partner = sendEmail(
      renderEmail({
        to: r.owner.email,
        subject: `New reservation: party of ${res.partySize}, ${when}`,
        greeting: `Hi ${r.owner.name.split(" ")[0]},`,
        intro: `${r.name} has a new reservation through SmartDine.`,
        rows: [
          ["Guest", res.customer.name],
          ...(res.customer.phone ? ([["Phone", res.customer.phone]] as [string, string][]) : []),
          ["When", when],
          ["Party", party],
          ["Table", res.table.label],
          ["Booked via", sourceLabel(res.source)],
          ...(res.notes ? ([["Guest notes", res.notes]] as [string, string][]) : []),
        ],
        cta: { label: "Open reservations", href: appUrl("/partner/reservations") },
      }),
    );

    await Promise.all([diner, partner]);
  } catch (err) {
    console.error("[email] Booking emails failed:", err instanceof Error ? err.message : err);
  }
}

function sourceLabel(source: string): string {
  if (source === "AUTOPILOT") return "Autopilot meal plan";
  if (source === "RECOVERY") return "Waitlist (released slot)";
  return "Direct booking";
}

type Content = {
  to: string;
  subject: string;
  greeting: string;
  intro: string;
  rows: [string, string][];
  note?: string;
  cta: { label: string; href: string };
};

/** SmartDine's plain email layout, as text and HTML. Values are escaped. */
export function renderEmail(c: Content) {
  const text = [
    c.greeting,
    "",
    c.intro,
    "",
    ...c.rows.map(([k, v]) => `${k}: ${v}`),
    ...(c.note ? ["", c.note] : []),
    "",
    `${c.cta.label}: ${c.cta.href}`,
    "",
    "SmartDine",
  ].join("\n");

  const e = escapeHtml;
  const rows = c.rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:8px 0;color:#6b655c;width:120px;vertical-align:top">${e(k)}</td><td style="padding:8px 0;color:#1d1b18">${e(v)}</td></tr>`,
    )
    .join("");
  const html = `<!DOCTYPE html>
<html><body style="margin:0;padding:24px;background:#f4f1ea;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e6e1d6;border-radius:12px;padding:28px">
    <p style="margin:0 0 20px;font-size:17px;font-weight:800;color:#090f26">Smart<span style="color:#ff4500">Dine</span></p>
    <p style="margin:0 0 8px;color:#1d1b18">${e(c.greeting)}</p>
    <p style="margin:0 0 16px;color:#1d1b18">${e(c.intro)}</p>
    <table style="width:100%;border-collapse:collapse;border-top:1px solid #eeeae2;border-bottom:1px solid #eeeae2">${rows}</table>
    ${c.note ? `<p style="margin:16px 0 0;color:#6b655c;font-size:14px">${e(c.note)}</p>` : ""}
    <p style="margin:24px 0 0"><a href="${e(c.cta.href)}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:#b4502b;color:#ffffff;text-decoration:none;font-weight:500">${e(c.cta.label)}</a></p>
  </div>
</body></html>`;

  return { to: c.to, subject: c.subject, text, html };
}
