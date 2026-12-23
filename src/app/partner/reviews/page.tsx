import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePartner } from "@/lib/auth";
import { fmtDate, sp, timeAgo } from "@/lib/format";
import { replyReviewAction } from "@/app/actions/partner";
import { Icon } from "@/components/Icon";
import { Flash, Stars, initials } from "@/components/ui";
import { ConfirmSubmit } from "@/components/partner/ConfirmSubmit";
import { Card, EmptyInline, Kpi, PtHead } from "@/components/partner/ui";
import { SubmitButton } from "@/components/SubmitButton";

export const metadata = { title: "Reviews · Partner" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const PERIODS = { all: "All time", "30": "Last 30 days", "90": "Last 90 days" } as const;

export default async function PartnerReviewsPage({ searchParams }: Props) {
  const params = await searchParams;
  const { restaurant: r } = await requirePartner();
  const filter = sp(params, "filter") === "unreplied" ? "unreplied" : sp(params, "filter") === "low" ? "low" : "all";
  const stars = Number(sp(params, "stars"));
  const star = Number.isInteger(stars) && stars >= 1 && stars <= 5 ? stars : null;
  const period = (Object.keys(PERIODS).includes(sp(params, "period") ?? "") ? sp(params, "period") : "all") as keyof typeof PERIODS;
  const since = period === "all" ? null : new Date(Date.now() - Number(period) * 86_400_000);

  const where: Prisma.ReviewWhereInput = {
    restaurantId: r.id,
    ...(filter === "unreplied" ? { reply: null } : filter === "low" ? { rating: { lte: 3 } } : {}),
    ...(star ? { rating: star } : {}),
    ...(since ? { createdAt: { gte: since } } : {}),
  };
  const [reviews, all, reports] = await Promise.all([
    prisma.review.findMany({ where, include: { customer: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 50 }),
    prisma.review.findMany({ where: { restaurantId: r.id }, select: { rating: true, reply: true, createdAt: true, comment: true } }),
    prisma.report.findMany({ where: { restaurantId: r.id }, orderBy: { createdAt: "desc" }, take: 5 }),
  ]);
  const avg = all.length ? all.reduce((s, x) => s + x.rating, 0) / all.length : 0;
  const unreplied = all.filter((x) => !x.reply).length;
  const replyRate = all.length ? Math.round(((all.length - unreplied) / all.length) * 100) : 0;
  const recent = all.filter((x) => x.createdAt.getTime() > Date.now() - 30 * 86_400_000);
  const recentAvg = recent.length ? recent.reduce((s, x) => s + x.rating, 0) / recent.length : null;
  const dist = [5, 4, 3, 2, 1].map((n) => ({ n, count: all.filter((x) => x.rating === n).length }));
  const link = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { filter: filter === "all" ? undefined : filter, stars: star ? String(star) : undefined, period: period === "all" ? undefined : period, ...o };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const s = p.toString();
    return `/partner/reviews${s ? `?${s}` : ""}`;
  };
  const back = link({});

  return (
    <>
      <PtHead title="Reviews" description="Reply publicly to diners. Replies appear under the review on your restaurant page, and the guest is notified." />
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />
      <div className="pt-kpis">
        <Kpi label="Average rating" value={all.length ? avg.toFixed(1) : "–"} unit=" / 5" sub={`${all.length} written reviews`} />
        <Kpi label="Last 30 days" value={recentAvg != null ? recentAvg.toFixed(1) : "–"} sub={`${recent.length} new review${recent.length === 1 ? "" : "s"}`} />
        <Kpi label="Awaiting reply" value={unreplied} href={unreplied ? "/partner/reviews?filter=unreplied" : undefined} />
        <Kpi label="Reply rate" value={`${replyRate}%`} />
      </div>

      <div className="pt-split">
        <div className="pt-stack">
          <div className="pt-toolbar">
            <nav className="pt-seg" aria-label="Filter reviews">
              <Link href={link({ filter: undefined })} aria-current={filter === "all" ? "true" : undefined}>
                All
              </Link>
              <Link href={link({ filter: "unreplied" })} aria-current={filter === "unreplied" ? "true" : undefined}>
                Needs reply <span className="pt-num" style={{ opacity: 0.7 }}>{unreplied}</span>
              </Link>
              <Link href={link({ filter: "low" })} aria-current={filter === "low" ? "true" : undefined}>
                3★ and below
              </Link>
            </nav>
            <span className="grow" />
            <form method="get" className="row-tight">
              {filter !== "all" ? <input type="hidden" name="filter" value={filter} /> : null}
              <label htmlFor="rv-stars" className="sr-only">
                Rating
              </label>
              <select id="rv-stars" name="stars" defaultValue={star ? String(star) : ""}>
                <option value="">Any rating</option>
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    {n} star{n === 1 ? "" : "s"}
                  </option>
                ))}
              </select>
              <label htmlFor="rv-period" className="sr-only">
                Period
              </label>
              <select id="rv-period" name="period" defaultValue={period}>
                {Object.entries(PERIODS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <SubmitButton className="btn btn-ghost">
                Apply
              </SubmitButton>
            </form>
          </div>

          {reviews.length === 0 ? (
            <div className="pt-card">
              <EmptyInline title={filter === "unreplied" ? "All caught up" : "No reviews match"}>{filter === "unreplied" ? "Every review has a reply." : "Try another rating or period."}</EmptyInline>
            </div>
          ) : (
            reviews.map((rv) => (
              <article key={rv.id} className="pt-review">
                <div className="row-between" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                  <div className="pt-guest">
                    <span className="pt-avatar" aria-hidden>
                      {initials(rv.customer.name)}
                    </span>
                    <div>
                      <strong>{rv.customer.name}</strong>
                      <small title={fmtDate(rv.createdAt)}>{timeAgo(rv.createdAt)}</small>
                    </div>
                  </div>
                  <Stars value={rv.rating} />
                </div>
                {rv.comment ? <p style={{ margin: 0, fontSize: "0.9rem" }}>{rv.comment}</p> : <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>Rating only, no comment.</p>}
                {rv.reply ? (
                  <div className="pt-review-reply">
                    <small style={{ display: "block", fontWeight: 600, color: "var(--ink-2)" }}>Your reply{rv.repliedAt ? ` · ${timeAgo(rv.repliedAt)}` : ""}</small>
                    {rv.reply}
                  </div>
                ) : null}
                <details open={!rv.reply}>
                  <summary style={{ fontSize: "0.82rem", color: "var(--pt-accent-ink)" }}>{rv.reply ? "Edit reply" : "Write a reply"}</summary>
                  <form action={replyReviewAction} className="stack-sm" style={{ marginTop: 8 }}>
                    <input type="hidden" name="reviewId" value={rv.id} />
                    <input type="hidden" name="back" value={back} />
                    <label htmlFor={`reply-${rv.id}`} className="sr-only">
                      Reply to {rv.customer.name}
                    </label>
                    <textarea id={`reply-${rv.id}`} name="reply" required minLength={2} maxLength={600} defaultValue={rv.reply ?? ""} placeholder="Thank the guest or address their concern…" rows={2} />
                    <div>
                      <ConfirmSubmit className={rv.reply ? "btn btn-ghost btn-sm" : "btn btn-sm"} pendingLabel="Posting…">
                        {rv.reply ? "Update reply" : "Post reply"}
                      </ConfirmSubmit>
                    </div>
                  </form>
                </details>
              </article>
            ))
          )}
        </div>

        <div className="pt-stack">
          <Card title="Rating breakdown">
            <div className="pt-rating-big" style={{ marginBottom: 12 }}>
              <strong>{all.length ? avg.toFixed(1) : "–"}</strong>
              <div>
                <Stars value={avg} />
                <small style={{ display: "block" }}>
                  Listing shows {r.rating.toFixed(1)} from {r.ratingCount} ratings
                </small>
              </div>
            </div>
            <div className="pt-hours">
              {dist.map((d) => (
                <Link key={d.n} href={link({ stars: star === d.n ? undefined : String(d.n) })} className="pt-hour" style={{ textDecoration: "none", color: "inherit" }} aria-label={`${d.n} stars: ${d.count} reviews. Filter`}>
                  <span>{d.n} ★</span>
                  <div className="bar-track" aria-hidden>
                    <div className="bar-fill" style={{ width: `${all.length ? (d.count / all.length) * 100 : 0}%`, background: "var(--brass)" }} />
                  </div>
                  <span>{d.count}</span>
                </Link>
              ))}
            </div>
          </Card>
          <Card title="Diner reports" description="Reviewed by the SmartDine admin team" flush>
            {reports.length === 0 ? (
              <EmptyInline title="No reports about your listing" />
            ) : (
              <ul className="pt-list">
                {reports.map((x) => (
                  <li key={x.id} style={{ alignItems: "flex-start" }}>
                    <Icon name="flag" width={16} height={16} style={{ color: "var(--muted)", marginTop: 3 }} />
                    <div className="grow">
                      <small style={{ whiteSpace: "normal", color: "var(--ink-2)" }}>{x.message}</small>
                      <small>{timeAgo(x.createdAt)}</small>
                    </div>
                    <span className={`badge ${x.status === "OPEN" ? "badge-amber" : "badge-green"}`}>{x.status.toLowerCase()}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
