import Link from "next/link";
import { Inter, Playfair_Display } from "next/font/google";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { fmtTime, inr, sp } from "@/lib/format";
import { cuisineImage } from "@/lib/images";
import { dealImpact, dealIsClaimable, MAX_PER_CUSTOMER } from "@/lib/services/deals";
import {
  activeFilterCount,
  AVAIL_LABELS,
  DISCOUNT_OPTIONS,
  discountPct,
  filterDeals,
  LAST_FEW,
  parseDealFilters,
  PICKUP_LABELS,
  portionsLeft,
  PRICE_OPTIONS,
  SORT_LABELS,
  type DealFilters,
} from "@/lib/logic/dealFilters";
import { dealAlertsAction } from "@/app/actions/customer";
import { DealCountdown } from "@/components/DealCountdown";
import { ReserveDeal } from "@/components/ReserveDeal";
import { Icon } from "@/components/Icon";
import { Cover, DietMark, Flash, RatingPill } from "@/components/ui";

const display = Playfair_Display({ subsets: ["latin"], weight: ["500", "600", "700"], style: ["normal", "italic"], variable: "--deal-serif", display: "swap" });
const body = Inter({ subsets: ["latin"], variable: "--deal-sans", display: "swap" });

export const metadata = { title: "Surplus food deals" };
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

type DealRow = Awaited<ReturnType<typeof loadDeals>>[number];

function loadDeals() {
  return prisma.surplusDeal.findMany({
    where: { active: true, safetyConfirmed: true, restaurant: { status: "APPROVED" }, expiresAt: { gt: new Date(Date.now() - 6 * 3600_000) } },
    include: { restaurant: { select: { id: true, name: true, area: true, cuisines: true, imageUrl: true, rating: true, ratingCount: true } } },
    orderBy: { expiresAt: "asc" },
  });
}

function dealPhoto(d: DealRow): string {
  return d.imageUrl || d.restaurant.imageUrl || cuisineImage(d.restaurant.cuisines.split(",")[0] ?? "");
}

function toQuery(f: DealFilters, overrides: Partial<Record<keyof DealFilters, string>> = {}): string {
  const base: Record<string, string> = {
    q: f.q,
    area: f.area,
    diet: f.diet,
    maxPrice: f.maxPrice ? String(f.maxPrice) : "",
    minOff: f.minOff ? String(f.minOff) : "",
    pickup: f.pickup,
    avail: f.avail,
    sort: f.sort !== "ending" ? f.sort : "",
  };
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...base, ...overrides })) if (v) p.set(k, v);
  const s = p.toString();
  return `/deals${s ? `?${s}` : ""}`;
}

function kgLabel(kg: number): string {
  return kg >= 10 ? `${Math.round(kg).toLocaleString("en-IN")} kg` : `${kg.toFixed(1)} kg`;
}

