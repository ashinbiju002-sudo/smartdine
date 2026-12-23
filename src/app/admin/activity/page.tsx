import Link from "next/link";
import { ButtonLink } from "@/components/ButtonLink";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtDateTime, sp } from "@/lib/format";
import { Icon } from "@/components/Icon";
import { Empty, PageHeader } from "@/components/ui";

export const metadata = { title: "Activity log · Admin" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const PAGE = 50;

const GROUPS: Record<string, { label: string; prefix: string[] }> = {
  all: { label: "All", prefix: [] },
  auth: { label: "Sign-ins", prefix: ["AUTH_"] },
  security: { label: "Security", prefix: ["AUTH_LOGIN_FAILED", "AUTH_LOGIN_BLOCKED", "USER_ROLE", "USER_STATUS"] },
  restaurants: { label: "Listings", prefix: ["RESTAURANT_", "VERIFICATION_"] },
  reservations: { label: "Reservations", prefix: ["RESERVATION_"] },
  admin: { label: "Admin & settings", prefix: ["USER_", "REPORT_", "SETTINGS_", "REVIEW_"] },
};

const TONE: Record<string, string> = {
  AUTH_LOGIN_FAILED: "badge-amber",
  AUTH_LOGIN_BLOCKED: "badge-red",
  USER_ROLE: "badge-blue",
  USER_STATUS: "badge-red",
  RESTAURANT_STATUS: "badge-gold",
  VERIFICATION_DECISION: "badge-gold",
};

export default async function AdminActivityPage({ searchParams }: Props) {
  const params = await searchParams;
  await requireUser(["ADMIN"]);
  const group = GROUPS[sp(params, "group") ?? ""] ? sp(params, "group")! : "all";
  const q = (sp(params, "q") ?? "").trim().slice(0, 80);
  const page = Math.max(1, Number(sp(params, "page") ?? "1") || 1);
  const prefixes = GROUPS[group].prefix;
  const where: Prisma.ActivityLogWhereInput = {
    ...(prefixes.length ? { OR: prefixes.map((p) => (p.endsWith("_") ? { action: { startsWith: p } } : { action: p })) } : {}),
    ...(q ? { AND: [{ OR: [{ detail: { contains: q, mode: "insensitive" } }, { actor: { name: { contains: q, mode: "insensitive" } } }, { actor: { email: { contains: q, mode: "insensitive" } } }] }] } : {}),
  };
  const [rows, total, failed24] = await Promise.all([
    prisma.activityLog.findMany({ where, include: { actor: { select: { name: true, email: true, role: true } } }, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE, take: PAGE }),
    prisma.activityLog.count({ where }),
    prisma.activityLog.count({ where: { action: { in: ["AUTH_LOGIN_FAILED", "AUTH_LOGIN_BLOCKED"] }, createdAt: { gte: new Date(Date.now() - 86_400_000) } } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const link = (o: Record<string, string>) => {
    const p = new URLSearchParams({ ...(group !== "all" ? { group } : {}), ...(q ? { q } : {}), ...o });
    for (const [k, v] of [...p.entries()]) if (!v || v === "all") p.delete(k);
    return `/admin/activity${p.size ? `?${p}` : ""}`;
  };

  return (
    <>
      <PageHeader title="Activity log" subtitle="Audit trail of sign-ins, listing decisions, role changes, bookings and settings" />
      {failed24 > 0 ? (
        <p className="row-tight" style={{ margin: 0 }}>
          <span className="badge badge-amber">
            <Icon name="shield" /> {failed24} failed or blocked sign-in{failed24 > 1 ? "s" : ""} in the last 24 h
          </span>
          <Link href="/admin/activity?group=security">Review</Link>
        </p>
      ) : null}
      <div className="row-between">
        <nav className="tabs" aria-label="Activity type" style={{ flex: 1 }}>
          {Object.entries(GROUPS).map(([k, g]) => (
            <Link key={k} href={link({ group: k, page: "" })} aria-current={group === k ? "page" : undefined}>
              {g.label}
            </Link>
          ))}
        </nav>
        <form method="get" className="input-icon" role="search" style={{ minWidth: 240 }}>
          {group !== "all" ? <input type="hidden" name="group" value={group} /> : null}
          <Icon name="search" />
          <input type="search" name="q" defaultValue={q} placeholder="Search detail or user" aria-label="Search activity" />
        </form>
      </div>
      {rows.length === 0 ? (
        <Empty icon="activity" title="No activity recorded" />
      ) : (
        <div className="card table-wrap" style={{ padding: 0 }}>
          <table className="data">
            <thead>
              <tr>
                <th>Time</th>
                <th>Who</th>
                <th>Action</th>
                <th>Detail</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((x) => (
                <tr key={x.id}>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <small>{fmtDateTime(x.createdAt)}</small>
                  </td>
                  <td>
                    {x.actor ? (
                      <>
                        {x.actor.name}
                        <small style={{ display: "block" }}>{x.actor.role.toLowerCase()}</small>
                      </>
                    ) : (
                      <small>anonymous / system</small>
                    )}
                  </td>
                  <td>
                    <span className={`badge ${TONE[x.action] ?? ""}`}>{x.action.toLowerCase().replaceAll("_", " ")}</span>
                  </td>
                  <td style={{ maxWidth: 420 }}>
                    <small style={{ color: "var(--ink-2)" }}>{x.detail || `${x.entity}${x.entityId ? ` ${x.entityId.slice(-6)}` : ""}`}</small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <nav className="row" aria-label="Pagination">
        {page > 1 ? (
          <ButtonLink className="btn btn-ghost btn-sm" href={link({ page: String(page - 1) })}>
            <Icon name="chevronLeft" /> Newer
          </ButtonLink>
        ) : null}
        <small>
          Page {page} of {pages} · {total} entries
        </small>
        {page < pages ? (
          <ButtonLink className="btn btn-ghost btn-sm" href={link({ page: String(page + 1) })}>
            Older <Icon name="chevronRight" />
          </ButtonLink>
        ) : null}
      </nav>
    </>
  );
}
