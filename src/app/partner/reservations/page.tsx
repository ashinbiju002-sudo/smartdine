import Link from "next/link";
import { ButtonLink } from "@/components/ButtonLink";
import { prisma } from "@/lib/db";
import { requirePartner } from "@/lib/auth";
import { COURSE_LABELS, DIET_LABELS, fmtDate, fmtDateTime, fmtTime, inr, sp } from "@/lib/format";
import { addMinutes, toDateInput } from "@/lib/logic/time";
import { bookingRef } from "@/lib/services/reservations";
import { BarChart } from "@/components/charts";
import { Icon } from "@/components/Icon";
import { Flash, StatusBadge, initials } from "@/components/ui";
import { CloseOnEscape } from "@/components/partner/CloseOnEscape";
import { ReservationActions } from "@/components/partner/ReservationActions";
import { ReservationTable } from "@/components/partner/ReservationTable";
import { toResRow } from "@/components/partner/resRow";
import { Card, Chit, EmptyInline, Kpi, PtHead } from "@/components/partner/ui";
import { SubmitButton } from "@/components/SubmitButton";

export const metadata = { title: "Reservations · Partner" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const STATUSES = ["ALL", "CONFIRMED", "CHECKED_IN", "SEATED", "COMPLETED", "CANCELLED", "NO_SHOW"];
const SOURCE_LABEL: Record<string, string> = { DIRECT: "Direct booking", AUTOPILOT: "Autopilot", RECOVERY: "Cancellation recovery" };

/** Monday of the week containing `d` (local time). */
function weekStart(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

export default async function PartnerReservationsPage({ searchParams }: Props) {
  const params = await searchParams;
  const { restaurant: r } = await requirePartner();
  const now = new Date();
  const today = toDateInput(now);
  const dateParam = sp(params, "date") ?? today;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateParam) && !Number.isNaN(new Date(`${dateParam}T00:00:00`).getTime()) ? dateParam : today;
  const view = sp(params, "view") === "week" ? "week" : "day";
  const status = STATUSES.includes(sp(params, "status") ?? "") ? sp(params, "status")! : "ALL";
  const q = (sp(params, "q") ?? "").trim().slice(0, 60);
  const openId = sp(params, "open");
  const dayStart = new Date(`${date}T00:00:00`);
  const dayEnd = addMinutes(dayStart, 24 * 60);
  const wkStart = weekStart(dayStart);
  const wkEnd = new Date(wkStart.getFullYear(), wkStart.getMonth(), wkStart.getDate() + 7);
  const rangeStart = view === "week" ? wkStart : dayStart;
  const rangeEnd = view === "week" ? wkEnd : dayEnd;

  const [rows, guests, detail] = await Promise.all([
    prisma.reservation.findMany({
      where: { restaurantId: r.id, startAt: { gte: rangeStart, lt: rangeEnd } },
      include: {
        table: { select: { label: true, capacity: true, zone: true } },
        customer: { select: { name: true, phone: true, allergies: true } },
        orders: { where: { status: { not: "CANCELLED" } }, select: { total: true } }, payments: { where: { status: "PAID" }, select: { id: true, amount: true, refundedAmount: true, paidAt: true } },
      },
      orderBy: { startAt: "asc" },
    }),
    prisma.reservation.groupBy({ by: ["customerId"], where: { restaurantId: r.id, status: "COMPLETED" }, _count: { _all: true } }),
    openId
      ? prisma.reservation.findFirst({
          // Scoped to this restaurant: a partner can never open another restaurant's booking.
          where: { id: openId, restaurantId: r.id },
          include: {
            table: true,
            customer: { select: { id: true, name: true, phone: true, email: true, dietType: true, allergies: true } },
            orders: { include: { items: { include: { menuItem: { select: { name: true, course: true } } } } }, orderBy: { createdAt: "asc" } },
          },
        })
      : null,
  ]);
  const history = detail
    ? await prisma.reservation.findMany({
        where: { restaurantId: r.id, customerId: detail.customerId, id: { not: detail.id } },
        orderBy: { startAt: "desc" },
        take: 8,
        select: { id: true, startAt: true, partySize: true, status: true },
      })
    : [];

  const visitsBy = new Map(guests.map((g) => [g.customerId, g._count._all]));
  const link = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { date, view: view === "week" ? "week" : undefined, ...o };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    if (p.get("date") === today) p.delete("date");
    const s = p.toString();
    return `/partner/reservations${s ? `?${s}` : ""}`;
  };
  const backUrl = link({});
  const step = view === "week" ? 7 : 1;
  const shift = (days: number) => toDateInput(new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate() + days, 12));

  // Day figures
  const live = rows.filter((x) => x.status !== "CANCELLED" && x.status !== "NO_SHOW");
  const covers = live.reduce((s, x) => s + x.partySize, 0);
  const byHour = new Map<number, number>();
  for (const x of live) byHour.set(x.startAt.getHours(), (byHour.get(x.startAt.getHours()) ?? 0) + x.partySize);
  const hours = [...byHour.keys()].sort((a, b) => a - b);
  const span = hours.length ? Array.from({ length: hours[hours.length - 1] - hours[0] + 1 }, (_, i) => hours[0] + i) : [];
  const label =
    view === "week"
      ? `${wkStart.toLocaleDateString("en-IN", { day: "numeric", month: "short" })} – ${new Date(wkEnd.getTime() - 86_400_000).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`
      : date === today
        ? `Today, ${dayStart.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}`
        : dayStart.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  const tableRows = rows.map((x) => toResRow(x, { back: backUrl, visits: visitsBy.get(x.customerId), now }));
  const days = Array.from({ length: 7 }, (_, i) => new Date(wkStart.getFullYear(), wkStart.getMonth(), wkStart.getDate() + i));

  return (
    <>
      <PtHead
        title="Reservations"
        description={label}
        actions={
          <>
            <nav className="pt-seg" aria-label="View">
              <Link href={link({ view: undefined })} aria-current={view === "day" ? "true" : undefined}>
                <Icon name="list" /> Day
              </Link>
              <Link href={link({ view: "week" })} aria-current={view === "week" ? "true" : undefined}>
                <Icon name="grid" /> Week
              </Link>
            </nav>
          </>
        }
      />
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />

      <div className="pt-toolbar">
        <ButtonLink className="btn btn-ghost btn-sm btn-icon" href={link({ date: shift(-step) })} aria-label={view === "week" ? "Previous week" : "Previous day"}>
          <Icon name="chevronLeft" />
        </ButtonLink>
        <form method="get" className="row-tight" style={{ flexWrap: "nowrap" }}>
          {view === "week" ? <input type="hidden" name="view" value="week" /> : null}
          <label htmlFor="res-date" className="sr-only">
            Date
          </label>
          <input id="res-date" type="date" name="date" defaultValue={date} style={{ width: "auto" }} />
          <SubmitButton className="btn btn-ghost btn-sm">
            Go
          </SubmitButton>
        </form>
        <ButtonLink className="btn btn-ghost btn-sm btn-icon" href={link({ date: shift(step) })} aria-label={view === "week" ? "Next week" : "Next day"}>
          <Icon name="chevronRight" />
        </ButtonLink>
        {date !== today ? (
          <ButtonLink className="btn btn-ghost btn-sm" href={link({ date: today })}>
            Today
          </ButtonLink>
        ) : null}
      </div>

      {view === "day" ? (
        <>
          <div className="pt-kpis">
            <Kpi label="Bookings" value={live.length} sub={`${rows.length - live.length} cancelled or no-show`} />
            <Kpi label="Covers" value={covers} sub="guests expected" />
            <Kpi label="Still to arrive" value={rows.filter((x) => x.status === "CONFIRMED").length} />
            <Kpi label="Checked in" value={rows.filter((x) => x.status === "CHECKED_IN").length} sub="waiting to be seated" />
            <Kpi label="Seated now" value={rows.filter((x) => x.status === "SEATED").length} />
            <Kpi label="With pre-orders" value={rows.filter((x) => x.orders.length).length} />
          </div>

          <Card title="Bookings" description="Search, filter and act on this day's reservations" flush>
            <ReservationTable
              rows={tableRows}
              pageSize={15}
              initialQuery={q}
              initialStatus={status}
              emptyTitle="No reservations on this day"
              emptyText="Pick another date or switch to the week view."
            />
          </Card>

          {span.length > 1 ? (
            <Card title="Covers by hour" description="From bookings on this date">
              <BarChart
                ariaLabel="Booked covers by hour"
                valueLabel="Covers"
                fmt="int"
                height={160}
                data={span.map((h) => ({ label: `${h % 12 || 12}${h < 12 ? "a" : "p"}`, detail: `${String(h).padStart(2, "0")}:00`, value: byHour.get(h) ?? 0 }))}
              />
            </Card>
          ) : null}
        </>
      ) : (
        <>
          <div className="pt-kpis">
            <Kpi label="Bookings this week" value={live.length} sub={`${rows.length - live.length} cancelled or no-show`} />
            <Kpi label="Covers" value={covers} />
            <Kpi
              label="Busiest day"
              value={
                live.length
                  ? days
                      .map((d) => ({ d, n: live.filter((x) => x.startAt.toDateString() === d.toDateString()).reduce((s, x) => s + x.partySize, 0) }))
                      .sort((a, b) => b.n - a.n)[0]
                      .d.toLocaleDateString("en-IN", { weekday: "short" })
                  : "–"
              }
              sub="by covers"
            />
          </div>
          <div className="pt-week" aria-label="Week schedule">
            {days.map((d) => {
              const list = rows.filter((x) => x.startAt.toDateString() === d.toDateString());
              const dayCovers = list.filter((x) => x.status !== "CANCELLED" && x.status !== "NO_SHOW").reduce((s, x) => s + x.partySize, 0);
              return (
                <section key={d.toISOString()} className={`pt-day${d.toDateString() === now.toDateString() ? " is-today" : ""}`}>
                  <div className="pt-day-head">
                    <Link href={link({ date: toDateInput(d), view: undefined })}>{d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric" })}</Link>
                    <small>
                      {list.length} · {dayCovers} covers
                    </small>
                  </div>
                  {list.length ? (
                    <ul>
                      {list.map((x) => (
                        <li key={x.id}>
                          <Link href={link({ open: x.id })} className={`st-${x.status}`} scroll={false} title={`${x.customer.name}, ${x.status.toLowerCase()}`}>
                            <strong>{x.customer.name}</strong>
                            <span className="pt-num">
                              {fmtTime(x.startAt)} · {x.partySize} guests · {x.table.label}
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="pt-day-empty">No bookings</div>
                  )}
                </section>
              );
            })}
          </div>
          <div className="floor-legend">
            <span>
              <i className="sw-reserved" /> Confirmed
            </span>
            <span>
              <i className="sw-occupied" /> Seated
            </span>
            <span>
              <i className="sw-done" /> Completed
            </span>
            <span>
              <i className="sw-unavailable" /> Cancelled / no-show
            </span>
          </div>
        </>
      )}

      {openId ? (
        <>
          <CloseOnEscape href={link({ open: undefined })} />
          <Link href={link({ open: undefined })} className="pt-scrim" aria-label="Close details" scroll={false} />
          <aside className="pt-drawer" role="dialog" aria-modal="true" aria-labelledby="res-detail-title">
            {detail ? (
              <>
                <div className="pt-drawer-head">
                  <div className="pt-guest">
                    <span className="pt-avatar lg" aria-hidden>
                      {initials(detail.customer.name)}
                    </span>
                    <div>
                      <h2 id="res-detail-title">{detail.customer.name}</h2>
                      <small>
                        {bookingRef(detail.id)} · {visitsBy.get(detail.customerId) ?? 0} completed visit{(visitsBy.get(detail.customerId) ?? 0) === 1 ? "" : "s"}
                      </small>
                    </div>
                  </div>
                  <Link href={link({ open: undefined })} className="pt-icon-btn" aria-label="Close" scroll={false}>
                    <Icon name="x" />
                  </Link>
                </div>
                <div className="pt-drawer-body">
                  <div className="row-tight">
                    <StatusBadge status={detail.status} />
                    <span className="badge">{SOURCE_LABEL[detail.source] ?? detail.source}</span>
                  </div>
                  <div>
                    <p className="pt-section-label">Booking</p>
                    <dl className="pt-dl">
                      <dt>Date</dt>
                      <dd>{fmtDate(detail.startAt)}</dd>
                      <dt>Time</dt>
                      <dd>
                        {fmtTime(detail.startAt)} – {fmtTime(detail.endAt)}
                      </dd>
                      <dt>Party size</dt>
                      <dd>{detail.partySize}</dd>
                      <dt>Table</dt>
                      <dd>
                        <Chit label={detail.table.label} /> {detail.table.capacity} seats · {detail.table.zone}
                      </dd>
                      {detail.checkedInAt ? (
                        <>
                          <dt>Arrived</dt>
                          <dd>{fmtDateTime(detail.checkedInAt)}</dd>
                        </>
                      ) : null}
                      <dt>Booked</dt>
                      <dd>{fmtDateTime(detail.createdAt)}</dd>
                      {detail.notes ? (
                        <>
                          <dt>Guest note</dt>
                          <dd>“{detail.notes}”</dd>
                        </>
                      ) : null}
                    </dl>
                  </div>
                  <div>
                    <p className="pt-section-label">Guest</p>
                    <dl className="pt-dl">
                      <dt>Phone</dt>
                      <dd>{detail.customer.phone ? <a href={`tel:${detail.customer.phone}`}>{detail.customer.phone}</a> : "Not provided"}</dd>
                      <dt>Diet</dt>
                      <dd>{DIET_LABELS[detail.customer.dietType] ?? detail.customer.dietType}</dd>
                      <dt>Allergies</dt>
                      <dd style={detail.customer.allergies ? { color: "var(--red)" } : undefined}>{detail.customer.allergies || "None recorded"}</dd>
                    </dl>
                  </div>
                  <div>
                    <p className="pt-section-label">Pre-order</p>
                    {detail.orders.length ? (
                      detail.orders.map((o) => (
                        <div key={o.id} className="card-flat" style={{ marginBottom: 8 }}>
                          <div className="row-between" style={{ marginBottom: 6 }}>
                            <StatusBadge status={o.status} />
                            <strong className="pt-num">{inr(o.total)}</strong>
                          </div>
                          <ul style={{ margin: 0, paddingLeft: 18, fontSize: "0.85rem" }}>
                            {o.items.map((i) => (
                              <li key={i.id}>
                                {i.quantity}× {i.menuItem.name} <small>({COURSE_LABELS[i.menuItem.course] ?? i.menuItem.course})</small>
                                {i.customization ? <small style={{ display: "block", color: "var(--amber)" }}>{i.customization}</small> : null}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))
                    ) : (
                      <small>No pre-order.</small>
                    )}
                  </div>
                  <div>
                    <p className="pt-section-label">Booking history here</p>
                    {history.length ? (
                      <ul className="pt-list" style={{ margin: "0 -20px" }}>
                        {history.map((h) => (
                          <li key={h.id} style={{ padding: "8px 20px" }}>
                            <div className="grow">
                              <strong>{fmtDate(h.startAt)}</strong>
                              <small>
                                {fmtTime(h.startAt)} · party of {h.partySize}
                              </small>
                            </div>
                            <StatusBadge status={h.status} />
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <small>First booking with you.</small>
                    )}
                  </div>
                </div>
                <div className="pt-drawer-foot">
                  <ReservationActions res={detail} back={link({ open: detail.id })} now={now} />
                </div>
              </>
            ) : (
              <>
                <div className="pt-drawer-head">
                  <h2 id="res-detail-title">Reservation not found</h2>
                  <Link href={link({ open: undefined })} className="pt-icon-btn" aria-label="Close" scroll={false}>
                    <Icon name="x" />
                  </Link>
                </div>
                <div className="pt-drawer-body">
                  <EmptyInline title="This booking is not available">It may belong to another restaurant or have been removed.</EmptyInline>
                </div>
              </>
            )}
          </aside>
        </>
      ) : null}
    </>
  );
}
