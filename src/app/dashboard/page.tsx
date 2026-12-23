import { ACTIVE_STATUSES } from "@/lib/logic/status";
import Link from "next/link";
import { ButtonLink } from "@/components/ButtonLink";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtDateTime, fmtTime, inr, sp, timeAgo } from "@/lib/format";
import { processExpiredOffers } from "@/lib/services/recovery";
import { estimateForEntry } from "@/lib/services/queue";
import { recommendRestaurants } from "@/lib/services/recommendations";
import { bookingRef } from "@/lib/services/reservations";
import { acceptOfferAction, declineOfferAction, leaveQueueAction } from "@/app/actions/customer";
import { Icon } from "@/components/Icon";
import { RestaurantCard } from "@/components/RestaurantCard";
import { ReservationRow } from "@/components/ReservationRow";
import { Alert, Cover, Empty, Estimate, Flash, PageHeader, Stat, StatusBadge } from "@/components/ui";
import { openQueueWhere } from "@/lib/services/queue";
import { SubmitButton } from "@/components/SubmitButton";

export const metadata = { title: "My dining" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function DashboardPage({ searchParams }: Props) {
  const params = await searchParams;
  const user = await requireUser(["CUSTOMER"]);
  await processExpiredOffers();
  const now = new Date();
  const yearAgo = new Date(now.getTime() - 365 * 86_400_000);

  const [upcoming, offers, queue, orders, groups, claims, activity, visits, favCount, spend, recs] = await Promise.all([
    prisma.reservation.findMany({
      where: { customerId: user.id, status: { in: ACTIVE_STATUSES }, endAt: { gt: now } },
      include: { restaurant: true, table: true, orders: { where: { status: { not: "CANCELLED" } } } },
      orderBy: { startAt: "asc" },
      take: 5,
    }),
    prisma.cancellationOffer.findMany({ where: { customerId: user.id, status: "PENDING", expiresAt: { gt: now } }, include: { restaurant: true } }),
    prisma.waitlistEntry.findMany({
      where: { customerId: user.id, ...openQueueWhere(now) },
      include: { restaurant: { include: { tables: true } } },
    }),
    prisma.order.findMany({
      where: { customerId: user.id, status: { in: ["CONFIRMED", "PREPARING"] } },
      include: { restaurant: true, servingTasks: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.groupMember.findMany({
      where: { userId: user.id, group: { status: { not: "CLOSED" } } },
      include: { group: { include: { restaurant: true, members: true } } },
      orderBy: { joinedAt: "desc" },
      take: 4,
    }),
    prisma.dealClaim.findMany({ where: { customerId: user.id }, include: { deal: { include: { restaurant: true } } }, orderBy: { createdAt: "desc" }, take: 4 }),
    prisma.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 5 }),
    prisma.reservation.findMany({ where: { customerId: user.id, status: "COMPLETED", startAt: { gte: yearAgo } }, select: { restaurantId: true } }),
    prisma.favorite.count({ where: { userId: user.id } }),
    prisma.order.aggregate({ where: { customerId: user.id, status: { not: "CANCELLED" }, createdAt: { gte: yearAgo } }, _sum: { total: true } }),
    recommendRestaurants(user, { limit: 3 }),
  ]);
  const estimates = await Promise.all(queue.map((e) => estimateForEntry(e, e.restaurant)));
  const next = upcoming[0];
  const placesVisited = new Set(visits.map((v) => v.restaurantId)).size;

  return (
    <>
      <PageHeader
       
        title="Overview"
        subtitle="Your bookings, queue, pre-orders and picks, all in one place"
        action={
          <ButtonLink className="btn btn-gold" href="/restaurants">
            <Icon name="calendar" /> Book a table
          </ButtonLink>
        }
      />
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />

      {offers.map((o) => (
        <Alert key={o.id} tone="ok" icon="table">
          <div className="row-between">
            <div>
              <strong>A table opened up at {o.restaurant.name}</strong> for {fmtDateTime(o.startAt)}. Offer expires at {fmtTime(o.expiresAt)}.
            </div>
            <div className="row">
              <form action={acceptOfferAction}>
                <input type="hidden" name="offerId" value={o.id} />
                <SubmitButton className="btn btn-gold btn-sm">
                  Accept table
                </SubmitButton>
              </form>
              <form action={declineOfferAction}>
                <input type="hidden" name="offerId" value={o.id} />
                <SubmitButton className="btn btn-ghost btn-sm">
                  Decline
                </SubmitButton>
              </form>
            </div>
          </div>
        </Alert>
      ))}

      <div className="grid-4">
        <Stat icon="calendar" label="Upcoming" value={upcoming.length} sub={next ? `Next: ${next.startAt.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}` : "No bookings yet"} />
        <Stat icon="utensils" label="Visits (12 months)" value={visits.length} sub={`${placesVisited} different restaurants`} />
        <Stat icon="heart" label="Favourites" value={favCount} sub={<Link href="/favorites">View saved places</Link>} />
        <Stat icon="wallet" label="Pre-order spend" value={inr(spend._sum.total ?? 0)} sub="Last 12 months on SmartDine" />
      </div>

      {next ? (
        <section className="ticket" aria-label="Next reservation">
          <div className="t-head">
            {next.restaurant.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={next.restaurant.imageUrl} alt="" />
            ) : null}
            <div className="row-between">
              <div>
                <h2 style={{ color: "#fff", margin: 0, fontSize: "1.5rem" }}>{next.restaurant.name}</h2>
                <small style={{ color: "var(--muted)" }}>{next.restaurant.address}</small>
              </div>
              <span className="ref" style={{ fontFamily: "var(--mono)", letterSpacing: "0.08em", fontWeight: 600 }}>
                {bookingRef(next.id)}
              </span>
            </div>
          </div>
          <div className="t-body" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))" }}>
            <div>
              <small>Date</small>
              <strong>{next.startAt.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}</strong>
            </div>
            <div>
              <small>Time</small>
              <strong>{fmtTime(next.startAt)}</strong>
            </div>
            <div>
              <small>Guests</small>
              <strong>{next.partySize}</strong>
            </div>
            <div>
              <small>Table</small>
              <strong>
                <span className="chit" title={`Table ${next.table.label}`}>{next.table.label}</span>
              </strong>
            </div>
            <div>
              <small>Food</small>
              <strong>{next.orders.length ? "Pre-ordered" : "Order at table"}</strong>
            </div>
          </div>
          <div className="t-foot">
            <StatusBadge status={next.status} />
            <div className="row">
              {!next.orders.length && next.status === "CONFIRMED" ? (
                <ButtonLink className="btn btn-ghost btn-sm" href={`/reservations/${next.id}#preorder`}>
                  <Icon name="utensils" /> Pre-order food
                </ButtonLink>
              ) : null}
              {next.status === "CONFIRMED" ? (
                <ButtonLink className="btn btn-sm" href={`/reservations/${next.id}#pass`}>
                  <Icon name="qr" /> Show QR pass
                </ButtonLink>
              ) : null}
              <ButtonLink className="btn btn-ghost btn-sm" href={`/reservations/${next.id}`}>
                Manage booking
              </ButtonLink>
            </div>
          </div>
        </section>
      ) : (
        <Empty
          icon="calendar"
          title="No upcoming reservations"
          action={
            <ButtonLink href="/restaurants" className="btn btn-gold btn-sm">
              Find a table
            </ButtonLink>
          }
        >
          Pick a time and table at any partner restaurant.
        </Empty>
      )}

      <div className="split">
        <div className="stack">
          {upcoming.length > 1 ? (
            <section className="card">
              <div className="section-title">
                <h2>Also coming up</h2>
                <Link href="/dashboard/reservations">All reservations</Link>
              </div>
              <ul className="list">
                {upcoming.slice(1).map((r) => (
                  <li key={r.id}>
                    <ReservationRow
                      id={r.id}
                      restaurantName={r.restaurant.name}
                      startAt={r.startAt}
                      partySize={r.partySize}
                      tableLabel={r.table.label}
                      status={r.status}
                      extra={r.orders.length ? <span className="badge badge-blue" style={{ marginTop: 4 }}>Pre-ordered</span> : null}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}


          {queue.length > 0 ? (
            <section className="card">
              <h2 className="row-tight">
                <Icon name="hourglass" width={18} height={18} style={{ color: "var(--ink-2)" }} /> Virtual queue
              </h2>
              <ul className="list">
                {queue.map((e, i) => (
                  <li key={e.id} className="row-between">
                    <div>
                      <strong>{e.restaurant.name}</strong> <StatusBadge status={e.status} />
                      <br />
                      <small>
                        Position #{estimates[i].position} · party of {e.partySize}
                        {e.preferredAt ? ` · prefers ${fmtTime(e.preferredAt)}` : ""}
                      </small>
                      <div>
                        {e.status === "NOTIFIED" ? (
                          <strong>Your table is ready. Please go to the host stand.</strong>
                        ) : estimates[i].staffMinutes != null ? (
                          <Estimate basis={`staff-entered (${estimates[i].staffUpdatedMinAgo} min ago)`}>{estimates[i].staffMinutes} min</Estimate>
                        ) : (
                          <Estimate basis="rule-based: position and table count">~{estimates[i].ruleBasedMinutes} min</Estimate>
                        )}
                      </div>
                    </div>
                    {e.status !== "OFFERED" ? (
                      <form action={leaveQueueAction}>
                        <input type="hidden" name="entryId" value={e.id} />
                        <SubmitButton className="btn btn-danger btn-sm">
                          Leave queue
                        </SubmitButton>
                      </form>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {orders.length > 0 ? (
            <section className="card">
              <h2 className="row-tight">
                <Icon name="receipt" width={18} height={18} style={{ color: "var(--ink-2)" }} /> Active pre-orders
              </h2>
              <ul className="list">
                {orders.map((o) => {
                  const served = o.servingTasks.filter((t) => t.status === "SERVED").length;
                  return (
                    <li key={o.id} className="row-between">
                      <div className="grow">
                        <strong>{o.restaurant.name}</strong> · {inr(o.total)}
                        <div className="progress" style={{ margin: "6px 0 2px", maxWidth: 260 }} aria-hidden>
                          <span style={{ width: `${o.servingTasks.length ? (served / o.servingTasks.length) * 100 : 0}%` }} />
                        </div>
                        <small>
                          {served}/{o.servingTasks.length} courses served
                        </small>
                      </div>
                      <div className="row">
                        <StatusBadge status={o.status} />
                        {o.reservationId ? (
                          <ButtonLink className="btn btn-ghost btn-sm" href={`/reservations/${o.reservationId}`}>
                            Track
                          </ButtonLink>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </div>

        <aside className="stack">
          <section className="card">
            <div className="section-title">
              <h2>Recent updates</h2>
              <Link href="/notifications">All</Link>
            </div>
            {activity.length === 0 ? (
              <p className="muted">Nothing yet.</p>
            ) : (
              <ul className="list">
                {activity.map((n) => (
                  <li key={n.id}>
                    <div className="row-between">
                      <strong style={{ fontSize: "0.9rem" }}>
                        {!n.read ? <span className="status-dot" style={{ color: "var(--ember)", marginRight: 6 }} aria-label="unread" /> : null}
                        {n.title}
                      </strong>
                      <small>{timeAgo(n.createdAt)}</small>
                    </div>
                    <small>{n.body}</small>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card">
            <div className="section-title">
              <h2>Group dining</h2>
              <Link href="/groups">Start one</Link>
            </div>
            {groups.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                Plan a meal with friends and split the bill.
              </p>
            ) : (
              <ul className="list">
                {groups.map((g) => (
                  <li key={g.id} className="hcard hcard-flat">
                    <span className="thumb">
                      <Cover src={g.group.restaurant.imageUrl} alt="" name={g.group.restaurant.name} />
                    </span>
                    <span className="grow">
                      <Link href={`/groups/${g.group.code}`}>
                        <strong>{g.group.title}</strong>
                      </Link>
                      <small style={{ display: "block" }}>
                        {g.group.restaurant.name} · {g.group.members.length} members · <StatusBadge status={g.group.status} />
                      </small>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card">
            <div className="section-title">
              <h2>Deal claims</h2>
              <Link href="/deals">Browse</Link>
            </div>
            {claims.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                No claims yet.
              </p>
            ) : (
              <ul className="list">
                {claims.map((c) => (
                  <li key={c.id}>
                    <div className="row-between">
                      <span>
                        {c.quantity} × {c.deal.title}
                      </span>
                      <StatusBadge status={c.status} />
                    </div>
                    <small>
                      {c.deal.restaurant.name} · pickup {fmtTime(c.deal.pickupStart)}–{fmtTime(c.deal.pickupEnd)} · {inr(c.deal.dealPrice * c.quantity)}
                    </small>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>

      {/* Full width so three picks sit in one row instead of 2 + an orphan in the narrow column */}
      {recs.length > 0 ? (
        <section style={{ marginTop: 40 }}>
          <div className="section-title">
            <div className="section-head" style={{ margin: 0 }}>
              <h2>Where to eat next</h2>
              <p>From your visits, favourites, reviews and diet settings. Each pick shows why.</p>
            </div>
          </div>
          <div className="grid-3">
            {recs.map((r) => (
              <RestaurantCard key={r.restaurant.id} r={r.restaurant} favorite={r.favorite} openSlots={r.openSlots} reasons={r.reasons} match={r.personalised ? r.score : undefined} />
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}
