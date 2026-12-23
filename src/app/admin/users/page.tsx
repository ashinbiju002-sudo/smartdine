import Link from "next/link";
import { ButtonLink } from "@/components/ButtonLink";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtDate, sp, timeAgo } from "@/lib/format";
import { setUserRoleAction, setUserStatusAction } from "@/app/actions/admin";
import { ConfirmButton } from "@/components/ConfirmButton";
import { Icon } from "@/components/Icon";
import { Empty, Flash, PageHeader, StatusBadge, initials } from "@/components/ui";

export const metadata = { title: "Users & roles" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const PAGE_SIZE = 25;
const ROLE_FILTERS = ["ALL", "CUSTOMER", "PARTNER", "ADMIN"] as const;

const PERMISSIONS: { role: string; can: string }[] = [
  { role: "Customer", can: "Book, pre-order, review, groups, deals, favourites" },
  { role: "Partner", can: "Own restaurant only: reservations, floor, menu, kitchen, analytics, reviews" },
  { role: "Admin", can: "Approve listings, manage users and roles, monitor reservations, reports, activity log" },
];

export default async function AdminUsersPage({ searchParams }: Props) {
  const params = await searchParams;
  const admin = await requireUser(["ADMIN"]);
  const q = (sp(params, "q") ?? "").trim().slice(0, 80);
  const role = (ROLE_FILTERS as readonly string[]).includes(sp(params, "role") ?? "") ? sp(params, "role")! : "ALL";
  const status = sp(params, "status") === "SUSPENDED" ? "SUSPENDED" : "";
  const page = Math.max(1, Number(sp(params, "page") ?? "1") || 1);
  const where: Prisma.UserWhereInput = {
    ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } : {}),
    ...(role !== "ALL" ? { role } : {}),
    ...(status ? { status } : {}),
  };
  const [users, total, roleCounts] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        _count: { select: { reservations: true, restaurants: true } },
        sessions: { select: { createdAt: true }, orderBy: { createdAt: "desc" }, take: 1 },
      },
    }),
    prisma.user.count({ where }),
    prisma.user.groupBy({ by: ["role"], _count: { _all: true } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const link = (o: Record<string, string>) => {
    const p = new URLSearchParams({ ...(q ? { q } : {}), ...(role !== "ALL" ? { role } : {}), ...(status ? { status } : {}), ...o });
    for (const [k, v] of [...p.entries()]) if (!v || v === "ALL") p.delete(k);
    return `/admin/users${p.size ? `?${p}` : ""}`;
  };
  const backUrl = link({ page: page > 1 ? String(page) : "" });

  return (
    <>
      <PageHeader title="Users & roles" subtitle={`${total} matching accounts`} />
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />

      <div className="row-between">
        <nav className="tabs" aria-label="Filter by role" style={{ flex: 1 }}>
          {ROLE_FILTERS.map((r) => (
            <Link key={r} href={link({ role: r, page: "" })} aria-current={role === r ? "page" : undefined}>
              {r === "ALL" ? "All" : `${r[0]}${r.slice(1).toLowerCase()}s`}{" "}
              <span className="badge">{r === "ALL" ? roleCounts.reduce((s, x) => s + x._count._all, 0) : roleCounts.find((x) => x.role === r)?._count._all ?? 0}</span>
            </Link>
          ))}
          <Link href={link({ status: status ? "" : "SUSPENDED", page: "" })} aria-current={status ? "page" : undefined}>
            Suspended only
          </Link>
        </nav>
        <form method="get" className="input-icon" role="search" style={{ minWidth: 260 }}>
          {role !== "ALL" ? <input type="hidden" name="role" value={role} /> : null}
          <Icon name="search" />
          <input type="search" name="q" defaultValue={q} placeholder="Search name or email" aria-label="Search accounts" />
        </form>
      </div>

      {users.length === 0 ? (
        <Empty icon="users" title="No accounts match" />
      ) : (
        <div className="card table-wrap" style={{ padding: 0 }}>
          <table className="data">
            <thead>
              <tr>
                <th>User</th>
                <th>Role</th>
                <th>Activity</th>
                <th>Joined</th>
                <th>Status</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const self = u.id === admin.id;
                return (
                  <tr key={u.id}>
                    <td>
                      <div className="row-tight" style={{ flexWrap: "nowrap" }}>
                        <span className="avatar">{initials(u.name)}</span>
                        <span>
                          <strong>{u.name}</strong>
                          {self ? <span className="badge" style={{ marginLeft: 6 }}>you</span> : null}
                          <small style={{ display: "block" }}>{u.email}</small>
                        </span>
                      </div>
                    </td>
                    <td>
                      {self ? (
                        <span className="badge badge-solid">{u.role.toLowerCase()}</span>
                      ) : (
                        <form action={setUserRoleAction} className="row-tight" style={{ flexWrap: "nowrap" }}>
                          <input type="hidden" name="userId" value={u.id} />
                          <input type="hidden" name="back" value={backUrl} />
                          <select name="role" defaultValue={u.role} aria-label={`Role for ${u.name}`} style={{ width: "auto", minHeight: 34, padding: "4px 28px 4px 10px" }}>
                            <option value="CUSTOMER">Customer</option>
                            <option value="PARTNER">Partner</option>
                            <option value="ADMIN">Admin</option>
                          </select>
                          <ConfirmButton className="btn btn-ghost btn-sm" message={`Change ${u.name}'s role? They will be signed out.`}>
                            Set
                          </ConfirmButton>
                        </form>
                      )}
                    </td>
                    <td>
                      <small>
                        {u.role === "PARTNER" ? `${u._count.restaurants} restaurant${u._count.restaurants === 1 ? "" : "s"}` : `${u._count.reservations} bookings`}
                        <br />
                        {u.sessions[0] ? `last sign-in ${timeAgo(u.sessions[0].createdAt)}` : "no active session"}
                      </small>
                    </td>
                    <td>
                      <small>{fmtDate(u.createdAt)}</small>
                    </td>
                    <td>
                      <StatusBadge status={u.status} />
                    </td>
                    <td>
                      {!self ? (
                        <form action={setUserStatusAction}>
                          <input type="hidden" name="userId" value={u.id} />
                          <input type="hidden" name="back" value={backUrl} />
                          <input type="hidden" name="status" value={u.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE"} />
                          <ConfirmButton
                            className={`btn btn-sm ${u.status === "ACTIVE" ? "btn-danger" : "btn-ghost"}`}
                            message={u.status === "ACTIVE" ? `Suspend ${u.name}? They are signed out immediately and cannot sign in.` : undefined}
                          >
                            {u.status === "ACTIVE" ? "Suspend" : "Reactivate"}
                          </ConfirmButton>
                        </form>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <nav className="row" aria-label="Pagination">
        {page > 1 ? (
          <ButtonLink className="btn btn-ghost btn-sm" href={link({ page: String(page - 1) })}>
            <Icon name="chevronLeft" /> Previous
          </ButtonLink>
        ) : null}
        <small>
          Page {page} of {pages}
        </small>
        {page < pages ? (
          <ButtonLink className="btn btn-ghost btn-sm" href={link({ page: String(page + 1) })}>
            Next <Icon name="chevronRight" />
          </ButtonLink>
        ) : null}
      </nav>

      <section className="card">
        <h2 className="row-tight">
          <Icon name="shield" width={18} height={18} style={{ color: "var(--ink-2)" }} /> Role permissions
        </h2>
        <dl className="kv">
          {PERMISSIONS.map((p) => (
            <div key={p.role} style={{ display: "contents" }}>
              <dt>{p.role}</dt>
              <dd style={{ fontWeight: 450 }}>{p.can}</dd>
            </div>
          ))}
        </dl>
        <p className="hint">Enforced on the server for every page and action. Role changes sign the user out so new permissions apply immediately. The last active admin cannot be demoted.</p>
      </section>
    </>
  );
}
