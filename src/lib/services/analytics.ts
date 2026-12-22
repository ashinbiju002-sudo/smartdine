// Partner and platform analytics computed from stored reservations and orders.
// Revenue = value of non-cancelled pre-orders placed through SmartDine (the platform does not
// see the restaurant's walk-in or POS takings); this is stated wherever revenue is shown.

import { prisma } from "../db";
import { bucketize, makeBuckets, pctChange, rate, weekdayHourMatrix, type Bucket, type Range } from "../logic/analytics";

const DAY = 86_400_000;
const LIVE_STATUSES = ["CONFIRMED", "CHECKED_IN", "SEATED", "COMPLETED"];

export const RANGE_WINDOW_DAYS: Record<Range, number> = { daily: 7, weekly: 28, monthly: 90 };

export function parseRange(v: string | undefined): Range {
  return v === "weekly" || v === "monthly" ? v : "daily";
}

export interface Kpi {
  value: number;
  previous: number;
  change: number | null;
}

function kpi(value: number, previous: number): Kpi {
  return { value, previous, change: pctChange(value, previous) };
}

export interface RestaurantAnalytics {
  range: Range;
  windowDays: number;
  revenue: Bucket[];
  covers: Bucket[];
  kpis: {
    revenue: Kpi;
    bookings: Kpi;
    covers: Kpi;
    avgSpendPerCover: Kpi;
    cancellationRate: Kpi;
    noShowRate: Kpi;
    repeatGuestRate: number;
  };
  heat: number[][]; // weekday (Mon=0) x hour, covers over the last 8 weeks
  byHour: number[]; // covers by hour of day, last 8 weeks
  topDishes: { name: string; quantity: number; revenue: number }[];
  sources: { source: string; count: number }[];
}

export async function restaurantAnalytics(restaurantId: string, range: Range, now = new Date()): Promise<RestaurantAnalytics> {
  const buckets = makeBuckets(range, now);
  const windowDays = RANGE_WINDOW_DAYS[range];
  const earliest = new Date(Math.min(buckets[0].start.getTime(), now.getTime() - 2 * windowDays * DAY, now.getTime() - 56 * DAY));

  const [reservations, orders, items] = await Promise.all([
    prisma.reservation.findMany({
      where: { restaurantId, startAt: { gte: earliest, lte: now } },
      select: { startAt: true, partySize: true, status: true, customerId: true, source: true },
    }),
    prisma.order.findMany({
      where: { restaurantId, status: { not: "CANCELLED" }, OR: [{ targetServeAt: { gte: earliest, lte: now } }, { targetServeAt: null, createdAt: { gte: earliest, lte: now } }] },
      select: { total: true, createdAt: true, targetServeAt: true },
    }),
    prisma.orderItem.groupBy({
      by: ["menuItemId"],
      where: { order: { restaurantId, status: { not: "CANCELLED" }, createdAt: { gte: new Date(now.getTime() - 30 * DAY) } } },
      _sum: { quantity: true },
    }),
  ]);

  const orderAt = (o: { createdAt: Date; targetServeAt: Date | null }) => o.targetServeAt ?? o.createdAt;
  const live = reservations.filter((r) => LIVE_STATUSES.includes(r.status));
  const revenue = bucketize(orders, buckets, orderAt, (o) => o.total);
  const covers = bucketize(live, buckets, (r) => r.startAt, (r) => r.partySize);

  const cur = { from: now.getTime() - windowDays * DAY, to: now.getTime() + 1 };
  const prev = { from: now.getTime() - 2 * windowDays * DAY, to: cur.from };
  const inW = (d: Date, w: { from: number; to: number }) => d.getTime() >= w.from && d.getTime() < w.to;
  const sumOrders = (w: typeof cur) => orders.filter((o) => inW(orderAt(o), w)).reduce((s, o) => s + o.total, 0);
  const resIn = (w: typeof cur) => reservations.filter((r) => inW(r.startAt, w));
  const coversIn = (w: typeof cur) => resIn(w).filter((r) => LIVE_STATUSES.includes(r.status)).reduce((s, r) => s + r.partySize, 0);
  const countStatus = (w: typeof cur, s: string) => resIn(w).filter((r) => r.status === s).length;

  const revC = sumOrders(cur);
  const revP = sumOrders(prev);
  const covC = coversIn(cur);
  const covP = coversIn(prev);
  const curRes = resIn(cur);
  const visitsByGuest = new Map<string, number>();
  for (const r of live) visitsByGuest.set(r.customerId, (visitsByGuest.get(r.customerId) ?? 0) + 1);
  const guests = [...visitsByGuest.values()];

  const last8w = live.filter((r) => r.startAt.getTime() >= now.getTime() - 56 * DAY);
  const heat = weekdayHourMatrix(last8w, (r) => r.startAt, (r) => r.partySize);
  const byHour = Array.from({ length: 24 }, (_, h) => heat.reduce((s, row) => s + row[h], 0));

  const menu = await prisma.menuItem.findMany({ where: { id: { in: items.map((i) => i.menuItemId) } }, select: { id: true, name: true, price: true } });
  const topDishes = items
    .map((i) => {
      const m = menu.find((x) => x.id === i.menuItemId);
      const q = i._sum.quantity ?? 0;
      return { name: m?.name ?? "Removed dish", quantity: q, revenue: q * (m?.price ?? 0) };
    })
    .sort((a, b) => b.quantity - a.quantity)
    .slice(0, 6);

  const sourceCounts = new Map<string, number>();
  for (const r of curRes) sourceCounts.set(r.source, (sourceCounts.get(r.source) ?? 0) + 1);

  return {
    range,
    windowDays,
    revenue,
    covers,
    kpis: {
      revenue: kpi(revC, revP),
      bookings: kpi(curRes.length, resIn(prev).length),
      covers: kpi(covC, covP),
      avgSpendPerCover: kpi(covC ? Math.round(revC / covC) : 0, covP ? Math.round(revP / covP) : 0),
      cancellationRate: kpi(rate(countStatus(cur, "CANCELLED"), curRes.length), rate(countStatus(prev, "CANCELLED"), resIn(prev).length)),
      noShowRate: kpi(rate(countStatus(cur, "NO_SHOW"), curRes.length), rate(countStatus(prev, "NO_SHOW"), resIn(prev).length)),
      repeatGuestRate: rate(guests.filter((n) => n > 1).length, guests.length),
    },
    heat,
    byHour,
    topDishes,
    sources: [...sourceCounts.entries()].map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count),
  };
}

