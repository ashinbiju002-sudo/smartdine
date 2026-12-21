import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { bookingRef } from "@/lib/services/reservations";
import { RANGE_WINDOW_DAYS, parseRange } from "@/lib/services/analytics";
import { csvRow } from "@/lib/csv";

/** CSV of this partner's reservations in the selected analytics window. */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "PARTNER") return new NextResponse("Forbidden", { status: 403 });
  const r = await prisma.restaurant.findFirst({ where: { ownerId: user.id } });
  if (!r) return new NextResponse("No restaurant", { status: 404 });
  const range = parseRange(new URL(req.url).searchParams.get("range") ?? undefined);
  const from = new Date(Date.now() - RANGE_WINDOW_DAYS[range] * 86_400_000);
  const rows = await prisma.reservation.findMany({
    where: { restaurantId: r.id, startAt: { gte: from, lte: new Date() } },
    include: { customer: { select: { name: true } }, table: { select: { label: true } }, orders: { where: { status: { not: "CANCELLED" } }, select: { total: true } } },
    orderBy: { startAt: "asc" },
  });
  const lines = [
    csvRow(["reference", "start", "party_size", "table", "guest", "status", "source", "preorder_total_inr"]),
    ...rows.map((x) =>
      csvRow([bookingRef(x.id), x.startAt.toISOString(), x.partySize, x.table.label, x.customer.name, x.status, x.source, x.orders.reduce((s, o) => s + o.total, 0)]),
    ),
  ];
  return new NextResponse(lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="reservations-${range}-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
