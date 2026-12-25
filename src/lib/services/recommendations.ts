import type { Restaurant, User } from "@prisma/client";
import { prisma } from "../db";
import { isEligible } from "../logic/allergens";
import { buildTasteProfile, rankRestaurants, recommendDishes, similarity, type DishRec, type TasteSignal } from "../logic/recommend";
import { addMinutes, toDateInput } from "../logic/time";
import { daySlots, findSlotNear } from "./reservations";
import { hasPrefs, prefsOf, toDish } from "./menu";
import type { CandidateSlot } from "../logic/autopilot";

export interface RecommendedRestaurant {
  restaurant: Restaurant;
  score: number;
  reasons: string[];
  openSlots: number;
  favorite: boolean;
  /** True only when the score draws on this diner's own history or diet settings; show a match % only then. */
  personalised: boolean;
}

const RECENT_DAYS = 30;

/** Booking counts per restaurant in the last 30 days (excluding cancellations). */
export async function recentBookingCounts(): Promise<Map<string, number>> {
  const since = new Date(Date.now() - RECENT_DAYS * 86_400_000);
  const rows = await prisma.reservation.groupBy({
    by: ["restaurantId"],
    where: { createdAt: { gte: since }, status: { notIn: ["CANCELLED"] } },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.restaurantId, r._count._all]));
}

/** The diner's taste history: visits, favourites and reviews, each a weighted signal. */
async function tasteSignals(userId: string): Promise<{ signals: TasteSignal[]; visited: Set<string> }> {
  const [visits, favorites, reviews] = await Promise.all([
    prisma.reservation.findMany({
      where: { customerId: userId, status: { in: ["COMPLETED", "SEATED", "CHECKED_IN", "CONFIRMED"] } },
      select: { restaurantId: true, status: true, restaurant: { select: { cuisines: true, avgCostPerPerson: true } } },
      take: 100,
      orderBy: { startAt: "desc" },
    }),
    prisma.favorite.findMany({ where: { userId }, select: { restaurant: { select: { cuisines: true, avgCostPerPerson: true } } } }),
    prisma.review.findMany({ where: { customerId: userId }, select: { rating: true, restaurant: { select: { cuisines: true, avgCostPerPerson: true } } } }),
  ]);
  const signals: TasteSignal[] = [
    ...visits.map((v) => ({ cuisines: v.restaurant.cuisines, avgCost: v.restaurant.avgCostPerPerson, weight: v.status === "COMPLETED" ? 1 : 0.6 })),
    ...favorites.map((f) => ({ cuisines: f.restaurant.cuisines, avgCost: f.restaurant.avgCostPerPerson, weight: 1.5 })),
    // 5 stars = +1, 3 stars = 0, 1 star = -1
    ...reviews.map((r) => ({ cuisines: r.restaurant.cuisines, avgCost: r.restaurant.avgCostPerPerson, weight: (r.rating - 3) / 2 })),
  ];
  return { signals, visited: new Set(visits.filter((v) => v.status === "COMPLETED").map((v) => v.restaurantId)) };
}

/**
 * Ranked restaurant recommendations for a user (or popular picks for guests). Uses the
 * transparent scoring in logic/recommend.ts over live data: history, menus, bookings, ratings.
 */
