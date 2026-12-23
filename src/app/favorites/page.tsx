import { ButtonLink } from "@/components/ButtonLink";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtTime, sp } from "@/lib/format";
import { toDateInput } from "@/lib/logic/time";
import { daySlots } from "@/lib/services/reservations";
import { Icon } from "@/components/Icon";
import { RestaurantCard } from "@/components/RestaurantCard";
import { Empty, Flash, PageHeader } from "@/components/ui";

export const metadata = { title: "Favourites" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function FavoritesPage({ searchParams }: Props) {
  const params = await searchParams;
  const user = await requireUser(["CUSTOMER"]);
  const favs = await prisma.favorite.findMany({
    where: { userId: user.id, restaurant: { status: "APPROVED" } },
    include: { restaurant: { include: { tables: true } } },
    orderBy: { createdAt: "desc" },
  });
  const today = toDateInput(new Date());
  const avail = await Promise.all(
    favs.map(async (f) => {
      if (!f.restaurant.acceptingBookings) return { open: 0, next: null as Date | null };
      const slots = (await daySlots(f.restaurant, today, 2)).filter((s) => s.table);
      return { open: slots.length, next: slots[0]?.startAt ?? null };
    }),
  );

  return (
    <>
      <PageHeader title="Favourites" subtitle="Places you've saved, with today's free tables for two" />
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />
      {favs.length === 0 ? (
        <Empty
          icon="heart"
          title="No favourites yet"
          action={
            <ButtonLink href="/restaurants" className="btn btn-gold btn-sm">
              Explore restaurants
            </ButtonLink>
          }
        >
          Tap the <Icon name="heart" width={14} height={14} /> on any restaurant to save it here. Favourites also shape your recommendations.
        </Empty>
      ) : (
        <div className="grid-auto">
          {favs.map((f, i) => {
            const { tables: _t, ...r } = f.restaurant;
            return <RestaurantCard key={f.id} r={r} favorite openSlots={avail[i].open} nextSlot={avail[i].next ? fmtTime(avail[i].next!) : null} />;
          })}
        </div>
      )}
    </>
  );
}
