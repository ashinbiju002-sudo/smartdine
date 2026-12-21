import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { inr, sp, timeAgo } from "@/lib/format";
import { parseRange, platformAnalytics } from "@/lib/services/analytics";
import { setRestaurantStatusAction } from "@/app/actions/admin";
import { BarChart, LineChart, RankBars } from "@/components/charts";
import { ConfirmButton } from "@/components/ConfirmButton";
import { Icon } from "@/components/Icon";
import { KpiTile } from "@/components/KpiTile";
import { Alert, Flash, PageHeader, Stat } from "@/components/ui";

export const metadata = { title: "Admin" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function AdminPage({ searchParams }: Props) {
  const params = await searchParams;
  await requireUser(["ADMIN"]);
  const range = parseRange(sp(params, "range"));
  const [a, users, pending, openReports, restaurants, recent, upcomingCount] = await Promise.all([
    platformAnalytics(range),
    prisma.user.groupBy({ by: ["role", "status"], _count: { _all: true } }),
    prisma.restaurant.findMany({ where: { status: "PENDING" }, include: { owner: { select: { name: true } }, _count: { select: { tables: true, menuItems: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.report.count({ where: { status: "OPEN" } }),
    prisma.restaurant.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.activityLog.findMany({ include: { actor: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 8 }),
    prisma.reservation.count({ where: { status: "CONFIRMED", startAt: { gt: new Date() } } }),
  ]);
  const count = (role: string) => users.filter((u) => u.role === role).reduce((s, u) => s + u._count._all, 0);
  const suspended = users.filter((u) => u.status === "SUSPENDED").reduce((s, u) => s + u._count._all, 0);
  const rCount = (s: string) => restaurants.find((x) => x.status === s)?._count._all ?? 0;
  const period = `vs previous ${a.windowDays} days`;

  return (
    <>
      <PageHeader
        eyebrow="Admin console"
        title="Platform overview"
        subtitle="Bookings, users, partner listings and platform health"
        action={
          <div className="row">
            <nav className="seg" aria-label="Time range">
              {(["daily", "weekly", "monthly"] as const).map((x) => (
                <Link key={x} href={`/admin${x === "daily" ? "" : `?range=${x}`}`} aria-current={range === x ? "true" : undefined}>
                  {x[0].toUpperCase() + x.slice(1)}
                </Link>
              ))}
            </nav>
            <a className="btn btn-ghost btn-sm" href={`/admin/export?range=${range}`} download>
              <Icon name="download" /> Report CSV
            </a>
          </div>
        }
      />
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />

      {pending.length || openReports ? (
        <Alert tone="warn" icon="flag">
          <div className="row-between">
            <span>
              {pending.length ? `${pending.length} partner application${pending.length > 1 ? "s" : ""} awaiting review. ` : ""}
              {openReports ? `${openReports} open report${openReports > 1 ? "s" : ""}.` : ""}
            </span>
            <span className="row-tight">
              {pending.length ? (
                <Link href="/admin/restaurants?status=PENDING" className="btn btn-sm">
                  Review applications
                </Link>
              ) : null}
              {openReports ? (
                <Link href="/admin/reports" className="btn btn-ghost btn-sm">
                  Open reports
                </Link>
              ) : null}
            </span>
          </div>
        </Alert>
      ) : null}

      <div className="grid-4">
        <KpiTile label="Bookings made" icon="calendar" {...a.kpis.bookings} periodLabel={period} />
        <KpiTile label="Pre-order value (GMV)" icon="wallet" format="inr" {...a.kpis.gmv} periodLabel={period} />
        <KpiTile label="New users" icon="users" {...a.kpis.newUsers} periodLabel={period} />
        <KpiTile label="Cancellation rate" icon="xCircle" format="pct" lowerIsBetter {...a.kpis.cancellationRate} periodLabel={period} />
      </div>
      <div className="grid-4">
        <Stat icon="user" label="Diners" value={count("CUSTOMER")} sub={`${suspended} suspended accounts (all roles)`} />
        <Stat icon="store" label="Live restaurants" value={rCount("APPROVED")} sub={`${rCount("PENDING")} pending · ${rCount("SUSPENDED")} suspended`} />
        <Stat icon="clock" label="Upcoming bookings" value={upcomingCount} sub="confirmed, not yet seated" />
        <Stat icon="chat" label="Assistant calls" value={a.aiCalls.ai + a.aiCalls.fallback} sub={`${a.aiCalls.ai} AI model · ${a.aiCalls.fallback} rule-based fallback`} />
      </div>

      <div className="pt-feature">
        <section className="card">
          <div className="section-title">
            <h2>Bookings made</h2>
            <small>By booking date · excludes cancelled</small>
          </div>
          <LineChart ariaLabel="Bookings made per period" valueLabel="Bookings" height={280} data={a.bookings.map((b) => ({ label: b.label, value: b.value }))} />
        </section>
        <section className="card">
          <div className="section-title">
            <h2>Pre-order value</h2>
            <small>Non-cancelled SmartDine pre-orders</small>
          </div>
          <BarChart highlightLast ariaLabel="Pre-order value per period" valueLabel="GMV" fmt="inr" height={244} data={a.gmv.map((b) => ({ label: b.label, value: b.value }))} />
        </section>
      </div>

      <div className="split">
        <section className="card">
          <div className="section-title">
            <h2>Restaurants this period</h2>
            <Link href="/admin/restaurants">Manage</Link>
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Restaurant</th>
                  <th className="num">Bookings</th>
                  <th className="num">Covers</th>
                  <th className="num">Cancelled</th>
                  <th className="num">Pre-order value</th>
                </tr>
              </thead>
              <tbody>
                {a.byRestaurant.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Link href={`/restaurants/${r.id}`}>{r.name}</Link>
                    </td>
                    <td className="num">{r.bookings}</td>
                    <td className="num">{r.covers}</td>
                    <td className="num">{r.cancelled}</td>
                    <td className="num">{inr(r.gmv)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <aside className="stack">
          <section className="card">
            <div className="section-title">
              <h2>New sign-ups</h2>
            </div>
            <BarChart highlightLast ariaLabel="New user sign-ups per period" valueLabel="Sign-ups" height={152} data={a.signups.map((b) => ({ label: b.label, value: b.value }))} />
          </section>
          <section className="card">
            <h2>Share of bookings</h2>
            <RankBars valueLabel="Bookings" items={a.byRestaurant.slice(0, 6).map((r) => ({ label: r.name, value: r.bookings }))} />
          </section>
        </aside>
      </div>

      <div className="grid-2">
        <section className="card">
          <div className="section-title">
            <h2>Pending applications</h2>
            <Link href="/admin/restaurants?status=PENDING">All</Link>
          </div>
          {pending.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              No applications waiting.
            </p>
          ) : (
            <ul className="list">
              {pending.slice(0, 4).map((r) => (
                <li key={r.id} className="row-between">
                  <div>
                    <Link href={`/restaurants/${r.id}`}>
                      <strong>{r.name}</strong>
                    </Link>
                    <small style={{ display: "block" }}>
                      {r.owner.name} · {r.area} · {r._count.tables} tables · {r._count.menuItems} dishes · {timeAgo(r.createdAt)}
                    </small>
                  </div>
                  <form action={setRestaurantStatusAction}>
                    <input type="hidden" name="restaurantId" value={r.id} />
                    <input type="hidden" name="status" value="APPROVED" />
                    <input type="hidden" name="back" value="/admin" />
                    <ConfirmButton className="btn btn-gold btn-sm" message={`Approve ${r.name} and list it for bookings?`}>
                      Approve
                    </ConfirmButton>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card">
          <div className="section-title">
            <h2>Recent activity</h2>
            <Link href="/admin/activity">Full log</Link>
          </div>
          <ul className="list">
            {recent.map((x) => (
              <li key={x.id} className="row-between">
                <span style={{ fontSize: "0.9rem" }}>
                  <strong>{x.actor?.name ?? "System"}</strong> · {x.detail || x.action.toLowerCase().replaceAll("_", " ")}
                </span>
                <small style={{ whiteSpace: "nowrap" }}>{timeAgo(x.createdAt)}</small>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
