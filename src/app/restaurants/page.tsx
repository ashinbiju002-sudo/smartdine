import Link from "next/link";
import { ButtonLink } from "@/components/ButtonLink";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { fmtTime, sp } from "@/lib/format";
import { dietAllows, splitList, type DietType } from "@/lib/logic/allergens";
import { bayesianRating } from "@/lib/logic/recommend";
import { combineDateTime, dayFromLink, toDateInput } from "@/lib/logic/time";
import { daySlots } from "@/lib/services/reservations";
import { recentBookingCounts } from "@/lib/services/recommendations";
import { searchRestaurants } from "@/lib/services/search";
import { Icon } from "@/components/Icon";
import { RestaurantCard } from "@/components/RestaurantCard";
import { Empty, Flash, PageHeader } from "@/components/ui";
import { featureFirst } from "@/lib/logic/plan";
import { FilterSheet } from "@/components/FilterSheet";
import { SubmitButton } from "@/components/SubmitButton";

export const metadata = { title: "Explore restaurants" };
const PAGE_SIZE = 9;

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const SORTS: Record<string, string> = {
  match: "Best match", // offered only with a search
  rating: "Top rated",
  popular: "Most booked",
  availability: "Most availability",
  price_low: "Price: low to high",
  price_high: "Price: high to low",
};

