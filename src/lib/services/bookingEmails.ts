import { prisma } from "../db";
import { appUrl, sendEmail } from "../email";
import { renderEmail } from "../emailTemplate";
import { bookingRef, fmtDateTime, fullAddress } from "../format";

/**
 * Booking emails: a confirmation to the diner, a new-reservation notice to the restaurant owner and a
 * copy to every active administrator.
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
    const admins = await prisma.user.findMany({ where: { role: "ADMIN", status: "ACTIVE" }, select: { name: true, email: true } });
    const r = res.restaurant;
    const when = fmtDateTime(res.startAt);
    const where = fullAddress(r);
    const booking = {
      startAt: res.startAt,
      party: `${res.partySize} ${res.partySize === 1 ? "guest" : "guests"}`,
      table: res.table.label,
      reference: bookingRef(res.id),
    };
    const optional = (label: string, value: string | null): [string, string][] => (value ? [[label, value]] : []);

    const diner = renderEmail({
      to: res.customer.email,
      subject: `Booking confirmed: ${r.name}, ${when}`,
      status: "Booking confirmed",
      title: r.name,
      greeting: `Hi ${firstName(res.customer.name)},`,
      intro: "Your table is booked. Here are the details.",
      booking,
      rows: [...optional("Address", where), ...optional("Your notes", res.notes)],
      note: `You can change or cancel this booking up to ${r.cancelCutoffMin} minutes before the start time.`,
      cta: { label: "View your booking", href: appUrl(`/reservations/${res.id}`) },
      reason: "You received this email because you booked a table with SmartDine.",
    });

    const owner = renderEmail({
      to: r.owner.email,
      subject: `New reservation: party of ${res.partySize}, ${when}`,
      status: "New reservation",
      title: res.customer.name,
      greeting: `Hi ${firstName(r.owner.name)},`,
      intro: `${r.name} has a new reservation through SmartDine.`,
      booking,
      rows: [
        ["Guest", res.customer.name],
        ...optional("Phone", res.customer.phone),
        ["Booked via", sourceLabel(res.source)],
        ...optional("Guest notes", res.notes),
      ],
      cta: { label: "Open reservations", href: appUrl("/partner/reservations") },
      reason: "You received this email because you manage this restaurant on SmartDine.",
    });

    // An administrator who also owns the restaurant already gets the owner's email.
    const copies = admins
      .filter((a) => a.email !== r.owner.email)
      .map((a) =>
        renderEmail({
          to: a.email,
          subject: `New booking at ${r.name}: party of ${res.partySize}, ${when}`,
          status: "New booking",
          title: r.name,
          greeting: `Hi ${firstName(a.name)},`,
          intro: `${res.customer.name} booked a table through SmartDine.`,
          booking,
          // Notes can hold health details, so they go to the restaurant only.
          rows: [["Guest", res.customer.name], ["Email", res.customer.email], ...optional("Phone", res.customer.phone), ["Booked via", sourceLabel(res.source)]],
          cta: { label: "Open all reservations", href: appUrl("/admin/reservations") },
          reason: "You received this email because you are a SmartDine administrator.",
        }),
      );

    await Promise.all([diner, owner, ...copies].map((m) => sendEmail(m)));
  } catch (err) {
    console.error("[email] Booking emails failed:", err instanceof Error ? err.message : err);
  }
}

const firstName = (name: string) => name.split(" ")[0];

function sourceLabel(source: string): string {
  if (source === "AUTOPILOT") return "Autopilot meal plan";
  if (source === "RECOVERY") return "Waitlist (released slot)";
  return "Direct booking";
}
