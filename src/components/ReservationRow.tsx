import Link from "next/link";
import type { ReactNode } from "react";
import { fmtTime } from "@/lib/format";
import { Icon } from "./Icon";
import { StatusBadge } from "./ui";

export function DateChip({ date }: { date: Date }) {
  return (
    <span className="date-chip" aria-hidden>
      <b>{date.toLocaleDateString("en-IN", { month: "short" })}</b>
      <span>{date.getDate()}</span>
    </span>
  );
}

export function ReservationRow({
  id,
  restaurantName,
  startAt,
  partySize,
  tableLabel,
  status,
  extra,
  actions,
}: {
  id: string;
  restaurantName: string;
  startAt: Date;
  partySize: number;
  tableLabel?: string;
  status: string;
  extra?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="res-row">
      <DateChip date={startAt} />
      <div className="grow" style={{ minWidth: 0 }}>
        <Link href={`/reservations/${id}`} style={{ fontWeight: 650, color: "var(--ink)" }}>
          {restaurantName}
        </Link>
        <div className="r-meta" style={{ fontSize: "0.85rem" }}>
          <span className="row-tight">
            <Icon name="clock" width={14} height={14} />
            {startAt.toLocaleDateString("en-IN", { weekday: "short" })} {fmtTime(startAt)}
          </span>
          <span className="row-tight">
            <Icon name="users" width={14} height={14} />
            {partySize}
          </span>
          {tableLabel ? (
            <span className="row-tight">
              <Icon name="table" width={14} height={14} />
              {tableLabel}
            </span>
          ) : null}
        </div>
        {extra}
      </div>
      <div className="row-tight" style={{ justifyContent: "flex-end" }}>
        <StatusBadge status={status} />
        {actions}
      </div>
    </div>
  );
}
