import Link from "next/link";
import { ButtonLink } from "@/components/ButtonLink";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { COURSE_LABELS, DIET_LABELS, fmtDateTime, inr, sp } from "@/lib/format";
import { assessDish } from "@/lib/logic/allergens";
import { COURSE_ORDER } from "@/lib/logic/timePlanner";
import { computeSplit, consolidate, parseSelections } from "@/lib/services/groups";
import { prefsOf, toDish } from "@/lib/services/menu";
import { confirmGroupOrderAction, joinGroupAction, saveSelectionsAction } from "@/app/actions/group";
import { ChoicesTally, GroupInvite, QtyStepper } from "@/components/GroupClient";
import { Icon } from "@/components/Icon";
import { Flash, StatusBadge, initials } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";

type Props = {
  params: Promise<{ code: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function GroupPage({ params, searchParams }: Props) {
  const { code } = await params;
  const query = await searchParams;
  const user = await requireUser(["CUSTOMER"]);
  const g = await prisma.groupSession.findUnique({
    where: { code: code.toUpperCase() },
    include: {
      restaurant: { include: { menuItems: { include: { ingredients: true }, orderBy: { price: "asc" } } } },
      members: { orderBy: { joinedAt: "asc" } },
      orders: { where: { status: { not: "CANCELLED" } } },
    },
  });
  if (!g) notFound();

  const me = g.members.find((m) => m.userId === user.id);
  const isOrganizer = g.organizerId === user.id;
  const organizer = g.members.find((m) => m.userId === g.organizerId);

  // Invited but not a member yet: a single, focused join card.
  if (!me) {
    return (
      <div className="gp gp-join">
        <div className="card gp-join-card">
          <small className="muted">Group dinner invite</small>
          <h1>{g.title}</h1>
          <p className="muted">
            {g.restaurant.name} · {g.restaurant.area}
            {organizer ? ` · organised by ${organizer.displayName}` : ""}
          </p>
          <div className="gp-faces">
            {g.members.slice(0, 6).map((m) => (
              <span key={m.id} className="avatar" title={m.displayName}>
                {initials(m.displayName)}
              </span>
            ))}
            <small className="muted">
              {g.members.length} member{g.members.length === 1 ? "" : "s"} so far
            </small>
          </div>
          {g.status === "OPEN" ? (
            <form action={joinGroupAction}>
              <input type="hidden" name="code" value={g.code} />
              <SubmitButton className="btn btn-gold btn-block">
                Join and pick my dishes
              </SubmitButton>
            </form>
          ) : (
            <div className="alert alert-warn">This group has already placed its order</div>
          )}
        </div>
      </div>
    );
  }

  const menu = g.restaurant.menuItems;
  const mySelections = parseSelections(me.selections);
  const prefs = prefsOf(user);
  const submitted = g.members.filter((m) => m.submitted);
  const { lines, memberSubtotals } = consolidate(submitted, menu);
  const equal = computeSplit("EQUAL", memberSubtotals, g.restaurant.taxRate, g.restaurant.serviceRate);
  const byItem = computeSplit("ITEM", memberSubtotals, g.restaurant.taxRate, g.restaurant.serviceRate);
  const finalSplit = g.status === "ORDERED" ? (g.splitMethod === "ITEM" ? byItem : equal) : null;
  const reservations = isOrganizer
    ? await prisma.reservation.findMany({
        where: { customerId: user.id, restaurantId: g.restaurantId, status: "CONFIRMED", startAt: { gt: new Date() } },
        orderBy: { startAt: "asc" },
      })
    : [];
  const open = g.status === "OPEN";
  const pct = g.members.length ? Math.round((submitted.length / g.members.length) * 100) : 0;
  const myItems = mySelections.reduce((s, x) => s + x.quantity, 0);
  const myTotal = mySelections.reduce((s, x) => s + (menu.find((m) => m.id === x.menuItemId)?.price ?? 0) * x.quantity, 0);

  return (
    <div className="stack gp">
      <Flash ok={sp(query, "ok")} error={sp(query, "error")} />

      <header className="gp-head">
        <div className="gp-head-main">
          <Link href="/groups" className="gp-back">
            <Icon name="chevronLeft" /> Groups
          </Link>
          <h1>{g.title}</h1>
          <p className="muted">
            <Link href={`/restaurants/${g.restaurantId}`}>{g.restaurant.name}</Link> · {g.restaurant.area} ·{" "}
            {isOrganizer ? "You organise" : `Organised by ${organizer?.displayName ?? "the organiser"}`}
          </p>
        </div>
        {open ? <GroupInvite code={g.code} title={g.title} /> : <StatusBadge status={g.status} />}
      </header>

      {open ? (
        <div className="gp-progress" aria-label={`${submitted.length} of ${g.members.length} members have picked`}>
          <div className="gp-progress-text">
            <strong>
              {submitted.length} of {g.members.length}
            </strong>{" "}
            have picked their dishes
          </div>
          <div className="gp-progress-track" aria-hidden>
            <div className="gp-progress-fill" style={{ width: `${pct}%` }} />
          </div>
        </div>
      ) : null}

      <div className="split">
        <div className="stack">
          {open ? (
            <form action={saveSelectionsAction} className="card gp-choices">
              <input type="hidden" name="code" value={g.code} />
              <div className="section-title">
                <h2>Your dishes</h2>
                {me.submitted ? (
                  <span className="badge badge-green">
                    <Icon name="check" /> Sent to organiser
                  </span>
                ) : (
                  <span className="badge badge-amber">Not sent yet</span>
                )}
              </div>
              {COURSE_ORDER.map((course) => {
                const items = menu.filter((m) => m.course === course && m.available && m.preorderable);
                if (items.length === 0) return null;
                return (
                  <section key={course} className="gp-course">
                    <h3>{COURSE_LABELS[course]}</h3>
                    {items.map((m) => {
                      const s = assessDish(toDish(m), prefs);
                      const qty = mySelections.find((x) => x.menuItemId === m.id)?.quantity ?? 0;
                      return (
                        <div key={m.id} className={`gp-dish${s.status === "UNSUITABLE" ? " bad" : ""}`}>
                          <div className="gp-dish-info">
                            <div className="gp-dish-name">{m.name}</div>
                            <div className="gp-dish-meta">
                              <span>{inr(m.price)}</span>
                              <span>{DIET_LABELS[m.dietType]}</span>
                              {s.status !== "SUITABLE" ? (
                                <span className={s.status === "UNSUITABLE" ? "gp-flag red" : "gp-flag amber"}>
                                  <Icon name="alert" /> {s.reasons[0]}
                                </span>
                              ) : null}
                            </div>
                          </div>
                          <QtyStepper name={`qty_${m.id}`} label={m.name} defaultValue={qty} price={m.price} />
                        </div>
                      );
                    })}
                  </section>
                );
              })}
              <div className="field" style={{ margin: 0 }}>
                <label htmlFor="notes">Note for the organiser</label>
                <input id="notes" name="notes" type="text" maxLength={200} defaultValue={me.notes} placeholder="Less spicy, please" />
              </div>
              <div className="gp-choices-foot">
                <ChoicesTally initialItems={myItems} initialTotal={myTotal} />
                <div className="row-tight">
                  <SubmitButton className="btn btn-ghost" name="intent" value="draft">
                    Save draft
                  </SubmitButton>
                  <SubmitButton className="btn btn-gold" name="intent" value="submit">
                    {me.submitted ? "Update my picks" : "Send my picks"}
                  </SubmitButton>
                </div>
              </div>
            </form>
          ) : null}

          <section className="card">
            <div className="section-title">
              <h2>Group order</h2>
              <small>From sent picks only</small>
            </div>
            {lines.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                Nothing yet. Dishes appear here once members send their picks
              </p>
            ) : (
              <div className="table-wrap">
                <table className="data gp-order">
                  <thead>
                    <tr>
                      <th>Dish</th>
                      <th className="num">Qty</th>
                      <th>For</th>
                      <th className="num">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l) => (
                      <tr key={l.item.id}>
                        <td>{l.item.name}</td>
                        <td className="num">{l.quantity}</td>
                        <td>
                          <small>{l.members.join(", ")}</small>
                        </td>
                        <td className="num">{inr(l.item.price * l.quantity)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={3}>Subtotal</td>
                      <td className="num">{inr(equal.subtotal)}</td>
                    </tr>
                    <tr>
                      <td colSpan={3}>Taxes and service</td>
                      <td className="num">{inr(equal.tax + equal.service)}</td>
                    </tr>
                    <tr className="gp-total">
                      <td colSpan={3}>Estimated total</td>
                      <td className="num">{inr(equal.total)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>
        </div>

        <aside className="stack">
          <section className="card">
            <div className="section-title">
              <h2>Members</h2>
              <small>{g.members.length}</small>
            </div>
            <ul className="gp-members">
              {g.members.map((m) => (
                <li key={m.id}>
                  <span className={`avatar${m.submitted ? " done" : ""}`}>{initials(m.displayName)}</span>
                  <span className="gp-member-name">
                    {m.displayName}
                    {m.userId === user.id ? " (you)" : ""}
                    <small>
                      {m.userId === g.organizerId ? "Organiser" : "Member"}
                      {m.notes ? ` · “${m.notes}”` : ""}
                    </small>
                  </span>
                  <span className={m.submitted ? "gp-state done" : "gp-state"}>
                    {m.submitted ? <Icon name="check" /> : null}
                    {m.submitted ? "Picked" : "Waiting"}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="card">
            <div className="section-title">
              <h2>Bill split</h2>
              {finalSplit ? <small>{g.splitMethod === "ITEM" ? "By items" : "Equal"}</small> : null}
            </div>
            {finalSplit ? (
              <>
                <ul className="gp-shares">
                  {Object.entries(finalSplit.shares).map(([name, amount]) => (
                    <li key={name}>
                      <span>{name}</span>
                      <strong>{inr(amount)}</strong>
                    </li>
                  ))}
                </ul>
                {g.reservationId && isOrganizer ? (
                  <ButtonLink className="btn btn-ghost btn-sm btn-block" href={`/reservations/${g.reservationId}`}>
                    Track order
                  </ButtonLink>
                ) : null}
                <p className="hint">Members settle up between themselves. SmartDine does not take payments</p>
              </>
            ) : lines.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                Shown once members send their picks
              </p>
            ) : (
              <table className="data gp-split">
                <thead>
                  <tr>
                    <th>Member</th>
                    <th className="num">Equal</th>
                    <th className="num">By items</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.keys(equal.shares).map((name) => (
                    <tr key={name}>
                      <td>{name}</td>
                      <td className="num">{inr(equal.shares[name])}</td>
                      <td className="num">{inr(byItem.shares[name])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {isOrganizer && open ? (
            <form action={confirmGroupOrderAction} className="card gp-place">
              <input type="hidden" name="code" value={g.code} />
              <h2>Place the group order</h2>
              {reservations.length === 0 ? (
                <>
                  <p className="muted" style={{ margin: 0 }}>
                    The pre-order is attached to a table booking. Book one for the group at {g.restaurant.name}, then come back here
                  </p>
                  <ButtonLink className="btn btn-gold btn-block" href={`/restaurants/${g.restaurantId}?party=${Math.min(20, g.members.length)}#book`}>
                    Book a table for {g.members.length}
                  </ButtonLink>
                </>
              ) : (
                <>
                  <div className="field" style={{ margin: 0 }}>
                    <label htmlFor="reservationId">Booking</label>
                    <select id="reservationId" name="reservationId" required>
                      {reservations.map((r) => (
                        <option key={r.id} value={r.id}>
                          {fmtDateTime(r.startAt)} · party of {r.partySize}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="gp-seg-wrap">
                    <span className="gp-seg-label" id="split-label">
                      Split
                    </span>
                    <div className="gp-seg" role="radiogroup" aria-labelledby="split-label">
                    <label>
                      <input type="radio" name="splitMethod" value="EQUAL" defaultChecked />
                      <span>Equal</span>
                    </label>
                    <label>
                      <input type="radio" name="splitMethod" value="ITEM" />
                      <span>By items</span>
                    </label>
                    </div>
                  </div>
                  {submitted.length < g.members.length ? (
                    <p className="hint" style={{ margin: 0 }}>
                      {g.members.length - submitted.length} member{g.members.length - submitted.length === 1 ? " hasn't" : "s haven't"} picked yet. Only sent picks are ordered
                    </p>
                  ) : null}
                  <label className="check">
                    <input type="checkbox" name="confirm" required /> I confirm the order and the split
                  </label>
                  <SubmitButton className="btn btn-gold btn-block" disabled={submitted.length === 0}>
                    Place group pre-order · {inr(equal.total)}
                  </SubmitButton>
                </>
              )}
            </form>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
