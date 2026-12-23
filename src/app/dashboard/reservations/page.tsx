import { ACTIVE_STATUSES } from "@/lib/logic/status";
import Link from "next/link";
import { ButtonLink } from "@/components/ButtonLink";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { inr, sp } from "@/lib/format";
import { minutesBetween } from "@/lib/logic/time";
import { cancelReservationAction } from "@/app/actions/customer";
import { Icon } from "@/components/Icon";
import { ReservationRow } from "@/components/ReservationRow";
import { ConfirmButton } from "@/components/ConfirmButton";
import { Empty, Flash, PageHeader } from "@/components/ui";

export const metadata = { title: "My reservations" };
const PAGE = 15;

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const TABS = {
  upcoming: "Upcoming",
  past: "Past visits",
  cancelled: "Cancelled & missed",
} as const;

export default async function MyReservationsPage({ searchParams }: Props) {
  const params = await searchParams;
  const user = await requireUser(["CUSTOMER"]);
  const tab = (Object.keys(TABS).includes(sp(params, "tab") ?? "") ? sp(params, "tab") : "upcoming") as keyof typeof TABS;
  const q = (sp(params, "q") ?? "").trim().slice(0, 60);
  const page = Math.max(1, Number(sp(params, "page") ?? "1") || 1);
  const now = new Date();

  const byTab: Record<keyof typeof TABS, Prisma.ReservationWhereInput> = {
    upcoming: { status: { in: ACTIVE_STATUSES }, endAt: { gt: now } },
    past: { OR: [{ status: "COMPLETED" }, { status: { in: ACTIVE_STATUSES }, endAt: { lte: now } }] },
    cancelled: { status: { in: ["CANCELLED", "NO_SHOW"] } },
  };
  const where: Prisma.ReservationWhereInput = {
    customerId: user.id,
    ...byTab[tab],
    ...(q ? { restaurant: { name: { contains: q, mode: "insensitive" } } } : {}),
  };
  const [rows, total, counts] = await Promise.all([
    prisma.reservation.findMany({
      where,
      include: { restaurant: true, table: true, orders: { where: { status: { not: "CANCELLED" } }, select: { total: true } } },
      orderBy: { startAt: tab === "upcoming" ? "asc" : "desc" },
      skip: (page - 1) * PAGE,
      take: PAGE,
    }),
    prisma.reservation.count({ where }),
    Promise.all((Object.keys(TABS) as (keyof typeof TABS)[]).map((k) => prisma.reservation.count({ where: { customerId: user.id, ...byTab[k] } }))),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const href = (o: Record<string, string>) => {
    const p = new URLSearchParams({ ...(tab !== "upcoming" ? { tab } : {}), ...(q ? { q } : {}), ...o });
    for (const [k, v] of [...p.entries()]) if (!v) p.delete(k);
    return `/dashboard/reservations${p.size ? `?${p}` : ""}`;
  };
  const backUrl = href({ page: page > 1 ? String(page) : "" });

  return (
    <>
      <PageHeader title="Reservations" subtitle="Manage upcoming bookings and look back at past visits" />
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />

      <div className="row-between">
        <nav className="tabs" aria-label="Reservation filter" style={{ flex: 1 }}>
          {(Object.keys(TABS) as (keyof typeof TABS)[]).map((k, i) => (
            <Link key={k} href={`/dashboard/reservations${k === "upcoming" ? "" : `?tab=${k}`}`} aria-current={tab === k ? "page" : undefined}>
              {TABS[k]} <span className="badge">{counts[i]}</span>
            </Link>
          ))}
        </nav>
        <form method="get" className="input-icon" style={{ minWidth: 220 }} role="search">
          {tab !== "upcoming" ? <input type="hidden" name="tab" value={tab} /> : null}
          <Icon name="search" />
          <input type="search" name="q" defaultValue={q} placeholder="Search restaurant" aria-label="Search by restaurant" />
        </form>
      </div>

      {rows.length === 0 ? (
        <Empty
          icon="calendar"
          title={q ? "No matching reservations" : tab === "upcoming" ? "No upcoming reservations" : "Nothing here yet"}
          action={
            <ButtonLink href="/restaurants" className="btn btn-gold btn-sm">
              Find a table
            </ButtonLink>
          }
        />
      ) : (
        <section className="card">
          <ul className="list">
            {rows.map((r) => {
              const spent = r.orders.reduce((s, o) => s + o.total, 0);
              const minsToStart = minutesBetween(now, r.startAt);
              const canCancel = r.status === "CONFIRMED" && minsToStart >= r.restaurant.cancelCutoffMin;
              return (
                <li key={r.id}>
                  <ReservationRow
                    id={r.id}
                    restaurantName={r.restaurant.name}
                    startAt={r.startAt}
                    partySize={r.partySize}
                    tableLabel={r.table.label}
                    status={r.status}
                    extra={
                      <small style={{ display: "block", marginTop: 2 }}>
                        {r.restaurant.area}
                        {spent ? ` · pre-order ${inr(spent)}` : ""}
                        {r.source !== "DIRECT" ? ` · via ${r.source.toLowerCase()}` : ""}
                      </small>
                    }
                    actions={
                      <>
                        {tab === "upcoming" && r.status === "CONFIRMED" ? (
                          <ButtonLink href={`/reservations/${r.id}#pass`} className="btn btn-sm">
                            <Icon name="qr" /> Pass
                          </ButtonLink>
                        ) : null}
                        {tab === "upcoming" ? (
                          <ButtonLink href={`/reservations/${r.id}`} className="btn btn-ghost btn-sm">
                            Manage
                          </ButtonLink>
                        ) : (
                          <ButtonLink href={`/restaurants/${r.restaurantId}?party=${r.partySize}`} className="btn btn-ghost btn-sm">
                            <Icon name="refresh" /> Book again
                          </ButtonLink>
                        )}
                        {canCancel ? (
                          <form action={cancelReservationAction}>
                            <input type="hidden" name="reservationId" value={r.id} />
                            <input type="hidden" name="back" value={backUrl} />
                            <ConfirmButton className="btn btn-danger btn-sm" message={`Cancel your table at ${r.restaurant.name}?`}>
                              Cancel
                            </ConfirmButton>
                          </form>
                        ) : null}
                      </>
                    }
                  />
                </li>
              );
            })}
          </ul>
          {pages > 1 ? (
            <nav className="row" aria-label="Pagination" style={{ marginTop: 14 }}>
              {page > 1 ? (
                <ButtonLink className="btn btn-ghost btn-sm" href={href({ page: String(page - 1) })}>
                  <Icon name="chevronLeft" /> Newer
                </ButtonLink>
              ) : null}
              <small>
                Page {page} of {pages}
              </small>
              {page < pages ? (
                <ButtonLink className="btn btn-ghost btn-sm" href={href({ page: String(page + 1) })}>
                  Older <Icon name="chevronRight" />
                </ButtonLink>
              ) : null}
            </nav>
          ) : null}
        </section>
      )}
    </>
  );
}