export interface PlatformAnalytics {
  range: Range;
  windowDays: number;
  bookings: Bucket[];
  signups: Bucket[];
  gmv: Bucket[];
  kpis: { bookings: Kpi; gmv: Kpi; newUsers: Kpi; cancellationRate: Kpi };
  byRestaurant: { id: string; name: string; bookings: number; covers: number; gmv: number; cancelled: number }[];
  aiCalls: { ai: number; fallback: number };
}

export async function platformAnalytics(range: Range, now = new Date()): Promise<PlatformAnalytics> {
  const buckets = makeBuckets(range, now);
  const windowDays = RANGE_WINDOW_DAYS[range];
  const earliest = new Date(Math.min(buckets[0].start.getTime(), now.getTime() - 2 * windowDays * DAY));
  const [reservations, users, orders, ai, restaurants] = await Promise.all([
    prisma.reservation.findMany({
      where: { createdAt: { gte: earliest } },
      select: { createdAt: true, startAt: true, status: true, partySize: true, restaurantId: true },
    }),
    prisma.user.findMany({ where: { createdAt: { gte: earliest } }, select: { createdAt: true } }),
    prisma.order.findMany({ where: { createdAt: { gte: earliest }, status: { not: "CANCELLED" } }, select: { createdAt: true, total: true, restaurantId: true } }),
    prisma.aiInteraction.groupBy({ by: ["usedModel"], where: { createdAt: { gte: new Date(now.getTime() - windowDays * DAY) } }, _count: { _all: true } }),
    prisma.restaurant.findMany({ where: { status: "APPROVED" }, select: { id: true, name: true } }),
  ]);
  const cur = { from: now.getTime() - windowDays * DAY, to: now.getTime() + 1 };
  const prev = { from: now.getTime() - 2 * windowDays * DAY, to: cur.from };
  const inW = (d: Date, w: typeof cur) => d.getTime() >= w.from && d.getTime() < w.to;
  const resIn = (w: typeof cur) => reservations.filter((r) => inW(r.createdAt, w));
  const gmvIn = (w: typeof cur) => orders.filter((o) => inW(o.createdAt, w)).reduce((s, o) => s + o.total, 0);
  const cancelledRate = (w: typeof cur) => rate(resIn(w).filter((r) => r.status === "CANCELLED").length, resIn(w).length);

  const curRes = resIn(cur);
  const curOrders = orders.filter((o) => inW(o.createdAt, cur));
  const byRestaurant = restaurants
    .map((r) => {
      const rs = curRes.filter((x) => x.restaurantId === r.id);
      return {
        id: r.id,
        name: r.name,
        bookings: rs.filter((x) => x.status !== "CANCELLED").length,
        covers: rs.filter((x) => LIVE_STATUSES.includes(x.status)).reduce((s, x) => s + x.partySize, 0),
        gmv: curOrders.filter((o) => o.restaurantId === r.id).reduce((s, o) => s + o.total, 0),
        cancelled: rs.filter((x) => x.status === "CANCELLED").length,
      };
    })
    .sort((a, b) => b.bookings - a.bookings);

  return {
    range,
    windowDays,
    bookings: bucketize(reservations.filter((r) => r.status !== "CANCELLED"), buckets, (r) => r.createdAt, () => 1),
    signups: bucketize(users, buckets, (u) => u.createdAt, () => 1),
    gmv: bucketize(orders, buckets, (o) => o.createdAt, (o) => o.total),
    kpis: {
      bookings: kpi(curRes.filter((r) => r.status !== "CANCELLED").length, resIn(prev).filter((r) => r.status !== "CANCELLED").length),
      gmv: kpi(gmvIn(cur), gmvIn(prev)),
      newUsers: kpi(users.filter((u) => inW(u.createdAt, cur)).length, users.filter((u) => inW(u.createdAt, prev)).length),
      cancellationRate: kpi(cancelledRate(cur), cancelledRate(prev)),
    },
    byRestaurant,
    aiCalls: {
      ai: ai.find((a) => a.usedModel)?._count._all ?? 0,
      fallback: ai.find((a) => !a.usedModel)?._count._all ?? 0,
    },
  };
}
