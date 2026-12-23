import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { sp, timeAgo } from "@/lib/format";
import { createGroupAction, joinGroupAction } from "@/app/actions/group";
import { Icon } from "@/components/Icon";
import { Flash, PageHeader, StatusBadge, initials } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";

export const metadata = { title: "Group dining" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function GroupsPage({ searchParams }: Props) {
  const params = await searchParams;
  const user = await requireUser(["CUSTOMER"]);
  const [restaurants, memberships] = await Promise.all([
    prisma.restaurant.findMany({ where: { status: "APPROVED" }, orderBy: { name: "asc" } }),
    prisma.groupMember.findMany({
      where: { userId: user.id },
      include: { group: { include: { restaurant: true, members: { orderBy: { joinedAt: "asc" } } } } },
      orderBy: { joinedAt: "desc" },
    }),
  ]);
  const prefillCode = (sp(params, "code") ?? "").toUpperCase();

  return (
    <div className="stack gp">
      <PageHeader title="Group dining" subtitle="Everyone picks their own dishes with one invite code. You place one pre-order and split the bill" />
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />

      <div className="gp-start">
        <form action={createGroupAction} className="card gp-start-card">
          <div>
            <h2>Start a group</h2>
            <p className="muted">You organise: invite people, then place the order</p>
          </div>
          <div className="field">
            <label htmlFor="restaurantId">Restaurant</label>
            <select id="restaurantId" name="restaurantId" required defaultValue="">
              <option value="" disabled>
                Choose a restaurant
              </option>
              {restaurants.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} · {r.area}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="title">Occasion</label>
            <input id="title" name="title" type="text" maxLength={60} placeholder="Friday team dinner" />
          </div>
          <SubmitButton className="btn btn-gold">
            Create group
          </SubmitButton>
        </form>

        <form action={joinGroupAction} className={`card gp-start-card${prefillCode ? " gp-highlight" : ""}`}>
          <div>
            <h2>Join with a code</h2>
            <p className="muted">Got a six-letter code from a friend? Enter it here</p>
          </div>
          <div className="field">
            <label htmlFor="code">Invite code</label>
            <input
              id="code"
              name="code"
              className="gp-code-input"
              type="text"
              required
              minLength={6}
              maxLength={8}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="ABC234"
              defaultValue={prefillCode}
              autoFocus={!!prefillCode}
            />
          </div>
          <SubmitButton className={prefillCode ? "btn btn-gold" : "btn btn-ghost"}>
            Join group
          </SubmitButton>
        </form>
      </div>

      <section className="card gp-list">
        <div className="section-title">
          <h2>Your groups</h2>
          <small>{memberships.length}</small>
        </div>
        {memberships.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            No groups yet. Start one or join with a code
          </p>
        ) : (
          <ul>
            {memberships.map(({ group: g, id }) => {
              const done = g.members.filter((m) => m.submitted).length;
              const mine = g.organizerId === user.id;
              return (
                <li key={id}>
                  <Link href={`/groups/${g.code}`} className="gp-row">
                    <span className="gp-row-main">
                      <strong>{g.title}</strong>
                      <small>
                        {g.restaurant.name} · {mine ? "You organise" : "Member"} · {timeAgo(g.createdAt)}
                      </small>
                    </span>
                    <span className="gp-faces" aria-label={`${g.members.length} members`}>
                      {g.members.slice(0, 4).map((m) => (
                        <span key={m.id} className={`avatar${m.submitted ? " done" : ""}`} title={m.displayName}>
                          {initials(m.displayName)}
                        </span>
                      ))}
                      {g.members.length > 4 ? <span className="avatar">+{g.members.length - 4}</span> : null}
                    </span>
                    <span className="gp-row-count">
                      {g.status === "OPEN" ? `${done}/${g.members.length} picked` : <StatusBadge status={g.status} />}
                    </span>
                    <Icon name="chevronRight" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
