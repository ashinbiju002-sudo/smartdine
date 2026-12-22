import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtDate, inr, sp } from "@/lib/format";
import { openApplicationAction, saveCategoriesAction } from "@/app/actions/admin";
import { ConfirmButton } from "@/components/ConfirmButton";
import { Icon } from "@/components/Icon";
import { Cover, Empty, Flash, PageHeader, RatingPill, StatusBadge, VerifiedBadge } from "@/components/ui";

export const metadata = { title: "Restaurants · Admin" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const FILTERS = ["ALL", "DRAFT", "PENDING", "APPROVED", "SUSPENDED", "REJECTED"] as const;

export default async function AdminRestaurantsPage({ searchParams }: Props) {
  const params = await searchParams;
  await requireUser(["ADMIN"]);
  const status = (FILTERS as readonly string[]).includes(sp(params, "status") ?? "") ? sp(params, "status")! : "ALL";
  const q = (sp(params, "q") ?? "").trim().slice(0, 60);
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [list, counts, bookings30, cuisines] = await Promise.all([
    prisma.restaurant.findMany({
      where: { ...(status !== "ALL" ? { status } : {}), ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { area: { contains: q, mode: "insensitive" } }, { owner: { email: { contains: q, mode: "insensitive" } } }] } : {}) },
      include: {
        owner: { select: { name: true, email: true } },
        _count: { select: { tables: true, menuItems: true, reports: { where: { status: "OPEN" } } } },
      },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    }),
    prisma.restaurant.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.reservation.groupBy({ by: ["restaurantId"], where: { createdAt: { gte: since }, status: { not: "CANCELLED" } }, _count: { _all: true } }),
    prisma.setting.findUnique({ where: { key: "cuisines" } }),
  ]);
  const b30 = new Map(bookings30.map((b) => [b.restaurantId, b._count._all]));
  const backUrl = `/admin/restaurants${status !== "ALL" ? `?status=${status}` : ""}`;

  return (
    <>
      <PageHeader title="Restaurants" subtitle="Every listing and its status. Approvals and suspensions are made in Partner verification." />
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />
      <div className="row-between">
        <nav className="tabs" aria-label="Filter by status" style={{ flex: 1 }}>
          {FILTERS.map((s) => (
            <Link key={s} href={`/admin/restaurants${s === "ALL" ? "" : `?status=${s}`}`} aria-current={status === s ? "page" : undefined}>
              {s === "ALL" ? "All" : s[0] + s.slice(1).toLowerCase()}{" "}
              <span className={`badge ${s === "PENDING" && (counts.find((c) => c.status === s)?._count._all ?? 0) > 0 ? "badge-gold" : ""}`}>
                {s === "ALL" ? counts.reduce((x, c) => x + c._count._all, 0) : counts.find((c) => c.status === s)?._count._all ?? 0}
              </span>
            </Link>
          ))}
        </nav>
        <form method="get" className="input-icon" role="search" style={{ minWidth: 240 }}>
          {status !== "ALL" ? <input type="hidden" name="status" value={status} /> : null}
          <Icon name="search" />
          <input type="search" name="q" defaultValue={q} placeholder="Name, area or owner email" aria-label="Search restaurants" />
        </form>
      </div>

      {list.length === 0 ? (
        <Empty icon="store" title={status === "PENDING" ? "No applications waiting" : "No restaurants match"} />
      ) : (
        <div className="stack-sm">
          {list.map((r) => {
            const ready = r._count.tables > 0 && r._count.menuItems > 0;
            return (
              <article key={r.id} className="card row" style={{ alignItems: "flex-start", gap: 18 }}>
                <div style={{ width: 120, aspectRatio: "4 / 3", borderRadius: 12, overflow: "hidden", position: "relative", flex: "none", background: "var(--surface-2)" }}>
                  <Cover src={r.imageUrl} alt="" name={r.name} />
                </div>
                <div className="grow" style={{ minWidth: 220 }}>
                  <div className="row-tight">
                    <Link href={`/restaurants/${r.id}`}>
                      <strong style={{ fontSize: "1.05rem" }}>{r.name}</strong>
                    </Link>
                    <StatusBadge status={r.status} />
                    <VerifiedBadge r={r} />
                    {r.status === "APPROVED" ? <RatingPill rating={r.rating} count={r.ratingCount} /> : null}
                    {!r.acceptingBookings ? <span className="badge badge-amber">bookings paused</span> : null}
                    {r._count.reports ? <span className="badge badge-red">{r._count.reports} open report{r._count.reports > 1 ? "s" : ""}</span> : null}
                  </div>
                  <small style={{ display: "block", marginTop: 4 }}>
                    {r.cuisines} · {r.area} · ~{inr(r.avgCostPerPerson)} pp · {r._count.tables} tables · {r._count.menuItems} dishes
                  </small>
                  <small style={{ display: "block" }}>
                    Owner {r.owner.name} ({r.owner.email}) · listed {fmtDate(r.createdAt)} · {b30.get(r.id) ?? 0} bookings in 30 days
                  </small>
                  {r.statusNote ? <small style={{ display: "block", color: "var(--ink-2)" }}>Note: {r.statusNote}</small> : null}
                  {r.status === "PENDING" && !ready ? (
                    <small style={{ display: "block", color: "var(--amber)" }}>
                      <Icon name="alert" width={13} height={13} /> No {r._count.tables === 0 ? "tables" : "menu"} yet. Diners could not book or pre-order.
                    </small>
                  ) : null}
                </div>
                <form action={openApplicationAction}>
                  <input type="hidden" name="restaurantId" value={r.id} />
                  <ConfirmButton className="btn btn-ghost btn-sm">{r.status === "APPROVED" ? "Verification and suspension" : "Open application"}</ConfirmButton>
                </form>
              </article>
            );
          })}
        </div>
      )}

      <section className="card" style={{ maxWidth: 720 }}>
        <h2>Cuisine categories</h2>
        <form action={saveCategoriesAction} className="stack-sm">
          <input type="hidden" name="back" value={backUrl} />
          <textarea name="cuisines" defaultValue={cuisines?.value ?? ""} aria-label="Cuisine categories" />
          <p className="hint" style={{ margin: 0 }}>
            Comma separated; used for the discovery filters.
          </p>
          <ConfirmButton className="btn btn-ghost btn-sm">Save categories</ConfirmButton>
        </form>
      </section>
    </>
  );
}
