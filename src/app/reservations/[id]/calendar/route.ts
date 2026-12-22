import { fullAddress } from "@/lib/format";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { bookingRef } from "@/lib/services/reservations";

/** iCalendar (.ics) download for the signed-in customer's own reservation. */

function icsDate(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}
function esc(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/[,;]/g, (m) => `\\${m}`).replace(/\r?\n/g, "\\n");
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return new NextResponse("Sign in required", { status: 401 });
  const res = await prisma.reservation.findUnique({ where: { id }, include: { restaurant: true, table: true } });
  if (!res || res.customerId !== user.id) return new NextResponse("Not found", { status: 404 });
  const ref = bookingRef(res.id);
  const body = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//SmartDine//Reservations//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${res.id}@smartdine.local`,
    `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(res.startAt)}`,
    `DTEND:${icsDate(res.endAt)}`,
    `SUMMARY:${esc(`Table at ${res.restaurant.name}`)}`,
    `LOCATION:${esc(fullAddress(res.restaurant))}`,
    `DESCRIPTION:${esc(`Booking ${ref} · party of ${res.partySize} · table ${res.table.label}`)}`,
    `STATUS:${res.status === "CANCELLED" ? "CANCELLED" : "CONFIRMED"}`,
    "BEGIN:VALARM",
    "TRIGGER:-PT2H",
    "ACTION:DISPLAY",
    `DESCRIPTION:${esc(`Dinner at ${res.restaurant.name}`)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="smartdine-${ref}.ics"`,
      "Cache-Control": "private, no-store",
    },
  });
}
