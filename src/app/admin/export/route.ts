import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { parseRange, platformAnalytics } from "@/lib/services/analytics";
import { csvRow } from "@/lib/csv";

/** Platform report CSV: per-period series plus per-restaurant totals for the selected window. */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "ADMIN") return new NextResponse("Forbidden", { status: 403 });
  const range = parseRange(new URL(req.url).searchParams.get("range") ?? undefined);
  const a = await platformAnalytics(range);
  const lines = [
    csvRow(["section", "period_or_restaurant", "bookings", "signups", "preorder_value_inr", "covers", "cancelled"]),
    ...a.bookings.map((b, i) => csvRow(["series", b.label, b.value, a.signups[i]?.value ?? 0, a.gmv[i]?.value ?? 0, "", ""])),
    ...a.byRestaurant.map((r) => csvRow([`restaurant_last_${a.windowDays}_days`, r.name, r.bookings, "", r.gmv, r.covers, r.cancelled])),
  ];
  return new NextResponse(lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="smartdine-platform-${range}-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
