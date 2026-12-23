import Link from "next/link";
import { ButtonLink } from "@/components/ButtonLink";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtFullDate, sp } from "@/lib/format";
import { STATUS_LABEL, type VerificationStatus } from "@/lib/logic/verification";
import { Icon } from "@/components/Icon";
import { Empty, Flash, PageHeader } from "@/components/ui";
import { VerificationBadge } from "@/components/verification/bits";

export const metadata = { title: "Partner verification · Admin" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const PAGE = 30;
const TABS: [string, string, VerificationStatus[]][] = [
  ["pending", "Pending", ["PENDING"]],
  ["review", "Under review", ["UNDER_REVIEW"]],
  ["info", "Waiting for partner", ["INFO_REQUIRED"]],
  ["verified", "Verified", ["VERIFIED"]],
  ["rejected", "Rejected", ["REJECTED"]],
  ["suspended", "Suspended", ["SUSPENDED"]],
  ["drafts", "Not submitted", ["DRAFT", "NOT_SUBMITTED"]],
  ["all", "All", []],
];

export default async function AdminVerificationPage({ searchParams }: Props) {
  const params = await searchParams;
  await requireUser(["ADMIN"]);
  const tab = TABS.find(([k]) => k === sp(params, "status")) ?? TABS[0];
  const q = (sp(params, "q") ?? "").trim().slice(0, 60);
  const page = Math.max(1, Math.floor(Number(sp(params, "page") ?? "1")) || 1);
  const has = { contains: q, mode: "insensitive" as const };
  const where: Prisma.PartnerApplicationWhereInput = {
    ...(tab[2].length ? { status: { in: tab[2] } } : {}),
    ...(q ? { OR: [{ name: has }, { city: has }, { area: has }, { contactPhone: { contains: q } }, { owner: { email: has } }, { owner: { name: has } }, { documents: { some: { removedAt: null, number: has } } }] } : {}),
  };
  const in30 = new Date(Date.now() + 30 * 86_400_000);
  const [list, total, counts, expiring, unverified] = await Promise.all([
    prisma.partnerApplication.findMany({
      where,
      include: { owner: { select: { name: true, email: true } }, _count: { select: { documents: { where: { removedAt: null } } } } },
      // Oldest submission first while there is work to do, newest first otherwise.
      orderBy: ["pending", "review"].includes(tab[0]) ? { submittedAt: "asc" } : { updatedAt: "desc" },
      skip: (page - 1) * PAGE,
      take: PAGE,
    }),
    prisma.partnerApplication.count({ where }),
    prisma.partnerApplication.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.partnerDocument.findMany({ where: { removedAt: null, expiresOn: { lt: in30 }, application: { status: "VERIFIED" } }, select: { application: { select: { id: true, name: true } } }, distinct: ["applicationId"], take: 10 }),
    prisma.restaurant.count({ where: { status: "APPROVED", verifiedAt: null } }),
  ]);
  const count = (s: VerificationStatus[]) => counts.filter((c) => !s.length || (s as string[]).includes(c.status)).reduce((n, c) => n + c._count._all, 0);
  const url = (k: string, p = 1) => `/admin/verification?${new URLSearchParams({ status: k, ...(q ? { q } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`;

  return (
    <>
      <PageHeader title="Partner verification" subtitle="Check business details and documents before a restaurant is listed" />
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />
      {expiring.length ? (
        <div className="alert alert-warn">
          <Icon name="clock" />
          <div>
            Documents expired or expiring within 30 days:{" "}
            {expiring.map((d, i) => <span key={d.application.id}>{i ? ", " : ""}<Link href={`/admin/verification/${d.application.id}`}>{d.application.name}</Link></span>)}
          </div>
        </div>
      ) : null}
      {unverified ? (
        <p className="muted" style={{ marginBottom: 0 }}>
          {unverified} listed {unverified === 1 ? "restaurant was" : "restaurants were"} approved before verification was introduced. They stay listed without the badge until they apply. <Link href="/admin/restaurants?status=APPROVED">See listings</Link>
        </p>
      ) : null}
      <form method="get" className="input-icon vf-search" role="search">
        <input type="hidden" name="status" value={q ? tab[0] : "all"} />
        <Icon name="search" />
        <input type="search" name="q" defaultValue={q} placeholder="Restaurant, owner, city or licence number" aria-label="Search applications" />
      </form>
      <nav className="tabs" aria-label="Filter by status">
        {TABS.map(([k, label, s]) => (
          <Link key={k} href={url(k)} aria-current={k === tab[0] ? "page" : undefined}>
            {label} <span className={`badge ${k === "pending" && count(s) ? "badge-gold" : ""}`}>{count(s)}</span>
          </Link>
        ))}
      </nav>
      {list.length === 0 ? (
        <Empty icon="shield" title={q ? "No applications match" : tab[0] === "pending" ? "No applications waiting" : "Nothing here"}>{q ? "Try another name, email or licence number." : null}</Empty>
      ) : (
        <div className="card table-wrap" style={{ padding: 0 }}>
          <table className="data">
            <thead><tr><th>Restaurant</th><th>Applicant</th><th>Status</th><th>Submitted</th><th className="num">Documents</th></tr></thead>
            <tbody>
              {list.map((a) => (
                <tr key={a.id}>
                  <td><Link href={`/admin/verification/${a.id}`}><strong>{a.name || "Unnamed draft"}</strong></Link><small style={{ display: "block" }}>{[a.area, a.city].filter(Boolean).join(", ") || "No address yet"}</small></td>
                  <td>{a.owner.name}<small style={{ display: "block" }}>{a.owner.email}</small></td>
                  <td><VerificationBadge status={a.status} /></td>
                  <td>{a.submittedAt ? fmtFullDate(a.submittedAt) : "Not yet"}{a.submissions > 1 ? <small style={{ display: "block" }}>{a.submissions} submissions</small> : null}</td>
                  <td className="num">{a._count.documents}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {total > PAGE ? (
        <div className="row-between">
          <small>Page {page} of {Math.ceil(total / PAGE)}, {total} {tab[0] === "all" ? "applications" : STATUS_LABEL[tab[2][0]].toLowerCase()}</small>
          <span className="row-tight">
            {page > 1 ? <ButtonLink className="btn btn-ghost btn-sm" href={url(tab[0], page - 1)}>Previous</ButtonLink> : null}
            {page * PAGE < total ? <ButtonLink className="btn btn-ghost btn-sm" href={url(tab[0], page + 1)}>Next</ButtonLink> : null}
          </span>
        </div>
      ) : null}
    </>
  );
}
