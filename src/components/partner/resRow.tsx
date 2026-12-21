import { fmtTime, inr } from "@/lib/format";
import { bookingRef } from "@/lib/services/reservations";
import { lateLabel } from "@/lib/logic/lateness";
import { amountDue, depositRequired, netPaid, type PaidLite } from "@/lib/logic/payments";
import { paymentLabel } from "@/lib/services/payments";
import { initials } from "../ui";
import { ReservationActions } from "./ReservationActions";
import type { ResRow } from "./ReservationTable";

type Source = {
  id: string;
  customerId: string;
  startAt: Date;
  endAt: Date;
  partySize: number;
  status: string;
  notes: string;
  lateByMin: number;
  lateReportedAt: Date | null;
  customer: { name: string; phone: string | null; allergies?: string };
  table: { label: string; capacity: number; zone: string };
  orders: { total: number }[];
  payments?: PaidLite[];
};

/** Serialisable row (plus server-rendered action menu) for the client reservation table. */
export function toResRow(x: Source, opts: { back: string; visits?: number; now?: Date; depositPerGuest?: number }): ResRow {
  const visits = opts.visits ?? 0;
  const pre = x.orders.reduce((s, o) => s + o.total, 0);
  const paid = netPaid(x.payments ?? []);
  const due = amountDue(x.status, depositRequired(opts.depositPerGuest ?? 0, x.partySize), pre, paid);
  return {
    id: x.id,
    ref: bookingRef(x.id),
    at: x.startAt.getTime(),
    time: fmtTime(x.startAt),
    until: fmtTime(x.endAt),
    late: x.status === "CONFIRMED" ? lateLabel(x.lateByMin, x.lateReportedAt, fmtTime) : null,
    name: x.customer.name,
    initials: initials(x.customer.name),
    phone: x.customer.phone,
    party: x.partySize,
    table: x.table.label,
    tableInfo: `${x.table.capacity} seats · ${x.table.zone}`,
    preorder: x.orders.length ? inr(pre) : null,
    payment: paymentLabel(due, paid),
    paidInFull: paid > 0 && due.total === 0,
    status: x.status,
    notes: x.notes,
    allergies: x.customer.allergies ?? "",
    badge: visits >= 2 ? `${visits} visits` : null,
    actions: <ReservationActions res={x} back={opts.back} now={opts.now} />,
  };
}
