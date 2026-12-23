import Link from "next/link";
import { ButtonLink } from "@/components/ButtonLink";
import { prisma } from "@/lib/db";
import { requirePartner } from "@/lib/auth";
import { fmtHM, fmtTime, inr, sp, timeAgo } from "@/lib/format";
import { forecastDay } from "@/lib/logic/crowd";
import { expectedArrival } from "@/lib/logic/lateness";
import { kitchenOrderWindow, parseHM, startOfDay, toDateInput } from "@/lib/logic/time";
import { peakHours } from "@/lib/logic/analytics";
import { processExpiredOffers } from "@/lib/services/recovery";
import { restaurantAnalytics } from "@/lib/services/analytics";
import { STAFF_ESTIMATE_FRESH_MIN } from "@/lib/services/queue";
import { updateWaitEstimateAction } from "@/app/actions/partner";
import { isLateArrival } from "@/lib/logic/checkin";
import { ON_SITE_STATUSES } from "@/lib/logic/status";
import { countStates, tableStates } from "@/lib/partner/floor";
import { deltaPct, operatingStatus } from "@/lib/partner/status";
import { BarChart } from "@/components/charts";
import { Icon } from "@/components/Icon";
import { Flash } from "@/components/ui";
import { ConfirmSubmit } from "@/components/partner/ConfirmSubmit";
import { ReservationTable } from "@/components/partner/ReservationTable";
import { toResRow } from "@/components/partner/resRow";
import { Card, Delta, EmptyInline, Kpi, MoreLink, SourceTag } from "@/components/partner/ui";
import { openQueueWhere } from "@/lib/services/queue";

