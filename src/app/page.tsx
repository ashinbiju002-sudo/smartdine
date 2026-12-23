import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { fmtTime, inr, sp, timeAgo } from "@/lib/format";
import { bayesianRating } from "@/lib/logic/recommend";
import { toDateInput } from "@/lib/logic/time";
import { PARTNER_IMAGE, PROMO_IMAGE, cuisineCutout, cuisineImage } from "@/lib/images";
import { OCCASION_PARTY } from "@/lib/hero-content";
import { recentBookingCounts, recommendRestaurants } from "@/lib/services/recommendations";
import { dealIsClaimable } from "@/lib/services/deals";
import { Icon } from "@/components/Icon";
import { RestaurantCard } from "@/components/RestaurantCard";
import { SmartDineHero } from "@/components/smartdine-hero";
import { HomeBanner } from "@/components/HomeBanner";
import { HeaderSearchReveal } from "@/components/HeaderSearchReveal";
import { Cover, Flash, Stars, initials } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function HomePage({ searchParams }: Props) {
  const params = await searchParams;
  const user = await getCurrentUser();
  // Admins only use the admin console; send them there instead of the diner homepage.
  if (user?.role === "ADMIN") redirect("/admin");
  const isCustomer = !user || user.role === "CUSTOMER";
  const now = new Date();

  const [restaurants, counts, recs, deals, reviews, favorites, bookings30] = await Promise.all([
    prisma.restaurant.findMany({
      where: { status: "APPROVED" },
      include: { tables: { where: { active: true }, select: { capacity: true } } },
    }),
    recentBookingCounts(),
    recommendRestaurants(user?.role === "CUSTOMER" ? user : null, { limit: 3 }),
    prisma.surplusDeal.findMany({
      where: { active: true, safetyConfirmed: true, expiresAt: { gt: now }, restaurant: { status: "APPROVED" } },
      include: { restaurant: true },
      orderBy: { expiresAt: "asc" },
      take: 6,
    }),
    prisma.review.findMany({
      where: { comment: { not: "" }, rating: { gte: 4 }, restaurant: { status: "APPROVED" } },
      include: { customer: { select: { name: true } }, restaurant: { select: { id: true, name: true } } },
      orderBy: { createdAt: "desc" },
      take: 3,
    }),
    user ? prisma.favorite.findMany({ where: { userId: user.id }, select: { restaurantId: true } }) : Promise.resolve([]),
    prisma.reservation.count({ where: { createdAt: { gte: new Date(now.getTime() - 30 * 86_400_000) }, status: { not: "CANCELLED" } } }),
  ]);
  const favSet = new Set(favorites.map((f) => f.restaurantId));
  const liveDeals = deals.filter((d) => dealIsClaimable(d)).slice(0, 3);

  // Cuisine tiles: only cuisines that actually have approved restaurants, most common first.
  const cuisineCounts = new Map<string, { label: string; count: number }>();
  for (const r of restaurants) {
    for (const c of r.cuisines.split(",").map((x) => x.trim()).filter(Boolean)) {
      const k = c.toLowerCase();
      cuisineCounts.set(k, { label: c, count: (cuisineCounts.get(k)?.count ?? 0) + 1 });
    }
  }
  const cuisines = [...cuisineCounts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  // Restaurants behind each hero occasion, counted the way its /restaurants link filters them
  // (party occasions count places with a big enough table; the link then checks today's free slots).
  const seats = (r: (typeof restaurants)[number], n: number) => r.tables.some((t) => t.capacity >= n);
  const occasionCounts: Record<string, number> = {
    all: restaurants.length,
    fine: restaurants.filter((r) => r.rating >= 4).length,
    family: restaurants.filter((r) => seats(r, OCCASION_PARTY.family)).length,
    cafe: restaurants.filter((r) => r.cuisines.toLowerCase().includes("cafe")).length,
    group: restaurants.filter((r) => seats(r, OCCASION_PARTY.group)).length,
  };

  // Featured = best smoothed rating, skipping places already shown as recommendations above.
  const recIds = new Set(recs.map((r) => r.restaurant.id));
  const byRating = [...restaurants].sort((a, b) => bayesianRating(b.rating, b.ratingCount) - bayesianRating(a.rating, a.ratingCount));
  const featured = [...byRating.filter((r) => !recIds.has(r.id)), ...byRating.filter((r) => recIds.has(r.id))].slice(0, 2);
  const trending = [...restaurants]
    .filter((r) => (counts.get(r.id) ?? 0) > 0)
    .sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0))
    .slice(0, 4);
  const avgRating = restaurants.filter((r) => r.ratingCount).reduce((s, r, _, arr) => s + r.rating / arr.length, 0);
  const defaultTime = `${String(Math.min(21, Math.max(12, now.getHours() + 1))).padStart(2, "0")}:00`;
  const personal = user?.role === "CUSTOMER";
  const areas = [...new Set(restaurants.map((r) => r.area))].sort((a, b) => a.localeCompare(b));

  return (
    <div className="stack-lg">
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />

      {/* Banner: terracotta carousel, with the booking search overlapping its lower edge */}
      <div>
        <HomeBanner />
        <div className="home-search" id="home-booking">
        <HeaderSearchReveal target="#home-booking" />
        <form action="/restaurants" method="get" className="search-panel" role="search" aria-label="Find a table">
          <div className="search-tabs">
            <span className="is-current" aria-current="true">
              Book a table
            </span>
            <Link href="/autopilot">Plan with Autopilot</Link>
          </div>
          <div className="search-grid">
            <div className="sf">
              <label htmlFor="hq">Restaurant or cuisine</label>
              <input id="hq" name="q" type="search" placeholder="Kerala, pizza, Malabar…" autoComplete="off" />
            </div>
            <div className="sf">
              <label htmlFor="harea">Location</label>
              <select id="harea" name="area" defaultValue="">
                <option value="">All Kochi</option>
                {areas.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>
            <div className="sf">
              <label htmlFor="hdate">Date</label>
              <input id="hdate" name="date" type="date" defaultValue={toDateInput(now)} min={toDateInput(now)} />
            </div>
            <div className="sf">
              <label htmlFor="htime">Time</label>
              <input id="htime" name="time" type="time" defaultValue={defaultTime} step={1800} />
            </div>
            <div className="sf">
              <label htmlFor="hparty">Guests</label>
              <select id="hparty" name="party" defaultValue="2">
                {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? "guest" : "guests"}
                  </option>
                ))}
              </select>
            </div>
            <SubmitButton className="btn btn-gold">
              <Icon name="search" /> Find tables
            </SubmitButton>
          </div>
        </form>
        </div>
      </div>

      {/* Cuisines */}
      <section aria-labelledby="cuisines-title">
        <div className="section-title">
          <div className="section-head" style={{ margin: 0 }}>
            <h2 id="cuisines-title">Popular cuisines</h2>
          </div>
          <Link href="/restaurants">
            All restaurants <Icon name="arrowRight" width={15} height={15} />
          </Link>
        </div>
        <div className="cuisine-rail" role="list">
          {cuisines.map((c) => {
            const cut = cuisineCutout(c.label);
            return (
              <Link key={c.label} role="listitem" href={`/restaurants?cuisine=${encodeURIComponent(c.label)}`} className="cuisine-chip">
                <span className="cuisine-plate" aria-hidden>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={cut ?? cuisineImage(c.label)} alt="" loading="lazy" className={cut ? undefined : "is-photo"} />
                </span>
                <strong>{c.label}</strong>
                <small>
                  {c.count} restaurant{c.count === 1 ? "" : "s"}
                </small>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Occasion table: pick an occasion or dishes, see matching restaurants */}
      <SmartDineHero
        occasionCounts={occasionCounts}
        cuisineCounts={Object.fromEntries([...cuisineCounts].map(([k, v]) => [k, v.count]))}
        stats={[
          { value: String(restaurants.length), label: "partner restaurants" },
          { value: String(bookings30), label: "bookings in the last 30 days" },
          { value: avgRating ? avgRating.toFixed(1) : "-", label: "average diner rating" },
        ]}
      />

      {/* Recommendations */}
      {isCustomer && recs.length > 0 ? (
        <section aria-labelledby="recs-title">
          <div className="section-title">
            <div className="section-head" style={{ margin: 0 }}>
              <h2 id="recs-title">{personal ? `Recommended for ${user!.name.split(" ")[0]}` : "Diners are booking these"}</h2>
              <p>
                {personal
                  ? "Ranked from your past visits, favourites and reviews, how much of each menu suits your diet settings, ratings and today's free tables."
                  : "Ranked by smoothed ratings, bookings in the last 30 days and tables free today. Sign in for picks based on your own taste."}
              </p>
            </div>
          </div>
          <div className="grid-3 reveal">
            {recs.map((rec, i) => (
              <RestaurantCard
                key={rec.restaurant.id}
                r={rec.restaurant}
                favorite={rec.favorite}
                openSlots={rec.openSlots}
                reasons={rec.reasons}
                match={personal && rec.personalised ? rec.score : undefined}
                showFavorite={isCustomer}
                eager={i === 0}
              />
            ))}
          </div>
        </section>
      ) : null}

      {/* Featured + trending */}
      <section className="split" aria-label="Featured and trending restaurants">
        <div>
          <div className="section-head">
            <h2>Top-rated tables in Kochi</h2>
            <p>Sorted by rating, adjusted for how many diners rated each place.</p>
          </div>
          <div className="grid-2">
            {featured.map((r) => (
              <RestaurantCard key={r.id} r={r} favorite={favSet.has(r.id)} showFavorite={isCustomer} />
            ))}
          </div>
        </div>
        <aside className="card">
          <div className="section-title">
            <h2 className="row-tight">
              <Icon name="trend" width={18} height={18} style={{ color: "var(--ink-2)" }} /> Trending this month
            </h2>
          </div>
          {trending.length === 0 ? (
            <p className="muted">No bookings recorded yet.</p>
          ) : (
            <ol className="list trending">
              {trending.map((r) => (
                <li key={r.id}>
                  <Link href={`/restaurants/${r.id}`} className="hcard hcard-flat">
                    <span className="thumb">
                      <Cover src={r.imageUrl} alt="" name={r.name} />
                    </span>
                    <span className="grow">
                      <strong style={{ display: "block" }}>{r.name}</strong>
                      <small>
                        {r.cuisines} · {r.area}
                      </small>
                      <small style={{ display: "block" }}>{counts.get(r.id)} bookings in 30 days</small>
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </aside>
      </section>

      {/* Autopilot promo */}
      <section className="promo" aria-labelledby="autopilot-title">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={PROMO_IMAGE} alt="" loading="lazy" />
        <div className="inner">
          <h2 id="autopilot-title">Autopilot plans the meal from your budget, party and time</h2>
          <p>
            Autopilot scores every restaurant on budget, free tables, wait, food preferences and ratings, then builds a
            meal that fits. Every score is shown with its reasons.
          </p>
          <Link href="/autopilot" className="btn btn-light">
            Plan my meal <Icon name="arrowRight" />
          </Link>
        </div>
      </section>

      {/* Offers */}
      <section aria-labelledby="offers-title">
        <div className="section-title">
          <div className="section-head" style={{ margin: 0 }}>
            <h2 id="offers-title">Surplus food deals, live now</h2>
            <p>Fresh food at a discount, with a pickup window. Restaurants confirm food safety before publishing.</p>
          </div>
          <Link href="/deals">
            All deals <Icon name="arrowRight" width={15} height={15} />
          </Link>
        </div>
        {liveDeals.length === 0 ? (
          <div className="empty empty-row">
            <Icon name="tag" />
            <span>
              <strong>No live deals right now</strong> Restaurants usually publish surplus in the late afternoon and evening
            </span>
          </div>
        ) : (
          <div className="grid-3">
            {liveDeals.map((d) => {
              const left = d.quantity - d.claimed;
              const off = Math.round((1 - d.dealPrice / d.originalPrice) * 100);
              return (
                <article key={d.id} className="card deal-card card-hover">
                  <div className="row-between">
                    <span className="badge badge-gold">
                      <Icon name="tag" /> {off}% off
                    </span>
                    <small>
                      Pickup {fmtTime(d.pickupStart)}–{fmtTime(d.pickupEnd)}
                    </small>
                  </div>
                  <h3 style={{ margin: 0 }}>{d.title}</h3>
                  <small>
                    {d.restaurant.name} · {d.restaurant.area}
                  </small>
                  <div className="price">
                    <strong>{inr(d.dealPrice)}</strong>
                    <s className="muted">{inr(d.originalPrice)}</s>
                  </div>
                  <div>
                    <div className="progress" aria-hidden>
                      <span style={{ width: `${(d.claimed / d.quantity) * 100}%` }} />
                    </div>
                    <small>
                      {left} of {d.quantity} portions left
                    </small>
                  </div>
                  <Link href="/deals" className="btn btn-ghost btn-sm">
                    Claim on deals page
                  </Link>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Reviews */}
      {reviews.length > 0 ? (
        <section aria-labelledby="reviews-title">
          <div className="section-head">
            <h2 id="reviews-title">Recent reviews</h2>
            <p>Only diners with a completed visit can review a restaurant.</p>
          </div>
          <div className="grid-3">
            {reviews.map((rv) => (
              <article key={rv.id} className="card review-card">
                <Stars value={rv.rating} />
                <blockquote>&ldquo;{rv.comment}&rdquo;</blockquote>
                <div className="who">
                  <span className="avatar">{initials(rv.customer.name)}</span>
                  <span>
                    <strong>{rv.customer.name}</strong>
                    <small style={{ display: "block" }}>
                      <Link href={`/restaurants/${rv.restaurant.id}#reviews`}>{rv.restaurant.name}</Link> · {timeAgo(rv.createdAt)}
                    </small>
                  </span>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {/* Features */}
      <section aria-label="More ways to dine" className="feature-band">
        <Link href="/groups" className="feature">
          <h3>Group dining</h3>
          <p>Share an invite code, collect everyone&apos;s order and split the bill equally or by item.</p>
        </Link>
        <Link href="/compare" className="feature">
          <h3>Compare side by side</h3>
          <p>Price, rating, free tables, wait and how much of each menu suits you, in one table.</p>
        </Link>
        <Link href="/assistant" className="feature">
          <h3>Ask the dining assistant</h3>
          <p>Menus, hours, free tables and deals, answered from SmartDine&apos;s current data.</p>
        </Link>
      </section>

      {/* Partner CTA */}
      {!user || user.role === "PARTNER" ? (
        <section className="promo" aria-labelledby="partner-title" style={{ minHeight: 220 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={PARTNER_IMAGE} alt="" loading="lazy" />
          <div className="inner">
            <h2 id="partner-title">For restaurants: fill tables, time the kitchen, see your peak hours</h2>
            <p>Reservations, floor plan, menu and pricing, pre-orders and analytics in one dashboard.</p>
            <Link href={user ? "/partner" : "/register/partner"} className="btn btn-light">
              {user ? "Open partner dashboard" : "List your restaurant"} <Icon name="arrowRight" />
            </Link>
          </div>
        </section>
      ) : null}
    </div>
  );
}