export default async function DealsPage({ searchParams }: Props) {
  const params = await searchParams;
  const filters = parseDealFilters((k) => sp(params, k));
  const now = new Date();
  const [user, deals, impact, areaRows] = await Promise.all([
    getCurrentUser(),
    loadDeals(),
    dealImpact(),
    prisma.restaurant.findMany({ where: { status: "APPROVED" }, select: { area: true }, distinct: ["area"], orderBy: { area: "asc" } }),
  ]);
  const live = deals.filter((d) => dealIsClaimable(d, now));
  const closed = deals
    .filter((d) => !dealIsClaimable(d, now))
    .sort((a, b) => b.expiresAt.getTime() - a.expiresAt.getTime())
    .slice(0, 8);
  const shown = filterDeals(live, filters, now);
  const filtering = activeFilterCount(filters) > 0;
  const back = toQuery(filters);
  const isCustomer = user?.role === "CUSTOMER";
  const myClaims = isCustomer
    ? await prisma.dealClaim.groupBy({ by: ["dealId"], where: { customerId: user.id, dealId: { in: deals.map((d) => d.id) }, status: { not: "CANCELLED" } }, _sum: { quantity: true } })
    : [];
  const allowedFor = (dealId: string) => MAX_PER_CUSTOMER - (myClaims.find((c) => c.dealId === dealId)?._sum.quantity ?? 0);
  const liveRestaurants = new Set(live.map((d) => d.restaurantId)).size;
  const bestOff = live.reduce((m, d) => Math.max(m, discountPct(d)), 0);
  const areas = areaRows.map((a) => a.area);

  const alertsControl = isCustomer ? (
    <form action={dealAlertsAction}>
      <input type="hidden" name="on" value={user.dealAlerts ? "0" : "1"} />
      <input type="hidden" name="back" value={back} />
      <button className={`btn ${user.dealAlerts ? "btn-ghost" : "btn-gold"}`} type="submit">
        <Icon name="bell" />
        {user.dealAlerts ? "Alerts on · turn off" : "Notify me"}
      </button>
    </form>
  ) : !user ? (
    <Link className="btn btn-gold" href="/login?next=%2Fdeals">
      <Icon name="bell" />
      Notify me
    </Link>
  ) : null;

  return (
    <div className={`deals-page ${display.variable} ${body.variable}`}>
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />

      {/* 1. Hero */}
      <section className="deal-hero" aria-labelledby="deal-hero-title">
        <div className="deal-hero-copy">
          <span className="deal-eyebrow">
            <Icon name="leaf" /> Smart surplus deals
          </span>
          <h1 id="deal-hero-title">
            Great Food. Better Prices. <em>Zero Waste.</em>
          </h1>
          <p className="deal-hero-lead">
            Kochi restaurants list today&rsquo;s freshly prepared, unsold dishes here at a discount. Reserve a portion, pick it
            up in the restaurant&rsquo;s window, and help keep good food out of the bin.
          </p>
          <div className="deal-hero-facts">
            <div>
              <strong>{live.length}</strong>
              <span>live deal{live.length === 1 ? "" : "s"}</span>
            </div>
            <div>
              <strong>{liveRestaurants}</strong>
              <span>restaurant{liveRestaurants === 1 ? "" : "s"} listing</span>
            </div>
            <div>
              <strong>{bestOff ? `${bestOff}%` : "—"}</strong>
              <span>best discount</span>
            </div>
          </div>
          <div className="deal-hero-eco">
            <Icon name="leaf" />
            {impact.meals > 0 ? (
              <span>
                <strong>{impact.meals.toLocaleString("en-IN")}</strong> meal{impact.meals === 1 ? "" : "s"} rescued by SmartDine diners so far
              </span>
            ) : (
              <span>Every portion reserved is one less wasted.</span>
            )}
          </div>
        </div>
        <div className="deal-hero-media">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/food-bowl.jpg" alt="A freshly packed takeaway bowl of grilled tofu, salad and vegetables" loading="eager" />
          <div className="deal-hero-badge">
            <Icon name="shield" />
            <span>
              <strong>Safety-confirmed</strong>
              <small>Every deal is checked by the restaurant</small>
            </span>
          </div>
        </div>
      </section>

      {/* 2. Search and filters */}
      <form className="deal-filters" action="/deals" method="get" role="search" aria-label="Filter deals">
        <div className="df-search">
          <Icon name="search" />
          <label htmlFor="df-q" className="sr-only">
            Search food or restaurants
          </label>
          <input id="df-q" type="search" name="q" defaultValue={filters.q} placeholder="Search food or restaurants" />
        </div>
        <div className="df-field">
          <label htmlFor="df-area">
            <Icon name="pin" /> Location
          </label>
          <select id="df-area" name="area" defaultValue={filters.area}>
            <option value="">All of Kochi</option>
            {areas.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>
        <div className="df-field">
          <label htmlFor="df-price">
            <Icon name="wallet" /> Price
          </label>
          <select id="df-price" name="maxPrice" defaultValue={filters.maxPrice ? String(filters.maxPrice) : ""}>
            <option value="">Any price</option>
            {PRICE_OPTIONS.map((p) => (
              <option key={p} value={p}>
                Up to {inr(p)}
              </option>
            ))}
          </select>
        </div>
        <div className="df-field">
          <label htmlFor="df-off">
            <Icon name="tag" /> Discount
          </label>
          <select id="df-off" name="minOff" defaultValue={filters.minOff ? String(filters.minOff) : ""}>
            <option value="">Any discount</option>
            {DISCOUNT_OPTIONS.map((p) => (
              <option key={p} value={p}>
                {p}% off or more
              </option>
            ))}
          </select>
        </div>
        <div className="df-field">
          <label htmlFor="df-pickup">
            <Icon name="clock" /> Pickup
          </label>
          <select id="df-pickup" name="pickup" defaultValue={filters.pickup}>
            <option value="">Any time today</option>
            {Object.entries(PICKUP_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <div className="df-field">
          <label htmlFor="df-avail">
            <Icon name="layers" /> Availability
          </label>
          <select id="df-avail" name="avail" defaultValue={filters.avail}>
            <option value="">All available deals</option>
            {Object.entries(AVAIL_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <fieldset className="df-diet">
          <legend className="sr-only">Diet</legend>
          {[
            ["", "All"],
            ["veg", "Veg"],
            ["nonveg", "Non-veg"],
          ].map(([v, label]) => (
            <label key={v} className="df-diet-opt">
              <input type="radio" name="diet" value={v} defaultChecked={filters.diet === v} />
              {v ? <DietMark diet={v === "veg" ? "VEGETARIAN" : "NON_VEG"} /> : null}
              {label}
            </label>
          ))}
        </fieldset>
        <div className="df-actions">
          <label htmlFor="df-sort" className="sr-only">
            Sort
          </label>
          <select id="df-sort" name="sort" defaultValue={filters.sort}>
            {Object.entries(SORT_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <button className="btn btn-gold" type="submit">
            <Icon name="filter" /> Apply
          </button>
          {filtering ? (
            <Link className="btn btn-ghost" href="/deals">
              Clear
            </Link>
          ) : null}
        </div>
      </form>

      {/* 3. Deal cards / 4. Empty state */}
      <section aria-labelledby="deals-title" className="deal-section">
        {live.length > 0 ? (
          <div className="deal-section-head">
            <div>
              <h2 id="deals-title">Available now</h2>
              <p>
                {filtering ? `${shown.length} of ${live.length}` : live.length} deal{(filtering ? shown.length : live.length) === 1 ? "" : "s"} ready to reserve
                {filters.sort !== "ending" ? ` · ${SORT_LABELS[filters.sort].toLowerCase()}` : " · ending soonest first"}
              </p>
            </div>
            {alertsControl}
          </div>
        ) : (
          <h2 id="deals-title" className="sr-only">
            Available deals
          </h2>
        )}

        {live.length === 0 ? (
          <div className="deal-empty">
            <svg className="deal-empty-art" viewBox="0 0 160 120" aria-hidden="true">
              <ellipse cx="80" cy="104" rx="58" ry="7" fill="var(--bg-deep)" />
              <path d="M28 62h104a52 40 0 0 1-104 0Z" fill="var(--ember-soft)" stroke="var(--ember)" strokeWidth="2.5" strokeLinejoin="round" />
              <path d="M22 62h116" stroke="var(--ink)" strokeWidth="2.5" strokeLinecap="round" />
              <path d="M62 48c-4-8 4-12 0-20M80 46c-4-8 4-12 0-20M98 48c-4-8 4-12 0-20" stroke="var(--brass)" strokeWidth="2.5" strokeLinecap="round" fill="none" />
              <path d="M118 30c10-2 16 4 16 14-10 2-17-4-16-14Z" fill="var(--green-soft)" stroke="var(--green)" strokeWidth="2" strokeLinejoin="round" />
            </svg>
            <h2>Fresh deals are on the way</h2>
            <p>
              Restaurants publish surplus food as their kitchens wind down, usually in the late afternoon and evening.
              {user?.role === "CUSTOMER" && user.dealAlerts
                ? " Your alerts are on: we'll notify you as soon as a new deal goes live."
                : " Turn on alerts and we'll notify you the moment a new deal goes live."}
            </p>
            <div className="deal-empty-actions">
              {alertsControl}
              <Link className="btn btn-ghost" href="/restaurants">
                <Icon name="compass" /> Explore restaurants
              </Link>
            </div>
          </div>
        ) : shown.length === 0 ? (
          <div className="deal-nomatch">
            <Icon name="search" />
            <div>
              <strong>No deals match these filters.</strong>
              <span>
                {live.length} deal{live.length === 1 ? " is" : "s are"} live right now.
              </span>
            </div>
            <Link className="btn btn-ghost btn-sm" href="/deals">
              Show all deals
            </Link>
          </div>
        ) : (
          <div className="deal-grid">
            {shown.map((d, i) => {
              const left = portionsLeft(d);
              const off = discountPct(d);
              const pickupOpen = d.pickupStart <= now;
              return (
                <article key={d.id} className="deal-card">
                  <div className="deal-media">
                    <Cover src={dealPhoto(d)} alt={d.title} name={d.title} eager={i < 3} />
                    <span className="deal-off">−{off}%</span>
                    {d.dietType ? (
                      <span className="deal-diet">
                        <DietMark diet={d.dietType} />
                        {d.dietType === "NON_VEG" ? "Non-veg" : d.dietType === "VEGAN" ? "Vegan" : "Veg"}
                      </span>
                    ) : null}
                    <DealCountdown expiresAt={d.expiresAt.toISOString()} className="deal-timer" />
                  </div>
                  <div className="deal-body">
                    <div className="deal-title-row">
                      <h3>{d.title}</h3>
                      <RatingPill rating={d.restaurant.rating} count={d.restaurant.ratingCount} />
                    </div>
                    <Link className="deal-rest" href={`/restaurants/${d.restaurant.id}`}>
                      <Icon name="store" /> {d.restaurant.name}
                      <span aria-hidden> · </span>
                      <span className="muted">{d.restaurant.area}</span>
                    </Link>
                    {d.description ? <p className="deal-desc">{d.description}</p> : null}

                    <div className="deal-price">
                      <strong>{inr(d.dealPrice)}</strong>
                      <s>{inr(d.originalPrice)}</s>
                      <span className="deal-save">Save {inr(d.originalPrice - d.dealPrice)}</span>
                    </div>

                    <ul className="deal-meta">
                      <li>
                        <Icon name="clock" />
                        <span>
                          {pickupOpen ? "Pickup open" : "Pickup"} · {fmtTime(d.pickupStart)} – {fmtTime(d.pickupEnd)}
                        </span>
                      </li>
                      <li className={left <= LAST_FEW ? "is-low" : ""}>
                        <Icon name="layers" />
                        <span>
                          {left <= LAST_FEW ? `Only ${left} left` : `${left} portions left`}
                          <span className="muted"> of {d.quantity}</span>
                        </span>
                      </li>
                    </ul>
                    <div className="deal-stock" aria-hidden>
                      <span style={{ width: `${Math.round((left / d.quantity) * 100)}%` }} />
                    </div>
                    <div className="deal-safe">
                      <Icon name="shield" /> Food safety confirmed by the restaurant
                    </div>

                    <div className="deal-cta">
                      {isCustomer && allowedFor(d.id) <= 0 ? (
                        <p className="deal-note">You have reserved the maximum of {MAX_PER_CUSTOMER} portions.</p>
                      ) : isCustomer ? (
                        <ReserveDeal dealId={d.id} left={left} max={allowedFor(d.id)} expiresAt={d.expiresAt.toISOString()} back={back} />
                      ) : !user ? (
                        <Link className="btn btn-gold btn-block" href={`/login?next=${encodeURIComponent(back)}`}>
                          <Icon name="lock" /> Sign in to reserve
                        </Link>
                      ) : (
                        <p className="deal-note">Reservations are for customer accounts.</p>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 5. Recently closed */}
      {closed.length > 0 ? (
        <section className="deal-closed" aria-labelledby="closed-title">
          <div className="deal-closed-head">
            <h2 id="closed-title">Recently closed</h2>
            <span>Missed these? Turn on alerts to hear about the next ones.</span>
          </div>
          <ul className="deal-closed-list">
            {closed.map((d) => {
              const soldOut = d.claimed >= d.quantity;
              return (
                <li key={d.id} className="deal-closed-item">
                  <div className="deal-closed-thumb">
                    <Cover src={dealPhoto(d)} alt="" name={d.title} />
                  </div>
                  <div className="deal-closed-info">
                    <strong>{d.title}</strong>
                    <span>{d.restaurant.name}</span>
                    <span className="deal-closed-price">
                      {inr(d.dealPrice)} <s>{inr(d.originalPrice)}</s>
                    </span>
                  </div>
                  <span className={`deal-closed-status ${soldOut ? "sold" : ""}`}>{soldOut ? "Sold out" : "Expired"}</span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {/* 6. Sustainability */}
      <section className="deal-impact" aria-labelledby="impact-title">
        <div className="deal-impact-intro">
          <span className="deal-eyebrow">
            <Icon name="leaf" /> Our impact
          </span>
          <h2 id="impact-title">Good food, kept on the table</h2>
          <p>Totals from every surplus portion reserved on SmartDine. Cancelled reservations are not counted.</p>
        </div>
        <div className="deal-impact-stats">
          <div className="deal-impact-stat">
            <span className="ic">
              <Icon name="utensils" />
            </span>
            <strong>{impact.meals.toLocaleString("en-IN")}</strong>
            <span>Meals rescued</span>
          </div>
          <div className="deal-impact-stat">
            <span className="ic">
              <Icon name="wallet" />
            </span>
            <strong>{inr(impact.saved)}</strong>
            <span>Saved by customers</span>
          </div>
          <div className="deal-impact-stat">
            <span className="ic">
              <Icon name="leaf" />
            </span>
            <strong>{impact.weighedPortions > 0 ? kgLabel(impact.kg) : "—"}</strong>
            <span>Food waste prevented</span>
            <small>
              {impact.weighedPortions === 0
                ? "Shown once restaurants declare portion weights"
                : impact.weighedPortions < impact.meals
                  ? `From ${impact.weighedPortions} of ${impact.meals} portions with a declared weight`
                  : "From restaurant-declared portion weights"}
            </small>
          </div>
        </div>
      </section>
    </div>
  );
}