export const metadata = { title: "Overview · Partner" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const DAY = 86_400_000;
const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;
const STATUS_META: { key: string; label: string; sw: string }[] = [
  { key: "CONFIRMED", label: "Upcoming", sw: "sw-reserved" },
  { key: "CHECKED_IN", label: "Checked in", sw: "sw-arrived" },
  { key: "SEATED", label: "Seated", sw: "sw-occupied" },
  { key: "COMPLETED", label: "Completed", sw: "sw-available" },
  { key: "NO_SHOW", label: "No-show", sw: "sw-unavailable" },
  { key: "CANCELLED", label: "Cancelled", sw: "sw-inactive" },
];

export default async function PartnerOverview({ searchParams }: Props) {
  const params = await searchParams;
  const { restaurant: r } = await requirePartner();
  await processExpiredOffers(r.id);
  const now = new Date();
  const dayStart = startOfDay(now);
  const dayEnd = new Date(dayStart.getTime() + DAY);
  const lwStart = new Date(dayStart.getTime() - 7 * DAY);
  const lwEnd = new Date(dayEnd.getTime() - 7 * DAY);
  const trendStart = new Date(dayStart.getTime() - 13 * DAY);

  const [today, lastWeek, trendRows, queue, activeOrders, tables, floorBookings, observations, revenueToday, revenueLastWeek, visits, todayItems, liveDeals, a, checkIns] =
    await Promise.all([
      prisma.reservation.findMany({
        where: { restaurantId: r.id, startAt: { gte: dayStart, lt: dayEnd } },
        include: {
          customer: { select: { name: true, phone: true, allergies: true } },
          table: { select: { label: true, capacity: true, zone: true } },
          orders: { where: { status: { not: "CANCELLED" } }, select: { total: true } }, payments: { where: { status: "PAID" }, select: { id: true, amount: true, refundedAmount: true, paidAt: true } },
        },
        orderBy: { startAt: "asc" },
      }),
      prisma.reservation.findMany({
        where: { restaurantId: r.id, startAt: { gte: lwStart, lt: lwEnd }, status: { notIn: ["CANCELLED"] } },
        select: { partySize: true },
      }),
      prisma.reservation.findMany({
        where: { restaurantId: r.id, startAt: { gte: trendStart, lt: dayEnd }, status: { notIn: ["CANCELLED"] } },
        select: { startAt: true, partySize: true },
      }),
      prisma.waitlistEntry.findMany({
        where: { restaurantId: r.id, ...openQueueWhere(now) },
        include: { customer: { select: { name: true } } },
        orderBy: { createdAt: "asc" },
      }),
      prisma.order.aggregate({ where: { restaurantId: r.id, status: { in: ["CONFIRMED", "PREPARING"] }, ...kitchenOrderWindow(now) }, _count: { _all: true }, _sum: { total: true } }),
      prisma.restaurantTable.findMany({ where: { restaurantId: r.id }, select: { id: true, active: true, capacity: true } }),
      prisma.reservation.findMany({
        where: {
          restaurantId: r.id,
          OR: [
            { status: { in: ON_SITE_STATUSES }, startAt: { gte: new Date(now.getTime() - 12 * 3_600_000) } },
            { status: "CONFIRMED", endAt: { gt: now }, startAt: { lt: new Date(now.getTime() + 2 * 3_600_000) } },
          ],
        },
        select: { tableId: true, status: true, startAt: true, endAt: true },
      }),
      prisma.crowdObservation.findMany({ where: { restaurantId: r.id, weekday: now.getDay() } }),
      prisma.order.aggregate({
        where: { restaurantId: r.id, status: { not: "CANCELLED" }, OR: [{ targetServeAt: { gte: dayStart, lt: dayEnd } }, { targetServeAt: null, createdAt: { gte: dayStart, lt: dayEnd } }] },
        _sum: { total: true },
      }),
      prisma.order.aggregate({
        where: { restaurantId: r.id, status: { not: "CANCELLED" }, OR: [{ targetServeAt: { gte: lwStart, lt: lwEnd } }, { targetServeAt: null, createdAt: { gte: lwStart, lt: lwEnd } }] },
        _sum: { total: true },
      }),
      prisma.reservation.groupBy({ by: ["customerId"], where: { restaurantId: r.id, status: "COMPLETED" }, _count: { _all: true } }),
      prisma.orderItem.groupBy({
        by: ["menuItemId"],
        where: { order: { restaurantId: r.id, status: { in: ["CONFIRMED", "PREPARING"] }, OR: [{ targetServeAt: { gte: dayStart, lt: dayEnd } }, { targetServeAt: null }] } },
        _sum: { quantity: true },
        orderBy: { _sum: { quantity: "desc" } },
        take: 3,
      }),
      prisma.surplusDeal.count({ where: { restaurantId: r.id, active: true, expiresAt: { gt: now } } }),
      restaurantAnalytics(r.id, "daily", now),
      prisma.checkInEvent.findMany({
        // Undone check-ins drop out: the booking no longer has an arrival time.
        where: { restaurantId: r.id, result: "CHECKED_IN", createdAt: { gte: dayStart }, reservation: { checkedInAt: { not: null } } },
        include: { reservation: { select: { id: true, partySize: true, checkedInAt: true, customer: { select: { name: true } }, table: { select: { label: true } } } } },
        orderBy: { createdAt: "desc" },
        distinct: ["reservationId"],
        take: 4,
      }),
    ]);

  const prepNames = todayItems.length
    ? await prisma.menuItem.findMany({ where: { id: { in: todayItems.map((i) => i.menuItemId) } }, select: { id: true, name: true } })
    : [];

  // ---- figures ----
  const op = operatingStatus(r, now);
  const live = today.filter((x) => x.status !== "CANCELLED" && x.status !== "NO_SHOW");
  const covers = live.reduce((s, x) => s + x.partySize, 0);
  const toArrive = today.filter((x) => x.status === "CONFIRMED" && x.endAt > now);
  const lateArrivals = today.filter((x) => isLateArrival(x, now));
  const checkedIn = today.filter((x) => x.checkedInAt && x.status !== "CONFIRMED").length;
  const nextArrival = toArrive.find((x) => x.startAt >= new Date(now.getTime() - 15 * 60_000));
  const lwCovers = lastWeek.reduce((s, x) => s + x.partySize, 0);
  const activeTables = tables.filter((t) => t.active);
  const seats = activeTables.reduce((s, t) => s + t.capacity, 0);
  const states = tableStates(tables, floorBookings, now);
  const sc = countStates(states);
  const occupancy = activeTables.length ? sc.occupied / activeTables.length : 0;
  const waitFresh = r.walkInWaitMin != null && r.walkInWaitAt && now.getTime() - r.walkInWaitAt.getTime() < STAFF_ESTIMATE_FRESH_MIN * 60_000;
  const revenue = revenueToday._sum.total ?? 0;
  const revenueLw = revenueLastWeek._sum.total ?? 0;
  const visitsBy = new Map(visits.map((v) => [v.customerId, v._count._all]));
  const statusCounts = STATUS_META.map((m) => ({ ...m, count: today.filter((x) => x.status === m.key).length }));

  // Trend: covers per day, last 14 days
  const trend = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(trendStart.getTime() + i * DAY);
    const value = trendRows.filter((x) => x.startAt >= d && x.startAt < new Date(d.getTime() + DAY)).reduce((s, x) => s + x.partySize, 0);
    return { label: d.toLocaleDateString("en-IN", { day: "numeric" }), detail: d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }), value };
  });
  const trendTotal = trend.reduce((s, t) => s + t.value, 0);
  const last7 = trend.slice(7).reduce((s, t) => s + t.value, 0);
  const prev7 = trend.slice(0, 7).reduce((s, t) => s + t.value, 0);

  // Hourly forecast for the rest of today: historical average vs covers already booked
  const openH = Math.floor(parseHM(r.openTime) / 60);
  let closeH = Math.floor(parseHM(r.closeTime) / 60);
  if (closeH <= openH) closeH += 24;
  const serviceHours = Array.from({ length: closeH - openH }, (_, i) => (openH + i) % 24);
  // Hours are compared on the service clock, so a 22:00-02:00 night still counts 00:00 and 01:00 as later.
  const nowAbs = now.getHours() < openH && now.getHours() < closeH - 24 ? now.getHours() + 24 : now.getHours();
  const remaining = Array.from({ length: closeH - openH }, (_, i) => openH + i)
    .filter((h) => h >= nowAbs)
    .map((h) => h % 24);
  const forecast = forecastDay(observations, now.getDay(), remaining, seats);
  const bookedBy = new Map<number, number>();
  for (const x of live) bookedBy.set(x.startAt.getHours(), (bookedBy.get(x.startAt.getHours()) ?? 0) + x.partySize);
  const fMax = Math.max(1, ...forecast.map((f) => Math.max(f.expectedGuests ?? 0, bookedBy.get(f.hour) ?? 0)));
  const hasForecast = forecast.some((f) => f.expectedGuests != null);
  const synthetic = observations.some((o) => o.synthetic);
  const busiest = [...forecast].filter((f) => f.expectedGuests != null).sort((x, y) => (y.expectedGuests ?? 0) - (x.expectedGuests ?? 0))[0];

  // Peak hours (8 weeks of covers)
  const peaks = peakHours(a.byHour, 3).filter((p) => p.value > 0);
  const peakMax = Math.max(1, ...a.byHour);
  const peakSpan = serviceHours.filter((h) => h < 24);

  // ---- smart insights (rule-based and historical; no AI model is involved) ----
  type Insight = { title: string; text: string; tag: "hist" | "rule" | "live"; href?: string; cta?: string };
  const insights: Insight[] = [];
  if (busiest && (busiest.expectedGuests ?? 0) > 0) {
    insights.push({
      title: `Busiest hour ahead: ${hourLabel(busiest.hour)}`,
      text: `About ${busiest.expectedGuests} guests on a typical ${now.toLocaleDateString("en-IN", { weekday: "long" })} at this hour (${busiest.level.toLowerCase()}, ${busiest.confidence.toLowerCase()} confidence). ${bookedBy.get(busiest.hour) ?? 0} already booked.`,
      tag: "hist",
    });
  }
  if (activeTables.length) {
    const free = sc.available;
    insights.push({
      title: free ? `${free} of ${activeTables.length} tables free for the next 2 hours` : "Every table is seated or reserved for the next 2 hours",
      text: free
        ? queue.length
          ? `${queue.length} ${queue.length === 1 ? "party is" : "parties are"} waiting. Seat compatible walk-ins on the free tables.`
          : "Good window to accept walk-ins."
        : queue.length
          ? "Keep the walk-in wait estimate current so waiting guests are not surprised."
          : "Consider pausing walk-ins or quoting a longer wait.",
      tag: "rule",
      href: free ? "/partner/tables" : "/partner/queue",
      cta: free ? "Open floor" : "Open queue",
    });
  }
  if (todayItems.length) {
    const names = new Map(prepNames.map((m) => [m.id, m.name]));
    insights.push({
      title: "Prep ahead for today's pre-orders",
      text: todayItems.map((i) => `${i._sum.quantity ?? 0}× ${names.get(i.menuItemId) ?? "dish"}`).join(", "),
      tag: "live",
      href: "/partner/kitchen",
      cta: "Kitchen",
    });
  }
  const closing = forecast.slice(-2);
  if (!liveDeals && closing.length && closing.every((f) => f.level === "QUIET")) {
    insights.push({
      title: "Quiet close expected",
      text: `The last hours before ${fmtHM(r.closeTime)} are usually quiet. If food will be left over, list it as a surplus deal before closing.`,
      tag: "hist",
      href: "/partner/deals",
      cta: "Create deal",
    });
  }
  const cr = a.kpis.cancellationRate;
  if (a.kpis.bookings.value > 0) {
    const diff = cr.value - cr.previous;
    insights.push({
      title: `Cancellations: ${cr.value.toFixed(1).replace(/\.0$/, "")}% over the last 7 days`,
      text:
        a.kpis.bookings.previous > 0
          ? `${diff > 0 ? "Up" : diff < 0 ? "Down" : "No change"}${diff ? ` ${Math.abs(diff).toFixed(1).replace(/\.0$/, "")} points` : ""} on the previous 7 days. No-shows: ${a.kpis.noShowRate.value.toFixed(1).replace(/\.0$/, "")}%.`
          : `No-shows: ${a.kpis.noShowRate.value.toFixed(1).replace(/\.0$/, "")}%. Not enough history for a comparison yet.`,
      tag: "hist",
      href: "/partner/analytics",
      cta: "Analytics",
    });
  }

  const rows = today.map((x) => toResRow(x, { back: "/partner", visits: visitsBy.get(x.customerId), now }));
  const summary = [
    live.length ? `${live.length} reservation${live.length === 1 ? "" : "s"} today` : "No reservations yet today",
    covers ? `${covers} guests expected` : null,
    nextArrival ? `next arrival ${nextArrival.startAt.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })} (${nextArrival.customer.name}, ${nextArrival.partySize})` : null,
    queue.length ? `${queue.length} in the walk-in queue` : null,
  ].filter(Boolean);

  return (
    <>
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />
      <div className="pt-welcome">
        <div>
          <h1>Today, {now.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}</h1>
          <p>{summary.join(" · ")}</p>
          <div className="pt-meta">
            <Link href="/partner/settings#availability" className={`pt-open is-${op.state === "unlisted" ? "closed" : op.state}`}>
              {op.label} · {op.detail}
            </Link>
          </div>
        </div>
        <div className="pt-head-actions">
          <a href="/partner/scan" className="btn">
            <Icon name="scan" /> Scan customer QR
          </a>
          <ButtonLink href="/partner/reservations" className="btn btn-ghost">
            <Icon name="calendar" /> Reservations
          </ButtonLink>
          <ButtonLink href="/partner/kitchen" className="btn btn-ghost">
            <Icon name="chef" /> Kitchen
          </ButtonLink>
        </div>
      </div>

      {r.status !== "APPROVED" ? (
        <div className={`alert ${r.status === "PENDING" || r.status === "DRAFT" ? "alert-warn" : "alert-error"}`}>
          <Icon name={r.status === "PENDING" ? "clock" : r.status === "DRAFT" ? "edit" : "xCircle"} />
          <div>
            {r.status === "DRAFT"
              ? "Your restaurant is a draft. Finish your application to get it listed. "
              : r.status === "PENDING"
                ? "Your restaurant is waiting for verification. Diners can book once it is approved. "
                : `Your listing is ${r.status.toLowerCase()} and hidden from diners. ${r.statusNote ? `Reason: ${r.statusNote} ` : ""}`}
            <Link href="/partner/verification">See status and next steps</Link>. You can prepare <Link href="/partner/tables">tables</Link> and the <Link href="/partner/menu">menu</Link> now.
          </div>
        </div>
      ) : !r.verifiedAt ? (
        <div className="alert alert-info">
          <Icon name="shield" />
          <div>
            Get the SmartDine Verified badge by adding your business documents. Your listing stays live meanwhile. <Link href="/partner/verification">Start verification</Link>
          </div>
        </div>
      ) : null}
      {activeTables.length === 0 ? (
        <div className="alert alert-info">
          <Icon name="info" />
          <div>
            Add at least one table in <Link href="/partner/tables">Floor &amp; Tables</Link> before taking bookings.
          </div>
        </div>
      ) : null}

      <div className="pt-kpis">
        <Kpi
          href="/partner/reservations"
          label="Today's reservations"
          value={live.length}
          delta={<Delta change={deltaPct(live.length, lastWeek.length)} title={`Same day last week: ${lastWeek.length}`} />}
          sub={lastWeek.length ? "vs last week" : `${toArrive.length} still to arrive`}
        />
        <Kpi
          label="Expected guests"
          value={covers}
          unit={seats ? ` / ${seats} seats` : undefined}
          delta={<Delta change={deltaPct(covers, lwCovers)} title={`Same day last week: ${lwCovers}`} />}
          sub={lwCovers ? "vs last week" : "booked covers"}
        />
        <Kpi
          href="/partner/tables"
          label="Table occupancy"
          value={`${Math.round(occupancy * 100)}%`}
          sub={`${sc.occupied} occupied · ${sc.reserved} reserved · ${sc.available} free`}
        />
        <Kpi
          href="/partner/queue"
          label="Walk-in queue"
          value={queue.length}
          unit={queue.length === 1 ? " party" : " parties"}
          sub={waitFresh ? `~${r.walkInWaitMin} min wait · ${timeAgo(r.walkInWaitAt!, now)}` : "Wait estimate not set"}
        />
        <Kpi href="/partner/kitchen" label="Active pre-orders" value={activeOrders._count._all} sub={activeOrders._sum.total ? `${inr(activeOrders._sum.total)} in the kitchen queue` : "Nothing in the kitchen"} />
        <Kpi
          href="/partner/analytics"
          label="Pre-order sales today"
          value={inr(revenue)}
          delta={<Delta change={deltaPct(revenue, revenueLw)} title={`Same day last week: ${inr(revenueLw)}`} />}
          sub={revenueLw ? "vs last week" : "SmartDine pre-orders only"}
        />
      </div>

      <div className="pt-split">
        <Card
          title="Today's reservations"
          description={`${live.length} active · ${today.length - live.length} cancelled or no-show`}
          action={<MoreLink href="/partner/reservations">All reservations</MoreLink>}
          flush
        >
          <ReservationTable rows={rows} pageSize={8} emptyTitle="No reservations today" emptyText="New bookings appear here as diners reserve." />
        </Card>

        <div className="pt-stack">
          <Card title="Arrivals today" flush>
            <dl className="pt-arrivals">
              <div>
                <dt>Still expected</dt>
                <dd>{toArrive.length}</dd>
              </div>
              <div className={lateArrivals.length ? "is-late" : ""}>
                <dt>Late</dt>
                <dd>{lateArrivals.length}</dd>
              </div>
              <div>
                <dt>Checked in</dt>
                <dd>{checkedIn}</dd>
              </div>
              <div>
                <dt>Pre-orders pending</dt>
                <dd>{activeOrders._count._all}</dd>
              </div>
            </dl>
            {lateArrivals.length ? (
              <p className="pt-late-names">
                {lateArrivals.slice(0, 3).map((x) => (
                  <Link key={x.id} href={`/partner/reservations?date=${toDateInput(x.startAt)}&open=${x.id}`}>
                    {x.customer.name}, due {fmtTime(expectedArrival(x.startAt, x.lateByMin))}
                  </Link>
                ))}
              </p>
            ) : null}
            {checkIns.length ? (
              <ul className="pt-list">
                {checkIns.map((e) =>
                  e.reservation ? (
                    <li key={e.id}>
                      <div className="grow">
                        <strong>{e.reservation.customer.name}</strong>
                        <small>
                          Party of {e.reservation.partySize}, table {e.reservation.table.label}
                        </small>
                      </div>
                      <small className="pt-num">{fmtTime(e.reservation.checkedInAt!)}</small>
                    </li>
                  ) : null,
                )}
              </ul>
            ) : (
              <EmptyInline title="No check-ins yet today" />
            )}
          </Card>

          <Card title="Quick actions">
            <div className="pt-quick">
              <Link href="/partner/reservations?view=week">
                <Icon name="calendar" /> <span>Week schedule</span>
              </Link>
              <Link href="/partner/tables">
                <Icon name="table" /> <span>Assign tables</span>
              </Link>
              <Link href="/partner/queue">
                <Icon name="hourglass" /> <span>Walk-in queue</span>
              </Link>
              <Link href="/partner/menu">
                <Icon name="book" /> <span>Manage menu</span>
              </Link>
              <Link href="/partner/kitchen">
                <Icon name="chef" /> <span>Kitchen orders</span>
              </Link>
              <Link href="/partner/deals?edit=new">
                <Icon name="leaf" /> <span>Surplus deal</span>
              </Link>
            </div>
          </Card>

          <Card title="Walk-in waiting time" description="Shown to diners with its age, hidden after 2 hours">
            <form action={updateWaitEstimateAction} className="pt-toolbar">
              <input type="hidden" name="back" value="/partner" />
              <label htmlFor="ov-wait" className="sr-only">
                Walk-in wait in minutes
              </label>
              <input id="ov-wait" name="walkInWaitMin" type="number" min={0} max={300} placeholder="Minutes" defaultValue={waitFresh ? (r.walkInWaitMin ?? undefined) : undefined} style={{ width: 110 }} />
              <ConfirmSubmit className="btn btn-ghost" pendingLabel="Saving…">
                Update wait
              </ConfirmSubmit>
            </form>
            <p className="hint" style={{ margin: "8px 0 0" }}>
              {waitFresh ? `Diners currently see ~${r.walkInWaitMin} min (updated ${timeAgo(r.walkInWaitAt!, now)}).` : "Diners see “no recent update”. Leave empty and save to clear."}
            </p>
          </Card>

          <Card
            title="Walk-in queue"
            action={<MoreLink href="/partner/queue">Manage</MoreLink>}
            flush
          >
            {queue.length === 0 ? (
              <EmptyInline title="Nobody is waiting" />
            ) : (
              <ul className="pt-list">
                {queue.slice(0, 4).map((q, i) => (
                  <li key={q.id}>
                    <span className="pt-pos">{i + 1}</span>
                    <div className="grow">
                      <strong>{q.customer.name}</strong>
                      <small>
                        Party of {q.partySize} · joined {timeAgo(q.createdAt, now)}
                      </small>
                    </div>
                    <small className="pt-q-status">{q.status.toLowerCase()}</small>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <div className="pt-feature">
        <Card
          title="Covers by hour, rest of today"
          description="Covers already booked against a typical day at this hour"
          action={<SourceTag kind="hist" />}
          className="pt-main-chart"
        >
          {remaining.length === 0 ? (
            <EmptyInline title="Service has ended for today">The forecast for tomorrow appears after midnight.</EmptyInline>
          ) : !hasForecast && !live.length ? (
            <EmptyInline title="Not enough history yet">Forecasts use the average for this weekday and hour once you have a few weeks of service.</EmptyInline>
          ) : (
            <>
              <div className="pt-cols" role="list" aria-label="Booked covers and typical guests by hour">
                {forecast.map((f) => {
                  const booked = bookedBy.get(f.hour) ?? 0;
                  const typical = f.expectedGuests ?? 0;
                  return (
                    <div
                      key={f.hour}
                      role="listitem"
                      className={`pt-col${f.level === "BUSY" ? " is-busy" : ""}`}
                      aria-label={`${hourLabel(f.hour)}: ${booked} booked, about ${typical} on a typical day`}
                    >
                      <span className="pt-col-val">
                        {booked}
                        <small>{f.expectedGuests != null ? ` / ~${typical}` : ""}</small>
                      </span>
                      <div className="pt-col-track" aria-hidden>
                        <span className="pt-col-typ" style={{ height: `${(typical / fMax) * 100}%` }} />
                        <span className="pt-col-book" style={{ height: `${(booked / fMax) * 100}%` }} />
                      </div>
                      <span className="pt-col-hour">{hourLabel(f.hour)}</span>
                    </div>
                  );
                })}
              </div>
              <div className="legend" style={{ marginTop: 16 }}>
                <span>
                  <i style={{ background: "var(--pt-accent)" }} /> Booked covers
                </span>
                <span>
                  <i style={{ background: "#efe4d9" }} /> Typical guests for this weekday
                </span>
                {synthetic ? <span>History includes labelled demo data</span> : null}
              </div>
            </>
          )}
        </Card>

        <Card title="Reservation trend" description="Booked covers per day, last 14 days" action={<Delta change={deltaPct(last7, prev7)} title={`Last 7 days ${last7} vs previous 7 days ${prev7}`} />}>
          {trendTotal ? (
            <BarChart highlightLast ariaLabel="Booked covers per day for the last 14 days" valueLabel="Covers" height={168} data={trend} />
          ) : (
            <EmptyInline title="No bookings in the last 14 days">The trend fills in as diners book.</EmptyInline>
          )}
        </Card>

      </div>

      <div className="pt-trio">
        <Card title="Table occupancy" description="Right now, active tables" action={<SourceTag kind="live" />}>
          {tables.length ? (
            <>
              <div className="pt-stackbar" role="img" aria-label={`${sc.occupied} occupied, ${sc.reserved} reserved, ${sc.available} available, ${sc.inactive} out of service`}>
                {(["occupied", "reserved", "available", "inactive"] as const).map((k) =>
                  sc[k] ? <span key={k} className={`sw-${k}`} style={{ flex: sc[k] }} /> : null,
                )}
              </div>
              <ul className="pt-legend">
                <li>
                  <i className="sw-occupied" /> Occupied <b>{sc.occupied}</b>
                </li>
                <li>
                  <i className="sw-reserved" /> Reserved (next 2 h) <b>{sc.reserved}</b>
                </li>
                <li>
                  <i className="sw-available" /> Available <b>{sc.available}</b>
                </li>
                <li>
                  <i className="sw-inactive" /> Out of service <b>{sc.inactive}</b>
                </li>
              </ul>
            </>
          ) : (
            <EmptyInline title="No tables yet" />
          )}
        </Card>

        <Card title="Reservation status" description="Today's bookings by status">
          {today.length ? (
            <>
              <div className="pt-stackbar" role="img" aria-label={statusCounts.map((s) => `${s.count} ${s.label.toLowerCase()}`).join(", ")}>
                {statusCounts.map((s) => (s.count ? <span key={s.key} className={s.sw} style={{ flex: s.count }} /> : null))}
              </div>
              <ul className="pt-legend">
                {statusCounts.map((s) => (
                  <li key={s.key}>
                    <i className={s.sw} /> {s.label} <b>{s.count}</b>
                    <small>{Math.round((s.count / today.length) * 100)}%</small>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <EmptyInline title="No bookings today" />
          )}
        </Card>

        <Card title="Peak dining hours" description="Covers by hour, last 8 weeks" action={<SourceTag kind="hist" />}>
          {peaks.length ? (
            <>
              <div className="pt-hours">
                {peakSpan.map((h) => (
                  <div key={h} className={`pt-hour${peaks.some((p) => p.hour === h) ? " is-busy" : ""}`}>
                    <span>{hourLabel(h)}</span>
                    <div className="bar-track" aria-hidden>
                      <div className="bar-fill" style={{ width: `${(a.byHour[h] / peakMax) * 100}%` }} />
                    </div>
                    <span>{a.byHour[h]}</span>
                  </div>
                ))}
              </div>
              <p className="hint" style={{ margin: "10px 0 0" }}>
                Peaks at <strong>{peaks.map((p) => hourLabel(p.hour)).join(", ")}</strong>. Plan staff and prep around them
              </p>
            </>
          ) : (
            <EmptyInline title="Not enough history yet" />
          )}
        </Card>
      </div>

      <div className="pt-split">
        <Card
          title="Smart insights"
          description="From your own bookings, each labelled with its basis. No AI model is used here"
          flush
        >
          {insights.length ? (
            <ul className="pt-insights">
              {insights.map((i) => (
                <li key={i.title} className="pt-insight">
                  <div>
                    <strong>{i.title}</strong>
                    <p>{i.text}</p>
                    <div className="row-tight">
                      <SourceTag kind={i.tag} />
                      {i.href ? (
                        <Link href={i.href} className="pt-inline-link">
                          {i.cta}
                        </Link>
                      ) : null}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyInline title="No insights yet">They appear once you have tables, bookings and some history.</EmptyInline>
          )}
        </Card>

        <Card title="Pre-order revenue" description="Last 14 days, SmartDine pre-orders only" action={<MoreLink href="/partner/analytics">Analytics</MoreLink>}>
          {a.revenue.some((b) => b.value > 0) ? (
            <BarChart highlightLast ariaLabel="Pre-order revenue per day for the last 14 days" valueLabel="Revenue" fmt="inr" height={160} data={a.revenue.map((b) => ({ label: b.label, value: b.value }))} />
          ) : (
            <EmptyInline title="No pre-order revenue yet">Revenue appears when diners pre-order with their booking.</EmptyInline>
          )}
        </Card>
      </div>
    </>
  );
}