export default async function RestaurantsPage({ searchParams }: Props) {
  const params = await searchParams;
  const user = await getCurrentUser();
  const isCustomer = !user || user.role === "CUSTOMER";
  const q = (sp(params, "q") ?? "").trim().slice(0, 80);
  const cuisine = sp(params, "cuisine") ?? "";
  const area = sp(params, "area") ?? "";
  const maxCost = Number(sp(params, "maxCost") ?? "") || null;
  const minRating = Number(sp(params, "minRating") ?? "") || null;
  const diet = (sp(params, "diet") ?? (user?.role === "CUSTOMER" && user.dietType !== "ANY" ? user.dietType : "") ?? "") as DietType | "";
  const party = Math.max(1, Math.min(20, Number(sp(params, "party") ?? "2") || 2));
  const today = toDateInput(new Date());
  const date = dayFromLink(sp(params, "date"), today);
  const time = sp(params, "time") ?? "";
  const wanted = time ? combineDateTime(date, time) : null;
  const onlyAvailable = sp(params, "available") === "1";
  const defaultSort = q ? "match" : "rating";
  const sorts = Object.entries(SORTS).filter(([k]) => q || k !== "match");
  const sort = sorts.find(([k]) => k === sp(params, "sort"))?.[0] ?? defaultSort;
  const page = Math.max(1, Number(sp(params, "page") ?? "1") || 1);

  const matches = q ? await searchRestaurants(q) : null;
  const where: Prisma.RestaurantWhereInput = {
    status: "APPROVED",
    ...(matches ? { id: { in: [...matches.keys()] } } : {}),
    ...(cuisine ? { cuisines: { contains: cuisine, mode: "insensitive" } } : {}),
    ...(area ? { area } : {}),
    ...(maxCost ? { avgCostPerPerson: { lte: maxCost } } : {}),
    ...(minRating ? { rating: { gte: minRating } } : {}),
  };

  const [all, areas, cuisineSetting, counts, favorites] = await Promise.all([
    prisma.restaurant.findMany({
      where,
      include: { tables: true, menuItems: { where: { available: true }, select: { dietType: true } } },
    }),
    prisma.restaurant.findMany({ where: { status: "APPROVED" }, select: { area: true }, distinct: ["area"], orderBy: { area: "asc" } }),
    prisma.setting.findUnique({ where: { key: "cuisines" } }),
    recentBookingCounts(),
    user ? prisma.favorite.findMany({ where: { userId: user.id }, select: { restaurantId: true } }) : Promise.resolve([]),
  ]);
  const favSet = new Set(favorites.map((f) => f.restaurantId));
  const dietFiltered =
    diet && diet !== "ANY" ? all.filter((r) => r.menuItems.filter((m) => dietAllows(diet, m.dietType)).length >= 3) : all;

  // Availability is computed for every match (not just the page) so sorting/filtering by it is honest.
  const avail = await Promise.all(
    dietFiltered.map(async (r) => {
      const slots = r.acceptingBookings ? await daySlots(r, date, party) : [];
      const free = slots.filter((s) => s.table);
      const near = wanted
        ? free.find((s) => s.startAt.getTime() >= wanted.getTime() - 30 * 60_000 && s.startAt.getTime() <= wanted.getTime() + 90 * 60_000) ?? null
        : free[0] ?? null;
      return { id: r.id, open: free.length, near };
    }),
  );
  const availById = new Map(avail.map((a) => [a.id, a]));
  let list = onlyAvailable ? dietFiltered.filter((r) => (wanted ? availById.get(r.id)?.near : availById.get(r.id)?.open)) : dietFiltered;
  list = [...list].sort((a, b) => {
    switch (sort) {
      case "popular":
        return (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0);
      case "availability":
        return (availById.get(b.id)?.open ?? 0) - (availById.get(a.id)?.open ?? 0);
      case "price_low":
        return a.avgCostPerPerson - b.avgCostPerPerson;
      case "price_high":
        return b.avgCostPerPerson - a.avgCostPerPerson;
      default: {
        const relevance = sort === "match" ? (matches?.get(b.id) ?? 0) - (matches?.get(a.id) ?? 0) : 0;
        return relevance || bayesianRating(b.rating, b.ratingCount) - bayesianRating(a.rating, a.ratingCount);
      }
    }
  });
  // Paid places only in the default order, never when the diner searched or chose a sort. Labelled on the card.
  const { list: ordered, featured } = sort === "rating" && !sp(params, "sort") ? featureFirst(list) : { list, featured: new Set<string>() };
  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const shown = ordered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const cuisines = splitList(cuisineSetting?.value ?? "kerala, south indian, north indian, chinese, italian, seafood, cafe");

  const base: Record<string, string> = {
    q,
    cuisine,
    area,
    maxCost: maxCost ? String(maxCost) : "",
    minRating: minRating ? String(minRating) : "",
    diet,
    party: String(party),
    date: date !== today ? date : "",
    time,
    available: onlyAvailable ? "1" : "",
    sort: sort !== defaultSort ? sort : "",
  };
  const qs = (overrides: Record<string, string>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...base, ...overrides })) if (v) p.set(k, v);
    const s = p.toString();
    return `/restaurants${s ? `?${s}` : ""}`;
  };
  const activeFilters = [
    q && { k: "q", label: `“${q}”` },
    cuisine && { k: "cuisine", label: cuisine },
    area && { k: "area", label: area },
    maxCost && { k: "maxCost", label: `≤ ₹${maxCost} pp` },
    minRating && { k: "minRating", label: `${minRating}+ stars` },
    diet && { k: "diet", label: diet === "VEGAN" ? "Vegan options" : "Vegetarian options" },
    onlyAvailable && { k: "available", label: "Available only" },
  ].filter(Boolean) as { k: string; label: string }[];

  return (
    <div className="stack">
      <PageHeader
       
        title={cuisine ? `${cuisine} restaurants` : "Restaurants in Kochi"}
        subtitle={
          <>
            {list.length} {list.length === 1 ? "place" : "places"} · availability for {party} on {date === today ? "today" : new Date(`${date}T12:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}
            {wanted ? ` around ${fmtTime(wanted)}` : ""}, computed from current bookings.
          </>
        }
      />
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />

      <div className="split-rev filters">
        <aside>
          <FilterSheet active={activeFilters.length}>
          <form method="get" className="card stack-sm sticky-col filter-form" aria-label="Filters">
            <div className="row-between">
              <h2 className="row-tight" style={{ margin: 0 }}>
                <Icon name="filter" width={16} height={16} /> Filters
              </h2>
              {activeFilters.length ? (
                <Link href="/restaurants" style={{ fontSize: "0.85rem" }}>
                  Clear all
                </Link>
              ) : null}
            </div>
            <div className="field input-icon" style={{ marginTop: 10 }}>
              <Icon name="search" />
              <input name="q" type="search" defaultValue={q} placeholder="Name, dish, cuisine or area" aria-label="Search" />
            </div>
            <div className="field">
              <label htmlFor="date">Date</label>
              <input id="date" name="date" type="date" defaultValue={date} min={today} />
            </div>
            <div className="form-grid" style={{ gridTemplateColumns: "minmax(0, 1.2fr) minmax(0, 1fr)" }}>
              <div className="field">
                <label htmlFor="time">Time</label>
                <input id="time" name="time" type="time" defaultValue={time} step={1800} />
              </div>
              <div className="field">
                <label htmlFor="party">Guests</label>
                <input id="party" name="party" type="number" min={1} max={20} defaultValue={party} />
              </div>
            </div>
            <div className="field">
              <label htmlFor="cuisine">Cuisine</label>
              <select id="cuisine" name="cuisine" defaultValue={cuisine}>
                <option value="">Any cuisine</option>
                {cuisines.map((c) => (
                  <option key={c} value={c.replace(/\b\w/g, (x) => x.toUpperCase())}>
                    {c.replace(/\b\w/g, (x) => x.toUpperCase())}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="area">Area</label>
              <select id="area" name="area" defaultValue={area}>
                <option value="">Anywhere in Kochi</option>
                {areas.map((a) => (
                  <option key={a.area} value={a.area}>
                    {a.area}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
              <div className="field">
                <label htmlFor="maxCost">Max ₹ / person</label>
                <input id="maxCost" name="maxCost" type="number" min={0} step={50} defaultValue={maxCost ?? ""} placeholder="Any" />
              </div>
              <div className="field">
                <label htmlFor="minRating">Rating</label>
                <select id="minRating" name="minRating" defaultValue={minRating ? String(minRating) : ""}>
                  <option value="">Any</option>
                  <option value="4.5">4.5+</option>
                  <option value="4">4.0+</option>
                  <option value="3.5">3.5+</option>
                </select>
              </div>
            </div>
            <div className="field">
              <label htmlFor="diet">Dietary options</label>
              <select id="diet" name="diet" defaultValue={diet}>
                <option value="">No preference</option>
                <option value="VEGETARIAN">Good vegetarian choice (3+ dishes)</option>
                <option value="VEGAN">Good vegan choice (3+ dishes)</option>
              </select>
            </div>
            <label className="check">
              <input type="checkbox" name="available" value="1" defaultChecked={onlyAvailable} /> Only show places with a free table
              {wanted ? " near that time" : ""}
            </label>
            <input type="hidden" name="sort" value={sort !== defaultSort ? sort : ""} />
            <SubmitButton className="btn btn-block" style={{ marginTop: 6 }}>
              Show restaurants
            </SubmitButton>
          </form>
          </FilterSheet>
        </aside>

        <div className="stack">
          <div className="row-between">
            <div className="row-tight" aria-label="Active filters">
              {activeFilters.map((f) => (
                <Link key={f.k} className="chip-link" href={qs({ [f.k]: "", page: "" })} aria-label={`Remove filter ${f.label}`}>
                  {f.label} <Icon name="x" width={13} height={13} />
                </Link>
              ))}
            </div>
            <div className="row-tight sort-row" role="group" aria-label="Sort" style={{ fontSize: "0.86rem" }}>
              <span className="muted">Sort</span>
              {sorts.map(([k, label]) => (
                <Link key={k} className="chip-link" href={qs({ sort: k === defaultSort ? "" : k, page: "" })} aria-current={sort === k ? "true" : undefined} style={{ padding: "4px 11px", fontSize: "0.8rem" }}>
                  {label}
                </Link>
              ))}
            </div>
          </div>

          {sort === "rating" && shown.length > 1 ? (
            <small className="muted" style={{ marginTop: -8 }}>
              Top rated weighs each rating by how many diners gave it, so a 4.5 from hundreds of diners can rank above a 4.6 from a few.
              {featured.size ? " Featured places come first because they pay for SmartDine Pro." : ""}
            </small>
          ) : null}

          {shown.length === 0 ? (
            <Empty
              icon="search"
              title="No restaurants match"
              action={
                <ButtonLink href="/restaurants" className="btn btn-ghost btn-sm">
                  Clear filters
                </ButtonLink>
              }
            >
              Try another date or time, a larger budget, or remove a filter.
            </Empty>
          ) : (
            <form action="/compare" method="get" className="stack">
              <input type="hidden" name="party" value={party} />
              <div className="grid-auto reveal">
                {shown.map((r, i) => {
                  const a = availById.get(r.id);
                  const { tables: _t, menuItems: _m, ...rest } = r;
                  return (
                    <RestaurantCard
                      key={r.id}
                      r={rest}
                      favorite={favSet.has(r.id)}
                      showFavorite={isCustomer}
                      openSlots={a?.open ?? 0}
                      party={party}
                      nextSlot={a?.near ? fmtTime(a.near.startAt) : wanted ? "none near that time" : null}
                      compare
                      eager={i < 3}
                      featured={featured.has(r.id)}
                      query={{ date: date !== today ? date : "", time }}
                    />
                  );
                })}
              </div>
              <div className="row-between">
                <nav className="row" aria-label="Pagination">
                  {current > 1 ? (
                    <ButtonLink className="btn btn-ghost btn-sm" href={qs({ page: String(current - 1) })}>
                      <Icon name="chevronLeft" /> Previous
                    </ButtonLink>
                  ) : null}
                  <small>
                    Page {current} of {pages}
                  </small>
                  {current < pages ? (
                    <ButtonLink className="btn btn-ghost btn-sm" href={qs({ page: String(current + 1) })}>
                      Next <Icon name="chevronRight" />
                    </ButtonLink>
                  ) : null}
                </nav>
                <SubmitButton className="btn btn-gold btn-sm">
                  <Icon name="layers" /> Compare selected
                </SubmitButton>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
