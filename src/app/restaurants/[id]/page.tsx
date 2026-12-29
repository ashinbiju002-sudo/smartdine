import { ACTIVE_STATUSES } from "@/lib/logic/status";
import Link from "next/link";
import { ButtonLink } from "@/components/ButtonLink";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { cache } from "react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { COURSE_LABELS, SPICE_LABELS, fmtDateTime, fmtHM, fmtTime, fullAddress, inr, priceLevel, sp, timeAgo } from "@/lib/format";
import { ALLERGEN_LABELS, assessDish } from "@/lib/logic/allergens";
import { COURSE_ORDER, planForTime } from "@/lib/logic/timePlanner";
import { evaluateBaseline, forecastDay } from "@/lib/logic/crowd";
import { ruleBasedWait } from "@/lib/logic/queue";
import { currentLastSeating, maxCapacity, nextFreeAt } from "@/lib/logic/availability";
import { addMinutes, combineDateTime, dayFromLink, parseHM, toDateInput, toTimeInput } from "@/lib/logic/time";
import { bookingsBetween, dayAvailability } from "@/lib/services/reservations";
import { hasPrefs, prefsOf, toDish } from "@/lib/services/menu";
import { findAlternatives, recommendDishesFor } from "@/lib/services/recommendations";
import { STAFF_ESTIMATE_FRESH_MIN } from "@/lib/services/queue";
import { minutesBetween } from "@/lib/logic/time";
import { joinQueueAction, reviewAction, reportAction } from "@/app/actions/customer";
import { BookingWidget, type WidgetSlot } from "@/components/BookingWidget";
import { loadInterior } from "@/lib/interior/load";
import { BarChart } from "@/components/charts";
import { FavoriteButton } from "@/components/FavoriteButton";
import { isVerified } from "@/lib/logic/verification";
import { Icon } from "@/components/Icon";
import { RestaurantCard } from "@/components/RestaurantCard";
import { Alert, AllergyCaveat, Cover, DietMark, Empty, Estimate, Flash, RatingPill, Stars, initials, ProBadge, VerifiedBadge } from "@/components/ui";
import { openQueueWhere } from "@/lib/services/queue";
import { StickyBookBar } from "@/components/StickyBookBar";
import { SubmitButton } from "@/components/SubmitButton";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Shared by the page and its metadata, so one visit loads the restaurant once. */
const getRestaurant = cache((id: string) => prisma.restaurant.findUnique({ where: { id }, include: { tables: true } }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const r = await getRestaurant(id);
  if (!r || r.status !== "APPROVED") return { title: "Restaurant" };
  return { title: r.name, description: `${r.cuisines} in ${r.area}. Book a table on SmartDine.` };
}

export default async function RestaurantPage({ params, searchParams }: Props) {
  const { id } = await params;
  const query = await searchParams;
  const [user, base] = await Promise.all([getCurrentUser(), getRestaurant(id)]);
  const canSeeUnlisted = user && (user.role === "ADMIN" || base?.ownerId === user.id);
  if (!base || (base.status !== "APPROVED" && !canSeeUnlisted)) notFound();

  const now = new Date();
  const today = toDateInput(now);
  const date = dayFromLink(sp(query, "date"), today);
  const party = Math.max(1, Math.min(20, Number(sp(query, "party") ?? "2") || 2));
  const planMinutes = Number(sp(query, "plan") ?? "") || null;
  const wantedTime = sp(query, "time") ?? "";
  const prefs = prefsOf(user);
  const isCustomer = user?.role === "CUSTOMER";
  const bookable = base.status === "APPROVED" && base.acceptingBookings;
  const largest = maxCapacity(base.tables);
  const floorTables = base.tables.map((t) => ({ id: t.id, label: t.label, capacity: t.capacity, zone: t.zone, posX: t.posX, posY: t.posY, active: t.active, shape: t.shape, features: t.features }));

  // Everything below runs side by side. As one query with nested includes, Prisma loads each relation
  // in turn, and every turn is a round trip to the database.
  const menu = prisma.menuItem.findMany({ where: { restaurantId: id }, include: { ingredients: true }, orderBy: [{ price: "asc" }] }).then((m) => m);
  const [menuItems, categories, photos, reviews, deals, interior, slots, queueCount, observations, completedVisit, myReview, favorite, dishRecs, todaysBookings, bookedCovers] = await Promise.all([
    menu,
    prisma.menuCategory.findMany({ where: { restaurantId: id }, orderBy: { sortOrder: "asc" } }),
    prisma.restaurantPhoto.findMany({ where: { restaurantId: id }, orderBy: { createdAt: "asc" }, take: 6 }),
    prisma.review.findMany({ where: { restaurantId: id }, include: { customer: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 12 }),
    prisma.surplusDeal.findMany({ where: { restaurantId: id, active: true, safetyConfirmed: true, expiresAt: { gt: now } } }),
    // Diners only ever see the restaurant's published interior (never a partner's draft).
    loadInterior(id, floorTables, "published", base),
    bookable && party <= largest ? dayAvailability(base, date, party) : Promise.resolve([]),
    prisma.waitlistEntry.count({ where: { restaurantId: id, ...openQueueWhere(now) } }),
    prisma.crowdObservation.findMany({ where: { restaurantId: id }, select: { date: true, weekday: true, hour: true, guests: true, synthetic: true } }),
    user ? prisma.reservation.findFirst({ where: { customerId: user.id, restaurantId: id, status: "COMPLETED" } }) : null,
    user ? prisma.review.findUnique({ where: { restaurantId_customerId: { restaurantId: id, customerId: user.id } } }) : null,
    isCustomer ? prisma.favorite.findUnique({ where: { userId_restaurantId: { userId: user!.id, restaurantId: id } } }) : null,
    recommendDishesFor(id, user?.role === "CUSTOMER" ? user : null, 3, menu),
    bookingsBetween(prisma, id, addMinutes(now, -base.diningMinutes), addMinutes(now, 6 * 60)),
    prisma.reservation.findMany({
      where: { restaurantId: id, status: { in: ACTIVE_STATUSES }, startAt: { gte: new Date(`${date}T00:00:00`), lt: new Date(`${date}T23:59:59`) } },
      select: { startAt: true, partySize: true },
    }),
  ]);

  const r = { ...base, menuItems, categories, photos, reviews, deals };

  const freeSlots = slots.filter((s) => s.table);
  const wanted = wantedTime ? combineDateTime(date, wantedTime) : null;
  const needAlternatives = r.status === "APPROVED" && (!bookable || party > largest || freeSlots.length === 0);
  const alternatives = needAlternatives ? await findAlternatives(r, wanted ?? combineDateTime(date, toTimeInput(addMinutes(now, 30)))!, party) : [];

  const widgetSlots: WidgetSlot[] = slots.map((s) => ({
    date: toDateInput(s.startAt),
    time: toTimeInput(s.startAt),
    label: `${fmtTime(s.startAt)}${toDateInput(s.startAt) === date ? "" : " (next day)"}`,
    bestTableId: s.table?.id ?? null,
    free: s.freeFittingTables,
    tables: s.tables,
  }));

  // Walk-in estimate from real bookings: when does a table for this party next free up?
  const lastSeat = currentLastSeating(r, now);
  const openNow = lastSeat !== null;
  const walkIn = lastSeat && party <= largest ? nextFreeAt(r.tables, todaysBookings, party, now, r.diningMinutes, lastSeat) : null;
  const walkInWait = walkIn ? Math.max(0, minutesBetween(now, walkIn.at)) : null;
  const staffFresh = r.walkInWaitMin != null && r.walkInWaitAt && minutesBetween(r.walkInWaitAt, now) <= STAFF_ESTIMATE_FRESH_MIN;
  const compatibleTables = r.tables.filter((t) => t.active && t.capacity >= party).length;

  // Crowd: historical weekday/hour baseline (labelled) + covers already booked on that date.
  const dishes = r.menuItems.map(toDish);
  const plan = planMinutes ? planForTime(dishes.filter((d) => d.available), planMinutes) : null;
  const seats = r.tables.filter((t) => t.active).reduce((s, t) => s + t.capacity, 0);
  const openH = Math.floor(parseHM(r.openTime) / 60);
  let closeH = Math.floor(parseHM(r.closeTime) / 60);
  if (closeH <= openH) closeH += 24;
  const hours = Array.from({ length: closeH - openH }, (_, i) => (openH + i) % 24);
  const day = new Date(`${date}T12:00:00`);
  const forecast = forecastDay(observations, day.getDay(), hours, seats);
  const evaluation = evaluateBaseline(observations);
  const synthetic = observations.length > 0 && observations.every((o) => o.synthetic);
  const peak = forecast.filter((f) => f.expectedGuests != null).sort((a, b) => (b.expectedGuests ?? 0) - (a.expectedGuests ?? 0))[0];
  const quiet = forecast.filter((f) => f.level === "QUIET" && f.confidence !== "LOW").map((f) => f.hour);
  const coversByHour = new Map<number, number>();
  for (const b of bookedCovers) coversByHour.set(b.startAt.getHours(), (coversByHour.get(b.startAt.getHours()) ?? 0) + b.partySize);

  // Menu sections: restaurant categories when present, otherwise courses.
  const sections = r.categories.length
    ? r.categories.map((c) => ({ id: c.id, name: c.name, items: r.menuItems.filter((m) => m.categoryId === c.id) }))
    : COURSE_ORDER.map((c) => ({ id: c, name: COURSE_LABELS[c], items: r.menuItems.filter((m) => m.course === c) }));
  const uncategorised = r.categories.length ? r.menuItems.filter((m) => !m.categoryId) : [];
  if (uncategorised.length) sections.push({ id: "other", name: "More", items: uncategorised });
  const visibleSections = sections.filter((s) => s.items.length > 0);
  const liveDeals = r.deals.filter((d) => d.claimed < d.quantity);
  const loginHref = user ? null : `/login?next=${encodeURIComponent(`/restaurants/${r.id}?date=${date}&party=${party}`)}`;
  const ratingDist = [5, 4, 3, 2, 1].map((n) => ({ n, count: r.reviews.filter((x) => x.rating === n).length }));

  return (
    <div className="stack">
      <Flash ok={sp(query, "ok")} error={sp(query, "error")} />
      {r.status !== "APPROVED" ? (
        <Alert tone="warn">
          This listing is <strong>{r.status === "DRAFT" ? "a draft" : r.status.toLowerCase()}</strong> and is not visible to diners or bookable.
        </Alert>
      ) : null}

      <nav aria-label="Breadcrumb" className="row-tight" style={{ fontSize: "0.85rem" }}>
        <Link href="/restaurants" className="muted">
          Restaurants
        </Link>
        <Icon name="chevronRight" width={14} height={14} className="muted" />
        <Link href={`/restaurants?area=${encodeURIComponent(r.area)}`} className="muted">
          {r.area}
        </Link>
        <Icon name="chevronRight" width={14} height={14} className="muted" />
        <span aria-current="page">{r.name}</span>
      </nav>

      <section className="r-hero">
        <Cover src={r.imageUrl} alt={`${r.name}`} name={r.name} eager />
        <div className="inner">
          <div>
            <div className="row-tight" style={{ marginBottom: 10 }}>
              <RatingPill rating={r.rating} count={r.ratingCount} />
              <VerifiedBadge r={r} />
              <ProBadge r={r} />
              {r.ratingCount ? <span style={{ fontSize: "0.88rem", color: "#e9e3d8" }}>{r.ratingCount} ratings</span> : null}
              {!r.acceptingBookings ? (
                <span className="badge badge-solid">
                  <Icon name="pause" /> Online bookings paused
                </span>
              ) : null}
            </div>
            <h1>{r.name}</h1>
            <div className="r-meta">
              <span>{r.cuisines}</span>
              <span className="sep" />
              <span>{r.area}</span>
              <span className="sep" />
              <span>
                {priceLevel(r.priceLevel)} · ~{inr(r.avgCostPerPerson)} per person
              </span>
            </div>
          </div>
          <div className="row">
            {isCustomer ? <FavoriteButton restaurantId={r.id} name={r.name} initial={Boolean(favorite)} withLabel /> : null}
            <a href="#book" className="btn btn-gold">
              <Icon name="calendar" /> Book a table
            </a>
          </div>
        </div>
      </section>

      <div className="subnav">
        <div className="in">
          <a href="#book">Book</a>
          {dishRecs.length ? <a href="#for-you">For you</a> : null}
          <a href="#menu">Menu</a>
          <a href="#busy">Busy times</a>
          <a href="#reviews">Reviews ({r.reviews.length})</a>
          <a href="#info">Info</a>
        </div>
      </div>

      <div className="split">
        <div className="stack">
          {r.description ? <p style={{ fontSize: "1.05rem", color: "var(--ink-2)", margin: 0 }}>{r.description}</p> : null}

          {/* Booking */}
          <section className="card card-pad-lg" id="book" style={{ scrollMarginTop: 130 }}>
            <div className="section-title">
              <h2 className="row-tight">
                <Icon name="calendar" width={18} height={18} style={{ color: "var(--ink-2)" }} /> Reserve a table
              </h2>
              <small>Live from current bookings</small>
            </div>
            <form method="get" className="row" style={{ marginBottom: 18, alignItems: "flex-end" }}>
              <div>
                <label htmlFor="date">Date</label>
                <input id="date" name="date" type="date" defaultValue={date} min={today} />
              </div>
              <div>
                <label htmlFor="party">Guests</label>
                <input id="party" name="party" type="number" min={1} max={20} defaultValue={party} style={{ width: 96 }} />
              </div>
              <SubmitButton className="btn btn-ghost">
                <Icon name="refresh" /> Update
              </SubmitButton>
            </form>

            {r.status !== "APPROVED" ? (
              <Empty icon="lock" title="Not bookable yet">This listing is awaiting approval.</Empty>
            ) : !r.acceptingBookings ? (
              <Empty icon="pause" title="Online bookings are paused">
                {r.pauseNote ?? "The restaurant has paused online reservations for now."} You can still join the virtual queue or try a similar
                place below.
              </Empty>
            ) : party > largest ? (
              <Empty icon="users" title={`Largest table seats ${largest}`}>
                For bigger groups, use <Link href="/groups">group dining</Link> or call the restaurant.
              </Empty>
            ) : slots.length === 0 ? (
              <Empty icon="clock" title="No more slots on this date">
                Bookings for {date === today ? "today" : "this date"} have closed. Try another date.
              </Empty>
            ) : (
              <BookingWidget
                restaurantId={r.id}
                date={date}
                party={party}
                slots={widgetSlots}
                tables={floorTables}
                interior={interior.doc}
                canBook={isCustomer && bookable}
                loginHref={loginHref}
                cancelCutoffMin={r.cancelCutoffMin}
                depositPerGuest={r.depositPerGuest}
                initialTime={wantedTime || undefined}
              />
            )}
            {freeSlots.length === 0 && slots.length > 0 ? (
              <Alert tone="warn">Every table for {party} is booked on this date. Join the queue to be offered a table if someone cancels.</Alert>
            ) : null}
          </section>

          {/* Alternatives */}
          {alternatives.length > 0 ? (
            <section aria-labelledby="alts-title">
              <div className="section-head">
                <h2 id="alts-title">Similar places with a free table</h2>
                <p>Matched on cuisine, area and price, each with a real free table for {party} near your time.</p>
              </div>
              <div className="grid-auto">
                {alternatives.map((a) => (
                  <RestaurantCard
                    key={a.restaurant.id}
                    r={a.restaurant}
                    party={party}
                    showFavorite={false}
                    nextSlot={`${fmtTime(a.slot.startAt)} (table ${a.slot.tableLabel})`}
                    reasons={[`${a.similarity}% similar to ${r.name}`]}
                  />
                ))}
              </div>
            </section>
          ) : null}

          {/* Recommended dishes */}
          {dishRecs.length > 0 ? (
            <section className="card" id="for-you" style={{ scrollMarginTop: 130 }}>
              <div className="section-title">
                <h2 className="row-tight">

                  {isCustomer && hasPrefs(prefs) ? "Recommended for you" : "Diners' favourites"}
                </h2>
                <small>From real SmartDine orders{isCustomer && hasPrefs(prefs) ? " + your diet settings" : ""}</small>
              </div>
              <div className="grid-3">
                {dishRecs.map((d) => (
                  <div key={d.dish.id} className="rec-dish">
                    <div className="row-between" style={{ alignItems: "flex-start" }}>
                      <strong className="row-tight">
                        <DietMark diet={d.dish.dietType} /> {d.dish.name}
                      </strong>
                      <span className="price" style={{ fontWeight: 600 }}>
                        {inr(d.dish.price)}
                      </span>
                    </div>
                    {d.reasons.map((x) => (
                      <span key={x} className="why row-tight">
                        <Icon name="check" width={13} height={13} /> {x}
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {/* Menu */}
          <section className="card" id="menu" style={{ scrollMarginTop: 130 }}>
            <div className="section-title">
              <h2 className="row-tight">
                <Icon name="book" width={18} height={18} style={{ color: "var(--ink-2)" }} /> Menu
              </h2>
              {user && hasPrefs(prefs) ? (
                <small>Flags use your saved preferences</small>
              ) : isCustomer ? (
                <small>
                  <Link href="/profile">Set preferences</Link> for personal flags
                </small>
              ) : null}
            </div>
            {visibleSections.length > 1 ? (
              <nav className="menu-nav" aria-label="Menu sections" style={{ marginBottom: 14 }}>
                {visibleSections.map((s) => (
                  <a key={s.id} href={`#menu-${s.id}`} className="chip-link">
                    {s.name} <span className="muted">{s.items.length}</span>
                  </a>
                ))}
              </nav>
            ) : null}
            {prefs.allergies.length > 0 ? <AllergyCaveat /> : null}
            {visibleSections.length === 0 ? <Empty icon="book" title="Menu coming soon" /> : null}
            {visibleSections.map((section) => (
              <div key={section.id} id={`menu-${section.id}`} style={{ marginTop: 18, scrollMarginTop: 130 }}>
                <h3 style={{ fontFamily: "var(--serif)", fontSize: "1.15rem", borderBottom: "1px solid var(--line)", paddingBottom: 8 }}>{section.name}</h3>
                {section.items.map((m) => {
                  const s = assessDish(toDish(m), prefs);
                  const fitsPlan = plan?.fits.some((d) => d.id === m.id);
                  return (
                    <div key={m.id} className="dish" style={!m.available ? { opacity: 0.55 } : undefined}>
                      <div>
                        <div className="name">
                          <DietMark diet={m.dietType} /> {m.name}
                          {!m.available ? <span className="badge">sold out today</span> : null}
                          {user && hasPrefs(prefs) && m.available ? (
                            s.status === "SUITABLE" ? (
                              <span className="badge badge-green">
                                <Icon name="check" /> Suits you
                              </span>
                            ) : (
                              <span className={`badge ${s.status === "UNSUITABLE" ? "badge-red" : "badge-amber"}`} title={s.reasons.join("; ")}>
                                {s.reasons[0]}
                              </span>
                            )
                          ) : null}
                          {fitsPlan ? <span className="badge badge-blue">Fits {plan!.minutes} min</span> : null}
                        </div>
                        {m.description ? <div className="desc">{m.description}</div> : null}
                        <div className="row-tight" style={{ marginTop: 6 }}>
                          {m.spiceLevel > 0 ? (
                            <span className="badge">
                              <Icon name="flame" /> {SPICE_LABELS[m.spiceLevel]}
                            </span>
                          ) : null}
                          <span className="badge">
                            <Icon name="timer" /> ~{m.prepMinutes} min
                          </span>
                          {s.dataMissing ? (
                            <span className="badge badge-amber">Allergen data not provided</span>
                          ) : (
                            m.ingredients
                              .filter((i) => i.allergenTag)
                              .map((i) => (
                                <span key={i.id} className="badge">
                                  Contains {ALLERGEN_LABELS[i.allergenTag!] ?? i.allergenTag}
                                </span>
                              ))
                          )}
                        </div>
                        {m.customizations ? <div className="desc">Options: {m.customizations}</div> : null}
                      </div>
                      <div className="price">{inr(m.price)}</div>
                    </div>
                  );
                })}
              </div>
            ))}
          </section>

          {/* Crowd */}
          <section className="card" id="busy" style={{ scrollMarginTop: 130 }}>
            <div className="section-title">
              <h2 className="row-tight">
                <Icon name="chart" width={18} height={18} style={{ color: "var(--ink-2)" }} /> Busy times
              </h2>
              <small>{new Date(`${date}T12:00`).toLocaleDateString("en-IN", { weekday: "long" })}s</small>
            </div>
            {forecast.every((f) => f.level === "UNKNOWN") ? (
              <Empty icon="chart" title="Not enough history yet" />
            ) : (
              <>
                <p className="muted" style={{ fontSize: "0.88rem" }}>
                  <Estimate basis={`historical average for this weekday and hour${synthetic ? " · labelled synthetic demo data" : ""}`}>
                    {peak ? `Usually busiest around ${fmtHM(`${String(peak.hour).padStart(2, "0")}:00`)}` : "Typical guests per hour"}
                  </Estimate>
                </p>
                <BarChart
                  ariaLabel="Expected guests by hour"
                  valueLabel="Expected guests"
                  data={forecast.map((f) => ({
                    label: fmtHM(`${String(f.hour).padStart(2, "0")}:00`).replace(":00", "").replace(" ", ""),
                    detail: `${fmtHM(`${String(f.hour).padStart(2, "0")}:00`)} · ${f.level.toLowerCase()} · ${f.confidence.toLowerCase()} confidence (${f.samples} samples)${coversByHour.get(f.hour) ? ` · ${coversByHour.get(f.hour)} covers already booked` : ""}`,
                    value: f.expectedGuests ?? 0,
                  }))}
                  reference={seats ? { label: "Seats", value: seats } : undefined}
                  highlightIndex={peak ? forecast.findIndex((f) => f.hour === peak.hour) : undefined}
                  height={200}
                />
                {quiet.length ? (
                  <p className="hint">
                    Quietest with good confidence: {quiet.slice(0, 4).map((h) => fmtHM(`${String(h).padStart(2, "0")}:00`)).join(", ")}.
                  </p>
                ) : null}
                {evaluation.mae != null ? (
                  <p className="hint">
                    Accuracy check on the last 14 days: off by {evaluation.mae} guests per hour on average ({evaluation.tested} hours tested). Demo metric only.
                  </p>
                ) : null}
              </>
            )}
          </section>

          {/* Reviews */}
          <section className="card" id="reviews" style={{ scrollMarginTop: 130 }}>
            <div className="section-title">
              <h2 className="row-tight">
                <Icon name="star" width={18} height={18} style={{ color: "var(--brass)" }} /> Reviews
              </h2>
            </div>
            {r.ratingCount > 0 ? (
              <div className="row" style={{ gap: 28, marginBottom: 16, alignItems: "center" }}>
                <div>
                  <div style={{ fontSize: "2.6rem", fontWeight: 600, lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>{r.rating.toFixed(1)}</div>
                  <Stars value={r.rating} />
                  <small style={{ display: "block" }}>{r.ratingCount} ratings</small>
                </div>
                {r.reviews.length > 0 ? (
                  <div className="grow" style={{ minWidth: 200, display: "grid", gap: 4 }}>
                    {ratingDist.map((d) => (
                      <div key={d.n} className="bar-row" style={{ gridTemplateColumns: "28px 1fr 26px" }}>
                        <span>{d.n}★</span>
                        <div className="bar-track">
                          <div className="bar-fill" style={{ width: `${(d.count / r.reviews.length) * 100}%`, background: "var(--brass)" }} />
                        </div>
                        <span>{d.count}</span>
                      </div>
                    ))}
                    <small>Distribution of the {r.reviews.length} most recent written reviews</small>
                  </div>
                ) : null}
              </div>
            ) : null}
            {r.reviews.length === 0 ? (
              <Empty icon="message" title="No written reviews yet">Diners can review after a completed visit.</Empty>
            ) : (
              <ul className="list">
                {r.reviews.map((rv) => (
                  <li key={rv.id}>
                    <div className="row-between">
                      <div className="row-tight">
                        <span className="avatar">{initials(rv.customer.name)}</span>
                        <div>
                          <strong style={{ fontSize: "0.92rem" }}>{rv.customer.name}</strong>
                          <small style={{ display: "block" }}>{timeAgo(rv.createdAt)}</small>
                        </div>
                      </div>
                      <Stars value={rv.rating} />
                    </div>
                    {rv.comment ? <p style={{ margin: "8px 0 0" }}>{rv.comment}</p> : null}
                    {rv.reply ? (
                      <div className="card-flat" style={{ marginTop: 10, fontSize: "0.9rem" }}>
                        <strong>Reply from {r.name}</strong>
                        {rv.repliedAt ? <small> · {timeAgo(rv.repliedAt)}</small> : null}
                        <p style={{ margin: "4px 0 0" }}>{rv.reply}</p>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {isCustomer && completedVisit ? (
              <form action={reviewAction} className="card-flat stack-sm" style={{ marginTop: 16 }}>
                <input type="hidden" name="restaurantId" value={r.id} />
                <strong>{myReview ? "Update your review" : "Rate your visit"}</strong>
                <div className="chips" role="radiogroup" aria-label="Your rating">
                  {[5, 4, 3, 2, 1].map((n) => (
                    <label key={n} className="chip-check">
                      <input type="radio" name="rating" value={n} defaultChecked={(myReview?.rating ?? 5) === n} required /> {n} ★
                    </label>
                  ))}
                </div>
                <textarea name="comment" maxLength={500} placeholder="What stood out?" aria-label="Review comment" defaultValue={myReview?.comment ?? ""} />
                <SubmitButton className="btn btn-gold btn-sm" style={{ justifySelf: "start" }}>
                  {myReview ? "Update review" : "Post review"}
                </SubmitButton>
              </form>
            ) : null}
          </section>
        </div>

        <aside className="stack">
          {/* Wait + queue */}
          <section className="card">
            <h2 className="row-tight">
              <Icon name="hourglass" width={18} height={18} style={{ color: "var(--ink-2)" }} /> Walk in now?
            </h2>
            {!openNow ? (
              <p className="muted" style={{ margin: 0 }}>
                Closed for seating right now. Open {fmtHM(r.openTime)} – {fmtHM(r.closeTime)}.
              </p>
            ) : walkInWait != null ? (
              <div className="stack-sm">
                <div className="kpi">{walkInWait === 0 ? "Table free now" : `~${walkInWait} min`}</div>
                <Estimate basis="from current bookings: next table that fits your party">
                  {walkIn ? `table for ${party} from ${fmtTime(walkIn.at)}` : ""}
                </Estimate>
              </div>
            ) : (
              <p style={{ margin: 0 }}>No table for {party} frees up before last seating today.</p>
            )}
            {staffFresh ? (
              <p style={{ marginTop: 10 }}>
                <Estimate basis="walk-in wait entered by staff" updatedAt={r.walkInWaitAt}>
                  {r.walkInWaitMin} min at the door
                </Estimate>
              </p>
            ) : null}
            <hr />
            <div className="row-between">
              <strong>Virtual queue</strong>
              <span className="badge">
                {queueCount} {queueCount === 1 ? "party" : "parties"} waiting
              </span>
            </div>
            <p style={{ margin: "6px 0 10px" }}>
              <Estimate basis="rule-based: queue position and fitting tables">~{ruleBasedWait(queueCount + 1, compatibleTables, r.diningMinutes)} min for {party}</Estimate>
            </p>
            {isCustomer && r.status === "APPROVED" ? (
              <form action={joinQueueAction} className="stack-sm">
                <input type="hidden" name="restaurantId" value={r.id} />
                <input type="hidden" name="partySize" value={party} />
                <input type="hidden" name="date" value={date} />
                <div className="field" style={{ margin: 0 }}>
                  <label htmlFor="preferredTime">Preferred time (optional)</label>
                  <input id="preferredTime" name="preferredTime" type="time" />
                  <p className="hint">If a booking near this time is cancelled, you get a time-limited offer.</p>
                </div>
                <SubmitButton className="btn btn-block">
                  <Icon name="users" /> Join queue for {party}
                </SubmitButton>
              </form>
            ) : !user ? (
              <ButtonLink href={loginHref!} className="btn btn-ghost btn-block">
                Sign in to join the queue
              </ButtonLink>
            ) : null}
          </section>

          {/* Info */}
          <section className="card" id="info" style={{ scrollMarginTop: 130 }}>
            <h2>Good to know</h2>
            {r.photos.length > 1 ? (
              <ul className="vf-photos" style={{ marginBottom: 20 }}>
                {r.photos.map((p, i) => (
                  <li key={p.id}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.url} alt={`${r.name}, photo ${i + 1}`} loading="lazy" />
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="info-grid">
              <div className="info-tile">
                <Icon name="clock" />
                <div>
                  <strong>
                    {fmtHM(r.openTime)} – {fmtHM(r.closeTime)}
                  </strong>
                  <small>Opening hours</small>
                </div>
              </div>
              <div className="info-tile">
                <Icon name="wallet" />
                <div>
                  <strong>~{inr(r.avgCostPerPerson)}</strong>
                  <small>per person (restaurant-declared)</small>
                </div>
              </div>
              <div className="info-tile">
                <Icon name="timer" />
                <div>
                  <strong>{r.diningMinutes} min</strong>
                  <small>table time per booking</small>
                </div>
              </div>
              <div className="info-tile">
                <Icon name="shield" />
                <div>
                  <strong>Up to {r.cancelCutoffMin} min before</strong>
                  <small>free cancellation</small>
                </div>
              </div>
            </div>
            <p className="row-tight" style={{ marginTop: 14, marginBottom: 0 }}>
              <Icon name="pin" width={16} height={16} style={{ color: "var(--ink-2)" }} /> {fullAddress(r)}
              {r.status === "APPROVED" ? <Link href={`/map?r=${r.id}`}>View on map</Link> : null}
            </p>
            {isVerified(r) ? (
              <p className="hint">SmartDine Verified means our team checked the business details this restaurant gave us. It is not a government certification or a guarantee of food quality or safety.</p>
            ) : null}
            <p className="hint">
              Taxes {Math.round(r.taxRate * 100)}%{r.serviceRate ? ` · service charge ${Math.round(r.serviceRate * 100)}%` : " · no service charge"}.
            </p>
          </section>

          {/* Time planner */}
          <section className="card" id="planner">
            <h2 className="row-tight">
              <Icon name="timer" width={18} height={18} style={{ color: "var(--ink-2)" }} /> Short on time?
            </h2>
            <form method="get" className="row" action={`/restaurants/${r.id}#planner`}>
              <input type="hidden" name="date" value={date} />
              <input type="hidden" name="party" value={party} />
              <label htmlFor="plan" className="sr-only">
                Time available
              </label>
              <select id="plan" name="plan" defaultValue={planMinutes ? String(planMinutes) : "45"} style={{ width: "auto", flex: 1 }}>
                <option value="15">I have 15 minutes</option>
                <option value="30">I have 30 minutes</option>
                <option value="45">I have 45 minutes</option>
                <option value="60">I have 1 hour</option>
                <option value="90">I have 90+ minutes</option>
              </select>
              <SubmitButton className="btn btn-ghost btn-sm">
                Show what fits
              </SubmitButton>
            </form>
            {plan ? (
              <div className="stack-sm" style={{ marginTop: 12 }}>
                {plan.suggestedCombo.length > 0 ? (
                  <div className="card-flat">
                    <strong>Quick combo:</strong> {plan.suggestedCombo.map((d) => d.name).join(" + ")}
                    <div>
                      <Estimate basis="restaurant prep times + typical eating time">~{plan.comboMinutes} min at the table</Estimate>
                    </div>
                  </div>
                ) : (
                  <Alert tone="warn">No main course can be prepared and eaten within {plan.minutes} minutes. Consider pre-ordering.</Alert>
                )}
                <small>
                  {plan.fits.length} dishes fit on their own; {plan.tooSlow.length} need more time. Fitting dishes are tagged in the menu.
                </small>
              </div>
            ) : null}
          </section>

          {/* Deals */}
          {liveDeals.length > 0 ? (
            <section className="card">
              <h2 className="row-tight">
                <Icon name="tag" width={18} height={18} style={{ color: "var(--ink-2)" }} /> Surplus deals today
              </h2>
              <ul className="list">
                {liveDeals.map((d) => (
                  <li key={d.id}>
                    <div className="row-between">
                      <strong>{d.title}</strong>
                      <span>
                        <strong>{inr(d.dealPrice)}</strong> <s className="muted">{inr(d.originalPrice)}</s>
                      </span>
                    </div>
                    <small>
                      {d.quantity - d.claimed} left · pickup {fmtTime(d.pickupStart)}–{fmtTime(d.pickupEnd)}
                    </small>
                  </li>
                ))}
              </ul>
              <ButtonLink href="/deals" className="btn btn-ghost btn-sm" style={{ marginTop: 10 }}>
                Claim on deals page
              </ButtonLink>
            </section>
          ) : null}

          {user ? (
            <details className="card-flat">
              <summary>Report incorrect information</summary>
              <form action={reportAction} className="stack-sm" style={{ marginTop: 8 }}>
                <input type="hidden" name="restaurantId" value={r.id} />
                <textarea name="message" required minLength={5} maxLength={500} aria-label="Describe the issue" placeholder="Wrong hours, closed permanently, menu out of date…" />
                <SubmitButton className="btn btn-ghost btn-sm">
                  Send to admin
                </SubmitButton>
              </form>
            </details>
          ) : null}
          <p className="hint">Last updated {fmtDateTime(r.updatedAt)}</p>
        </aside>
      </div>
      {bookable ? <StickyBookBar name={r.name} priceLabel={`~${inr(r.avgCostPerPerson)} per person · ${r.area}`} /> : null}
    </div>
  );
}
