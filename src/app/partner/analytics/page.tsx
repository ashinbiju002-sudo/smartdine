import { ACTIVE_STATUSES } from "@/lib/logic/status";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { requirePartner } from "@/lib/auth";
import { inr, sp } from "@/lib/format";
import { peakHours } from "@/lib/logic/analytics";
import { parseRange, restaurantAnalytics } from "@/lib/services/analytics";
import { BarChart, HeatMap, LineChart, RankBars } from "@/components/charts";
import { Icon } from "@/components/Icon";
import { KpiTile } from "@/components/KpiTile";
import { Alert, Empty, Estimate } from "@/components/ui";
import { PtHead } from "@/components/partner/ui";

export const metadata = { title: "Analytics · Partner" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;

export default async function PartnerAnalyticsPage({ searchParams }: Props) {
  const params = await searchParams;
  const { restaurant: r } = await requirePartner();
  const range = parseRange(sp(params, "range"));
  const now = new Date();
  const a = await restaurantAnalytics(r.id, range, now);
  const period = `vs previous ${a.windowDays} days`;

  // Next-7-days outlook: covers already booked + the 8-week average for that weekday (a baseline, not a guess).
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const upcoming = await prisma.reservation.findMany({
    where: { restaurantId: r.id, status: { in: ACTIVE_STATUSES }, startAt: { gte: start, lt: new Date(start.getTime() + 7 * 86_400_000) } },
    select: { startAt: true, partySize: true },
  });
  const seats = await prisma.restaurantTable.aggregate({ where: { restaurantId: r.id, active: true }, _sum: { capacity: true } });
  const outlook = Array.from({ length: 7 }, (_, i) => {
    const day = new Date(start.getTime() + i * 86_400_000);
    const wd = (day.getDay() + 6) % 7;
    const row = a.heat[wd];
    const typical = Math.round(row.reduce((s, v) => s + v, 0) / 8);
    const peak = row.indexOf(Math.max(...row));
    const booked = upcoming.filter((u) => u.startAt.toDateString() === day.toDateString()).reduce((s, u) => s + u.partySize, 0);
    return { day, typical, peak: row[peak] > 0 ? peak : null, booked };
  });
  const maxTypical = Math.max(1, ...outlook.map((o) => Math.max(o.typical, o.booked)));
  const hoursWithData = a.byHour.map((v, h) => (v > 0 ? h : -1)).filter((h) => h >= 0);
  const hours = hoursWithData.length ? Array.from({ length: hoursWithData[hoursWithData.length - 1] - hoursWithData[0] + 1 }, (_, i) => hoursWithData[0] + i) : [];
  const peaks = peakHours(a.byHour, 3);
  const hasData = a.covers.some((b) => b.value > 0) || a.revenue.some((b) => b.value > 0);
  const busiestDay = a.heat.map((row, i) => ({ i, total: row.reduce((s, v) => s + v, 0) })).sort((x, y) => y.total - x.total)[0];

  return (
    <>
      <PtHead
        title="Analytics"
        description="Computed from your SmartDine reservations and pre-orders. Comparisons use the previous period of the same length."
        actions={
          <div className="row">
            <nav className="seg" aria-label="Time range">
              {(["daily", "weekly", "monthly"] as const).map((x) => (
                <Link key={x} href={`/partner/analytics${x === "daily" ? "" : `?range=${x}`}`} aria-current={range === x ? "true" : undefined}>
                  {x[0].toUpperCase() + x.slice(1)}
                </Link>
              ))}
            </nav>
            <a className="btn btn-ghost btn-sm" href={`/partner/analytics/export?range=${range}`} download>
              <Icon name="download" /> CSV
            </a>
          </div>
        }
      />
      <Alert tone="info">
        Revenue counts pre-orders placed through SmartDine only; walk-in and at-table spending in your own POS is not visible to the platform.
      </Alert>

      {!hasData ? (
        <Empty icon="chart" title="No bookings in this period yet">
          Charts fill in as reservations and pre-orders come in.
        </Empty>
      ) : (
        <>
          <div className="pt-kpis">
            <KpiTile label="Pre-order revenue" format="inr" {...a.kpis.revenue} periodLabel={period} />
            <KpiTile label="Bookings" {...a.kpis.bookings} periodLabel={period} />
            <KpiTile label="Covers" {...a.kpis.covers} periodLabel={period} />
            <KpiTile label="Pre-order spend / cover" format="inr" {...a.kpis.avgSpendPerCover} periodLabel={period} />
          </div>
          <div className="pt-kpis">
            <KpiTile label="Cancellation rate" format="pct" lowerIsBetter {...a.kpis.cancellationRate} periodLabel={period} />
            <KpiTile label="No-show rate" format="pct" lowerIsBetter {...a.kpis.noShowRate} periodLabel={period} />
            <KpiTile label="Repeat guests" format="pct" value={a.kpis.repeatGuestRate} sub="of guests in the last 8+ weeks visited more than once" />
          </div>

          <div className="pt-grid-2">
            <section className="card">
              <div className="section-title">
                <h2>Pre-order revenue</h2>
                <small>{range === "daily" ? "Last 14 days" : range === "weekly" ? "Last 12 weeks" : "Last 6 months"}</small>
              </div>
              <BarChart highlightLast ariaLabel="Pre-order revenue by period" valueLabel="Revenue" fmt="inr" data={a.revenue.map((b) => ({ label: b.label, value: b.value }))} />
            </section>
            <section className="card">
              <div className="section-title">
                <h2>Covers</h2>
                <small>Guests from non-cancelled bookings</small>
              </div>
              <LineChart ariaLabel="Covers by period" valueLabel="Covers" data={a.covers.map((b) => ({ label: b.label, value: b.value }))} />
            </section>
          </div>

          <section className="card">
            <div className="section-title">
              <h2>Peak hours</h2>
              <small>Covers by weekday and hour, last 8 weeks</small>
            </div>
            {hours.length ? (
              <>
                <HeatMap matrix={a.heat} rows={WEEKDAYS} hours={hours} valueLabel="Covers" />
                <p style={{ marginBottom: 0 }}>
                  Busiest hours: <strong>{peaks.map((p) => hourLabel(p.hour)).join(", ")}</strong>
                  {busiestDay?.total ? (
                    <>
                      {" "}
                      · busiest day: <strong>{WEEKDAYS[busiestDay.i]}</strong>
                    </>
                  ) : null}
                  . Consider extra staff and fewer walk-ins at these times.
                </p>
              </>
            ) : (
              <p className="muted">Not enough history yet.</p>
            )}
          </section>

          <div className="pt-split">
            <section className="card">
              <div className="section-title">
                <h2>Next 7 days</h2>
                <Estimate basis="booked so far + 8-week average for the same weekday">outlook</Estimate>
              </div>
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Day</th>
                      <th>Booked</th>
                      <th>Typical</th>
                      <th style={{ width: "34%" }}>
                        <span className="sr-only">Comparison</span>
                      </th>
                      <th>Usual peak</th>
                    </tr>
                  </thead>
                  <tbody>
                    {outlook.map((o) => (
                      <tr key={o.day.toISOString()}>
                        <td>
                          <strong>{o.day.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}</strong>
                        </td>
                        <td className="num">{o.booked}</td>
                        <td className="num">{o.typical}</td>
                        <td>
                          <div className="bar-track" style={{ position: "relative" }} aria-hidden>
                            <div className="bar-fill" style={{ width: `${(o.typical / maxTypical) * 100}%`, background: "var(--line-strong)" }} />
                            <div className="bar-fill" style={{ position: "absolute", inset: 0, width: `${(o.booked / maxTypical) * 100}%`, background: "var(--pt-accent)" }} />
                          </div>
                        </td>
                        <td>{o.peak != null ? hourLabel(o.peak) : "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="legend" style={{ marginTop: 10 }}>
                <span>
                  <i style={{ background: "var(--pt-accent)" }} /> Booked covers
                </span>
                <span>
                  <i style={{ background: "var(--line-strong)" }} /> Typical covers
                </span>
                {seats._sum.capacity ? <span>{seats._sum.capacity} seats in service</span> : null}
              </div>
            </section>

            <aside className="pt-stack">
              <section className="card">
                <div className="section-title">
                  <h2>Top dishes</h2>
                  <small>Pre-orders, last 30 days</small>
                </div>
                {a.topDishes.length ? (
                  <RankBars valueLabel="Portions" items={a.topDishes.map((d) => ({ label: d.name, value: d.quantity, sub: inr(d.revenue) }))} />
                ) : (
                  <p className="muted">No pre-orders yet.</p>
                )}
              </section>
              <section className="card">
                <h2>Booking sources</h2>
                {a.sources.length ? (
                  <RankBars valueLabel="Bookings" items={a.sources.map((s) => ({ label: s.source === "DIRECT" ? "Direct booking" : s.source === "AUTOPILOT" ? "Autopilot" : "Cancellation recovery", value: s.count }))} />
                ) : (
                  <p className="muted">No bookings in this window.</p>
                )}
              </section>
            </aside>
          </div>
        </>
      )}
    </>
  );
}