export async function recommendRestaurants(user: User | null, opts: { limit?: number; party?: number } = {}): Promise<RecommendedRestaurant[]> {
  const party = opts.party ?? 2;
  const prefs = prefsOf(user);
  const [restaurants, counts, taste, favorites] = await Promise.all([
    prisma.restaurant.findMany({
      where: { status: "APPROVED" },
      include: { tables: true, menuItems: { include: { ingredients: true } } },
    }),
    recentBookingCounts(),
    user ? tasteSignals(user.id) : Promise.resolve({ signals: [] as TasteSignal[], visited: new Set<string>() }),
    user ? prisma.favorite.findMany({ where: { userId: user.id }, select: { restaurantId: true } }) : Promise.resolve([]),
  ]);
  const today = toDateInput(new Date());
  const slots = await Promise.all(restaurants.map((r) => (r.acceptingBookings ? daySlots(r, today, party) : Promise.resolve([]))));
  const profile = buildTasteProfile(taste.signals);
  const ranked = rankRestaurants(
    restaurants.map((r, i) => {
      const dishes = r.menuItems.map(toDish).filter((d) => d.available);
      return {
        id: r.id,
        cuisines: r.cuisines,
        avgCostPerPerson: r.avgCostPerPerson,
        rating: r.rating,
        ratingCount: r.ratingCount,
        recentBookings: counts.get(r.id) ?? 0,
        dietFit: dishes.length ? dishes.filter((d) => isEligible(d, prefs)).length / dishes.length : 0,
        openSlots: slots[i].filter((s) => s.table).length,
        visited: taste.visited.has(r.id),
      };
    }),
    profile,
    { personal: Boolean(user), hasDietPrefs: hasPrefs(prefs) },
  );
  const personalised = Boolean(user) && (profile.signals > 0 || hasPrefs(prefs));
  const favSet = new Set(favorites.map((f) => f.restaurantId));
  const byId = new Map(restaurants.map((r, i) => [r.id, { r, open: slots[i].filter((s) => s.table).length }]));
  return ranked.slice(0, opts.limit ?? 6).map((rec) => {
    const { r, open } = byId.get(rec.id)!;
    const { tables: _t, menuItems: _m, ...restaurant } = r;
    return { restaurant, score: rec.score, reasons: rec.reasons, openSlots: open, favorite: favSet.has(r.id), personalised };
  });
}

/** Dish suggestions for one restaurant, from real order history and the diner's settings. */
export async function recommendDishesFor(
  restaurantId: string,
  user: User | null,
  limit = 3,
  /** The restaurant's menu when the caller is loading it anyway, to save a second query. */
  menu?: Promise<Parameters<typeof toDish>[0][]>,
): Promise<DishRec[]> {
  const [items, counts, mine] = await Promise.all([
    menu ?? prisma.menuItem.findMany({ where: { restaurantId }, include: { ingredients: true } }),
    prisma.orderItem.groupBy({
      by: ["menuItemId"],
      where: { order: { restaurantId, status: { not: "CANCELLED" } } },
      _sum: { quantity: true },
    }),
    user
      ? prisma.orderItem.findMany({ where: { order: { customerId: user.id, restaurantId } }, select: { menuItemId: true }, distinct: ["menuItemId"] })
      : Promise.resolve([]),
  ]);
  const orderCounts = Object.fromEntries(counts.map((c) => [c.menuItemId, c._sum.quantity ?? 0]));
  return recommendDishes(items.map(toDish), prefsOf(user), orderCounts, new Set(mine.map((m) => m.menuItemId)), limit);
}

export interface Alternative {
  restaurant: Restaurant;
  slot: CandidateSlot;
  similarity: number;
}

/**
 * "No table? Try these instead": similar approved restaurants (cuisine, area, price) that have a
 * real free table for the party within 90 minutes of the requested time.
 */
export async function findAlternatives(base: Restaurant, startAt: Date, partySize: number, limit = 3): Promise<Alternative[]> {
  const others = await prisma.restaurant.findMany({
    where: { status: "APPROVED", acceptingBookings: true, id: { not: base.id } },
    include: { tables: true },
  });
  const ranked = others
    .map((r) => ({ r, sim: similarity(base, r) }))
    .sort((a, b) => b.sim - a.sim)
    .slice(0, 6);
  const from = startAt < new Date() ? new Date() : addMinutes(startAt, -30);
  const found = await Promise.all(ranked.map(async ({ r, sim }) => ({ r, sim, slot: await findSlotNear(r, from, partySize, 120) })));
  return found
    .filter((f): f is typeof f & { slot: CandidateSlot } => f.slot !== null)
    .slice(0, limit)
    .map(({ r, sim, slot }) => {
      const { tables: _t, ...restaurant } = r;
      return { restaurant, slot, similarity: Math.round(sim * 100) };
    });
}
