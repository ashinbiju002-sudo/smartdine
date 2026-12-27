import { prisma } from "@/lib/db";
import { fmtHM, fmtTime, fullAddress, priceLevel, sp } from "@/lib/format";
import { isOpenAt, mapPoint } from "@/lib/logic/geo";
import { bayesianRating } from "@/lib/logic/recommend";
import { dayFromLink, toDateInput, toTimeInput } from "@/lib/logic/time";
import { isVerified } from "@/lib/logic/verification";
import { directionsConfigured } from "@/lib/services/directions";
import { daySlots } from "@/lib/services/reservations";
import { ExploreMap, type MapRestaurant } from "@/components/map/ExploreMap";

export const metadata = { title: "Explore map", description: "SmartDine restaurants in Kochi on a map, with free tables and directions." };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function MapPage({ searchParams }: Props) {
  const params = await searchParams;
  const now = new Date();
  const today = toDateInput(now);
  const date = dayFromLink(sp(params, "date"), today);
  const party = Math.max(1, Math.min(20, Math.trunc(Number(sp(params, "party") ?? "2")) || 2));

  const rows = await prisma.restaurant.findMany({ where: { status: "APPROVED" }, include: { tables: true } });
  // The same slot service as the restaurant page and Explore, so the map never shows a table they do not.
  const restaurants: MapRestaurant[] = await Promise.all(
    rows.map(async (r) => {
      const free = r.acceptingBookings ? (await daySlots(r, date, party)).filter((s) => s.table) : [];
      return {
        id: r.id,
        name: r.name,
        cuisines: r.cuisines,
        area: r.area,
        address: r.address,
        fullAddress: fullAddress(r),
        imageUrl: r.imageUrl,
        rating: r.rating,
        ratingCount: r.ratingCount,
        priceLevel: r.priceLevel,
        price: priceLevel(r.priceLevel),
        hours: `${fmtHM(r.openTime)} to ${fmtHM(r.closeTime)}`,
        openNow: isOpenAt(r.openTime, r.closeTime, now),
        verified: isVerified(r),
        accepting: r.acceptingBookings,
        point: mapPoint(r),
        freeSlots: free.length,
        slots: free.slice(0, 8).map((s) => ({ time: toTimeInput(s.startAt), label: fmtTime(s.startAt) })),
      };
    }),
  );
  restaurants.sort((a, b) => bayesianRating(b.rating, b.ratingCount) - bayesianRating(a.rating, a.ratingCount));

  return <ExploreMap restaurants={restaurants} date={date} today={today} party={party} initialId={sp(params, "r") ?? null} inAppRoutes={directionsConfigured()} />;
}
