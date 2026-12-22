import { prisma } from "@/lib/db";
import { requirePartner } from "@/lib/auth";
import { timeAgo } from "@/lib/format";
import { bookingRef } from "@/lib/services/reservations";
import { QrScanner } from "@/components/partner/QrScanner";
import { Card, EmptyInline, PtHead } from "@/components/partner/ui";

export const metadata = { title: "Scan QR · Partner" };
export const dynamic = "force-dynamic";

const RESULT_LABEL: Record<string, string> = {
  CHECKED_IN: "Checked in",
  UNDONE: "Check-in undone",
  VALID: "Valid, looked up",
  ALREADY_CHECKED_IN: "Already checked in",
  CANCELLED: "Cancelled booking",
  EXPIRED: "Expired booking",
  TOO_EARLY: "Too early",
  WRONG_RESTAURANT: "Another restaurant's booking",
  INVALID: "Not recognised",
  RATE_LIMITED: "Paused after too many failed scans",
};
const METHOD_LABEL: Record<string, string> = { CAMERA: "camera", IMAGE: "image", MANUAL: "by hand" };

export default async function ScanPage() {
  const { restaurant } = await requirePartner();
  const now = new Date();
  const events = await prisma.checkInEvent.findMany({
    where: { restaurantId: restaurant.id },
    include: { reservation: { select: { id: true, customer: { select: { name: true } } } }, staff: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 8,
  });
  return (
    <>
      <PtHead title="Scan customer QR" description="Scan the code on the guest's booking pass, check the details, then confirm their arrival." />
      <div className="scan-layout">
        <QrScanner />
        <Card title="Recent scans" flush>
          {events.length === 0 ? (
            <EmptyInline title="No scans yet">Every scan and check-in is listed here.</EmptyInline>
          ) : (
            <ul className="pt-list">
              {events.map((e) => (
                <li key={e.id}>
                  <div className="grow">
                    <strong>{e.reservation ? e.reservation.customer.name : "Unknown code"}</strong>
                    <small>
                      {RESULT_LABEL[e.result] ?? e.result}
                      {e.reservation ? ` · ${bookingRef(e.reservation.id)}` : ""}
                    </small>
                    <small>
                      {timeAgo(e.createdAt, now)}, {METHOD_LABEL[e.method] ?? e.method}
                      {e.staff ? `, ${e.staff.name}` : ""}
                    </small>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
