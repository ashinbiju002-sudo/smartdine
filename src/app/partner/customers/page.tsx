import Link from "next/link";
import { prisma } from "@/lib/db";
import { requirePartner } from "@/lib/auth";
import { fmtDate, inr, sp } from "@/lib/format";
import { toDateInput } from "@/lib/logic/time";
import { Icon } from "@/components/Icon";
import { initials } from "@/components/ui";
import { Card, EmptyInline, Kpi, PtHead } from "@/components/partner/ui";

export const metadata = { title: "Customers · Partner" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const SORTS = { visits: "Most visits", recent: "Most recent", spend: "Highest spend", noshow: "No-shows" } as const;

export default async function PartnerCustomersPage({ searchParams }: Props) {
  const params = await searchParams;
  const { restaurant: r } = await requirePartner();
  const q = (sp(params, "q") ?? "").trim().toLowerCase().slice(0, 60);
  const sort = (Object.keys(SORTS).includes(sp(params, "sort") ?? "") ? sp(params, "sort") : "visits") as keyof typeof SORTS;
  const now = new Date();

  const [reservations, orders] = await Promise.all([
    prisma.reservation.findMany({
      where: { restaurantId: r.id },
      select: { customerId: true, status: true, startAt: true, partySize: true, customer: { select: { name: true, phone: true, dietType: true, allergies: true } } },
    }),
    prisma.order.groupBy({ by: ["customerId"], where: { restaurantId: r.id, status: { not: "CANCELLED" } }, _sum: { total: true }, _count: { _all: true } }),
  ]);
  const spendBy = new Map(orders.map((o) => [o.customerId, { total: o._sum.total ?? 0, count: o._count._all }]));
  type Guest = {
    id: string;
    name: string;
    phone: string | null;
    dietType: string;
    allergies: string;
    visits: number;
    covers: number;
    cancelled: number;
    noShows: number;
    last: Date | null;
    next: Date | null;
    spend: number;
  };
  const guests = new Map<string, Guest>();
  for (const x of reservations) {
    const g =
      guests.get(x.customerId) ??
      ({ id: x.customerId, name: x.customer.name, phone: x.customer.phone, dietType: x.customer.dietType, allergies: x.customer.allergies, visits: 0, covers: 0, cancelled: 0, noShows: 0, last: null, next: null, spend: spendBy.get(x.customerId)?.total ?? 0 } as Guest);
    if (x.status === "COMPLETED") {
      g.visits++;
      g.covers += x.partySize;
      if (!g.last || x.startAt > g.last) g.last = x.startAt;
    }
    if (x.status === "CANCELLED") g.cancelled++;
    if (x.status === "NO_SHOW") g.noShows++;
    if (x.status === "CONFIRMED" && x.startAt > now && (!g.next || x.startAt < g.next)) g.next = x.startAt;
    guests.set(x.customerId, g);
  }
  const all = [...guests.values()];
  let list = q ? all.filter((g) => g.name.toLowerCase().includes(q) || (g.phone ?? "").includes(q)) : all;
  list = list.sort((a, b) => {
    if (sort === "recent") return (b.last?.getTime() ?? 0) - (a.last?.getTime() ?? 0);
    if (sort === "spend") return b.spend - a.spend;
    if (sort === "noshow") return b.noShows - a.noShows || b.cancelled - a.cancelled;
    return b.visits - a.visits || (b.last?.getTime() ?? 0) - (a.last?.getTime() ?? 0);
  });
  const shown = list.slice(0, 100);
  const regulars = all.filter((g) => g.visits >= 2).length;
  const totalSpend = all.reduce((s, g) => s + g.spend, 0);

  return (
    <>
      <PtHead title="Customers" description="Everyone who has booked with you on SmartDine. Contact and dietary details come from each diner's own profile." />
      <div className="pt-kpis">
        <Kpi label="Guests" value={all.length} sub="with at least one booking" />
        <Kpi label="Regulars" value={regulars} sub="2+ completed visits" />
        <Kpi label="Upcoming" value={all.filter((g) => g.next).length} sub="guests with a future booking" />
        <Kpi label="Pre-order revenue" value={inr(totalSpend)} sub="all time, SmartDine only" />
      </div>

      <Card flush>
        <div className="pt-toolbar" style={{ padding: "12px 16px", borderBottom: "1px solid var(--line)" }}>
          <form method="get" className="input-icon" role="search">
            <input type="hidden" name="sort" value={sort} />
            <Icon name="search" />
            <input type="search" name="q" defaultValue={q} placeholder="Name or phone" aria-label="Search customers" />
          </form>
          <span className="grow" />
          <nav className="pt-seg" aria-label="Sort customers">
            {(Object.keys(SORTS) as (keyof typeof SORTS)[]).map((k) => (
              <Link key={k} href={`/partner/customers?sort=${k}${q ? `&q=${encodeURIComponent(q)}` : ""}`} aria-current={sort === k ? "true" : undefined}>
                {SORTS[k]}
              </Link>
            ))}
          </nav>
        </div>
      {shown.length === 0 ? (
        <EmptyInline title={q ? "No guests match" : "No customers yet"}>{q ? "Try another name or phone number." : "Guests appear here after their first booking."}</EmptyInline>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Guest</th>
                <th className="num">Visits</th>
                <th className="num">Covers</th>
                <th>Last visit</th>
                <th>Next booking</th>
                <th className="num">Pre-order spend</th>
                <th>Reliability</th>
                <th>Dietary notes</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((g) => (
                <tr key={g.id}>
                  <td>
                    <div className="pt-guest">
                      <span className="pt-avatar sm" aria-hidden>
                        {initials(g.name)}
                      </span>
                      <div>
                        <strong title={g.name}>
                          {g.name}
                          {g.visits >= 2 ? <span className="badge badge-gold" style={{ marginLeft: 6, verticalAlign: 1 }}>Regular</span> : null}
                        </strong>
                        {g.phone ? <small>{g.phone}</small> : null}
                      </div>
                    </div>
                  </td>
                  <td className="num">{g.visits}</td>
                  <td className="num">{g.covers}</td>
                  <td className="pt-nowrap">{g.last ? fmtDate(g.last) : <small>–</small>}</td>
                  <td className="pt-nowrap">{g.next ? <Link href={`/partner/reservations?date=${toDateInput(g.next)}`}>{fmtDate(g.next)}</Link> : <small>–</small>}</td>
                  <td className="num pt-nowrap">{g.spend ? inr(g.spend) : "–"}</td>
                  <td>
                    {g.noShows ? <span className="badge badge-red">{g.noShows} no-show{g.noShows > 1 ? "s" : ""}</span> : null}{" "}
                    {g.cancelled ? <span className="badge badge-amber">{g.cancelled} cancelled</span> : null}
                    {!g.noShows && !g.cancelled ? <span className="badge badge-green">Reliable</span> : null}
                  </td>
                  <td>
                    <small>
                      {g.dietType !== "ANY" ? g.dietType.toLowerCase() : ""}
                      {g.allergies ? `${g.dietType !== "ANY" ? " · " : ""}allergies: ${g.allergies}` : ""}
                      {g.dietType === "ANY" && !g.allergies ? "-" : ""}
                    </small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </Card>
      {list.length > shown.length ? <p className="hint">Showing the first 100 of {list.length}. Use search to narrow down.</p> : null}
    </>
  );
}
