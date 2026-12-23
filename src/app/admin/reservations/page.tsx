import Link from "next/link";
import { ButtonLink } from "@/components/ButtonLink";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtDateTime, sp } from "@/lib/format";
import { bookingRef } from "@/lib/services/reservations";
import { Icon } from "@/components/Icon";
import { Empty, PageHeader, Stat, StatusBadge } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";

export const metadata = { title: "Reservations · Admin" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const PAGE = 30;
const STATUSES = ["ALL", "CONFIRMED", "CHECKED_IN", "SEATED", "COMPLETED", "CANCELLED", "NO_SHOW"] as const;
const WHEN = { upcoming: "Upcoming", today: "Today", past7: "Last 7 days", all: "All time" } as const;

export default async function AdminReservationsPage({ searchParams }: Props) {
  const params = await searchParams;
  await requireUser(["ADMIN"]);
  const status = (STATUSES as readonly string[]).includes(sp(params, "status") ?? "") ? sp(params, "status")! : "ALL";
  const when = (Object.keys(WHEN).includes(sp(params, "when") ?? "") ? sp(params, "when") : "upcoming") as keyof typeof WHEN;
  const restaurantId = sp(params, "restaurant") ?? "";
  const q = (sp(params, "q") ?? "").trim().slice(0, 60);
  const page = Math.max(1, Number(sp(params, "page") ?? "1") || 1);
  const now = new Date();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const whenWhere: Record<keyof typeof WHEN, Prisma.ReservationWhereInput> = {
    upcoming: { startAt: { gte: now } },
    today: { startAt: { gte: dayStart, lt: new Date(dayStart.getTime() + 86_400_000) } },
    past7: { startAt: { gte: new Date(now.getTime() - 7 * 86_400_000), lt: now } },
    all: {},
  };
  const refQ = q.toLowerCase().replace(/^sd-/, "");
  const where: Prisma.ReservationWhereInput = {
    ...whenWhere[when],
    ...(status !== "ALL" ? { status } : {}),
    ...(restaurantId ? { restaurantId } : {}),
    ...(q ? { OR: [{ customer: { name: { contains: q, mode: "insensitive" } } }, { customer: { email: { contains: q, mode: "insensitive" } } }, { id: { endsWith: refQ } }] } : {}),
  };
  const [rows, total, restaurants, statusCounts, recoveries] = await Promise.all([
    prisma.reservation.findMany({
      where,
      include: { restaurant: { select: { name: true } }, customer: { select: { name: true, email: true } }, table: { select: { label: true } } },
      orderBy: { startAt: when === "upcoming" || when === "today" ? "asc" : "desc" },
      skip: (page - 1) * PAGE,
      take: PAGE,
    }),
    prisma.reservation.count({ where }),
    prisma.restaurant.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.reservation.groupBy({ by: ["status"], where: { ...whenWhere[when], ...(restaurantId ? { restaurantId } : {}) }, _count: { _all: true } }),
    prisma.cancellationOffer.groupBy({ by: ["status"], where: { createdAt: { gte: new Date(now.getTime() - 30 * 86_400_000) } }, _count: { _all: true } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const sc = (s: string) => statusCounts.find((x) => x.status === s)?._count._all ?? 0;
  const allCount = statusCounts.reduce((s, x) => s + x._count._all, 0);
  const offers = recoveries.reduce((s, x) => s + x._count._all, 0);
  const accepted = recoveries.find((x) => x.status === "ACCEPTED")?._count._all ?? 0;
  const link = (o: Record<string, string>) => {
    const p = new URLSearchParams({ when, ...(status !== "ALL" ? { status } : {}), ...(restaurantId ? { restaurant: restaurantId } : {}), ...(q ? { q } : {}), ...o });
    for (const [k, v] of [...p.entries()]) if (!v || v === "ALL" || (k === "when" && v === "upcoming")) p.delete(k);
    return `/admin/reservations${p.size ? `?${p}` : ""}`;
  };

  return (
    <>
      <PageHeader title="Reservation monitoring" subtitle="All bookings across the platform. Read-only. Partners manage their own reservations." />
      <div className="grid-4">
        <Stat icon="calendar" label={WHEN[when]} value={allCount} sub="reservations in view" />
        <Stat icon="xCircle" label="Cancelled" value={sc("CANCELLED")} sub={allCount ? `${Math.round((sc("CANCELLED") / allCount) * 100)}% of bookings` : "-"} />
        <Stat icon="alert" label="No-shows" value={sc("NO_SHOW")} />
        <Stat icon="refresh" label="Recovery offers (30 d)" value={offers} sub={`${accepted} accepted by waitlisted diners`} />
      </div>

      <form method="get" className="card row" style={{ alignItems: "flex-end" }}>
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="when">When</label>
          <select id="when" name="when" defaultValue={when}>
            {Object.entries(WHEN).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="restaurant">Restaurant</label>
          <select id="restaurant" name="restaurant" defaultValue={restaurantId}>
            <option value="">All restaurants</option>
            {restaurants.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="status">Status</label>
          <select id="status" name="status" defaultValue={status}>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s === "ALL" ? "Any status" : s.replace("_", " ").toLowerCase()}
              </option>
            ))}
          </select>
        </div>
        <div className="field grow" style={{ margin: 0, minWidth: 200 }}>
          <label htmlFor="q">Search</label>
          <input id="q" type="search" name="q" defaultValue={q} placeholder="Guest name, email or SD- reference" />
        </div>
        <SubmitButton className="btn">
          <Icon name="filter" /> Apply
        </SubmitButton>
      </form>

      {rows.length === 0 ? (
        <Empty icon="calendar" title="No reservations match" />
      ) : (
        <div className="card table-wrap" style={{ padding: 0 }}>
          <table className="data">
            <thead>
              <tr>
                <th>Reference</th>
                <th>When</th>
                <th>Restaurant</th>
                <th>Guest</th>
                <th className="num">Party</th>
                <th>Table</th>
                <th>Source</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((x) => (
                <tr key={x.id}>
                  <td>
                    <code>{bookingRef(x.id)}</code>
                  </td>
                  <td>
                    <small>{fmtDateTime(x.startAt)}</small>
                  </td>
                  <td>
                    <Link href={link({ restaurant: x.restaurantId, page: "" })}>{x.restaurant.name}</Link>
                  </td>
                  <td>
                    {x.customer.name}
                    <small style={{ display: "block" }}>{x.customer.email}</small>
                  </td>
                  <td className="num">{x.partySize}</td>
                  <td>{x.table.label}</td>
                  <td>
                    <small>{x.source.toLowerCase()}</small>
                  </td>
                  <td>
                    <StatusBadge status={x.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <nav className="row" aria-label="Pagination">
        {page > 1 ? (
          <ButtonLink className="btn btn-ghost btn-sm" href={link({ page: String(page - 1) })}>
            <Icon name="chevronLeft" /> Previous
          </ButtonLink>
        ) : null}
        <small>
          Page {page} of {pages} · {total} reservations
        </small>
        {page < pages ? (
          <ButtonLink className="btn btn-ghost btn-sm" href={link({ page: String(page + 1) })}>
            Next <Icon name="chevronRight" />
          </ButtonLink>
        ) : null}
      </nav>
    </>
  );
}
