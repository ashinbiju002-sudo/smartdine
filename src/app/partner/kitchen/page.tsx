import { prisma } from "@/lib/db";
import { requirePartner } from "@/lib/auth";
import { COURSE_LABELS, fmtTime, inr, sp } from "@/lib/format";
import { nextServingStatus } from "@/lib/logic/serving";
import { kitchenWindow, startOfDay, toTimeInput } from "@/lib/logic/time";
import { servingAdvanceAction, servingOverrideAction } from "@/app/actions/partner";
import { Icon } from "@/components/Icon";
import { Flash } from "@/components/ui";
import { ConfirmSubmit } from "@/components/partner/ConfirmSubmit";
import { Kpi, PtHead } from "@/components/partner/ui";

export const metadata = { title: "Kitchen · Partner" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const ADVANCE_LABEL: Record<string, string> = { PREPARING: "Start cooking", READY: "Mark ready", SERVED: "Mark served" };
const COLUMNS = [
  { status: "PENDING", title: "New orders", color: "var(--st-inactive)", empty: "No courses waiting to start." },
  { status: "PREPARING", title: "Preparing", color: "var(--st-occupied)", empty: "Nothing on the stove." },
  { status: "READY", title: "Ready", color: "var(--st-reserved)", empty: "Nothing waiting at the pass." },
  { status: "SERVED", title: "Completed", color: "var(--st-available)", empty: "No courses served yet today." },
] as const;

const include = {
  order: {
    include: {
      customer: { select: { name: true } },
      reservation: { include: { table: { select: { label: true } } } },
      items: { include: { menuItem: { select: { name: true, course: true } } } },
    },
  },
} as const;

const mins = (ms: number) => Math.max(0, Math.round(ms / 60_000));

export default async function KitchenPage({ searchParams }: Props) {
  const params = await searchParams;
  const { restaurant } = await requirePartner();
  const now = new Date();
  const [active, served] = await Promise.all([
    prisma.servingTask.findMany({
      where: { status: { in: ["PENDING", "PREPARING", "READY"] }, targetServeAt: kitchenWindow(now), order: { restaurantId: restaurant.id, status: { in: ["CONFIRMED", "PREPARING"] } } },
      include,
      orderBy: { targetServeAt: "asc" },
    }),
    prisma.servingTask.findMany({
      where: { status: "SERVED", updatedAt: { gte: startOfDay(now) }, order: { restaurantId: restaurant.id } },
      include,
      orderBy: { updatedAt: "desc" },
      take: 20,
    }),
  ]);
  const tasks = [...active, ...served];

  const lateness = (t: (typeof tasks)[number]): string | null => {
    const start = t.overrideStartAt ?? t.suggestedStartAt;
    if (t.status === "PENDING" && start < now) return `Start overdue ${mins(now.getTime() - start.getTime())} min`;
    if (t.status === "PREPARING" && t.targetServeAt < now) return `Due ${mins(now.getTime() - t.targetServeAt.getTime())} min ago`;
    if (t.status === "READY" && t.targetServeAt.getTime() + 5 * 60_000 < now.getTime()) return `Waiting ${mins(now.getTime() - t.targetServeAt.getTime())} min at the pass`;
    return null;
  };
  const late = active.filter((t) => lateness(t)).length;
  const nextServe = active.find((t) => t.targetServeAt >= now);
  const orders = new Set(active.map((t) => t.orderId)).size;

  return (
    <>
      <PtHead
        title="Kitchen"
        description="Pre-ordered courses by stage. Start times are suggested from your prep estimates and each course's serving time; override any of them."
      />
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />

      <div className="pt-kpis">
        <Kpi label="Active pre-orders" value={orders} sub={`${active.length} course${active.length === 1 ? "" : "s"} in progress`} />
        <Kpi label="Running late" value={late} sub={late ? "highlighted in red below" : "everything on time"} />
        <Kpi label="Next serve" value={nextServe ? fmtTime(nextServe.targetServeAt) : "–"} sub={nextServe ? `${nextServe.order.customer.name}${nextServe.order.reservation ? ` · table ${nextServe.order.reservation.table.label}` : ""}` : "no upcoming courses"} />
        <Kpi label="Served today" value={served.length} />
      </div>

      <div className="kds" role="region" aria-label="Kitchen display">
        {COLUMNS.map((col) => {
          const list = tasks.filter((t) => t.status === col.status);
          // New orders: one ticket per order (table), courses in serving order, earliest start first.
          const groups =
            col.status === "PENDING"
              ? [...new Set(list.map((t) => t.orderId))]
                  .map((orderId) => list.filter((t) => t.orderId === orderId).sort((a, b) => a.targetServeAt.getTime() - b.targetServeAt.getTime()))
                  .sort((a, b) => (a[0].overrideStartAt ?? a[0].suggestedStartAt).getTime() - (b[0].overrideStartAt ?? b[0].suggestedStartAt).getTime())
              : null;
          return (
            <section key={col.status} className="kds-col" aria-labelledby={`kds-${col.status}`}>
              <div className="kds-col-head">
                <i style={{ background: col.color }} aria-hidden />
                <h2 id={`kds-${col.status}`}>{col.title}</h2>
                <span className="pt-count" title={groups ? `${groups.length} orders, ${list.length} courses` : undefined}>
                  {groups ? groups.length : list.length}
                </span>
              </div>
              <div className="kds-list">
                {list.length === 0 ? <div className="kds-empty">{col.empty}</div> : null}
                {groups?.map((g) => {
                  const o = g[0].order;
                  const table = o.reservation?.table.label;
                  const anyLate = g.some((t) => lateness(t));
                  return (
                    <article key={o.id} className={`kds-ticket kds-order${anyLate ? " is-late" : ""}`}>
                      <div className="kds-ticket-top">
                        {table ? <span className="kds-table" title={`Table ${table}`}>{table}</span> : <span className="badge">No table</span>}
                        <span className="kds-guest">
                          {o.customer.name}
                          {o.reservation ? ` · ${o.reservation.partySize} guests` : ""}
                        </span>
                        {o.reservation?.status === "CHECKED_IN" || o.reservation?.status === "SEATED" ? (
                          <span className="badge badge-green">{o.reservation.status === "SEATED" ? "Seated" : "Guest arrived"}</span>
                        ) : null}
                        {o.reservation && o.reservation.lateByMin > 0 && o.reservation.status === "CONFIRMED" ? (
                          <span className="late-note" title="Reported by the guest; courses not started were retimed">
                            Guest +{o.reservation.lateByMin} min
                          </span>
                        ) : null}
                      </div>
                      <ol className="kds-courses">
                        {g.map((t) => {
                          const start = t.overrideStartAt ?? t.suggestedStartAt;
                          const lateText = lateness(t);
                          const items = o.items.filter((i) => i.menuItem.course === t.course);
                          return (
                            <li key={t.id} className={lateText ? "is-late" : ""}>
                              <div className="kds-course-head">
                                <strong>{COURSE_LABELS[t.course] ?? t.course}</strong>
                                <span className="pt-num">
                                  Start {fmtTime(start)}
                                  {t.overrideStartAt ? "*" : ""} · serve {fmtTime(t.targetServeAt)}
                                </span>
                              </div>
                              <ul className="kds-items">
                                {items.length ? (
                                  items.map((i) => (
                                    <li key={i.id}>
                                      <b>{i.quantity}×</b>
                                      <span>
                                        {i.menuItem.name}
                                        {i.customization ? <em>{i.customization}</em> : null}
                                      </span>
                                    </li>
                                  ))
                                ) : (
                                  <li>{t.label}</li>
                                )}
                              </ul>
                              {lateText ? (
                                <div className="kds-late" role="status">
                                  <Icon name="alert" width={13} height={13} /> {lateText}
                                </div>
                              ) : null}
                              <div className="kds-actions">
                                <form action={servingAdvanceAction}>
                                  <input type="hidden" name="taskId" value={t.id} />
                                  <ConfirmSubmit className="btn btn-sm" pendingLabel="Updating…">
                                    Start cooking
                                  </ConfirmSubmit>
                                </form>
                                <details className="kds-adjust">
                                  <summary>Adjust start</summary>
                                  <form action={servingOverrideAction} className="row-tight" style={{ flexWrap: "nowrap", marginTop: 6 }}>
                                    <input type="hidden" name="taskId" value={t.id} />
                                    <label htmlFor={`ov-${t.id}`} className="sr-only">
                                      Start time for {COURSE_LABELS[t.course] ?? t.course}
                                    </label>
                                    <input id={`ov-${t.id}`} type="time" name="startTime" defaultValue={toTimeInput(start)} />
                                    <ConfirmSubmit className="btn btn-ghost btn-sm" pendingLabel="…">
                                      Set
                                    </ConfirmSubmit>
                                  </form>
                                </details>
                              </div>
                            </li>
                          );
                        })}
                      </ol>
                      <div className="kds-meta" style={{ justifyContent: "space-between" }}>
                        <span>
                          {g.length} course{g.length === 1 ? "" : "s"} · {g.reduce((n, t) => n + t.prepMinutes, 0)} min prep in total
                        </span>
                        <span className="pt-num">{inr(o.total)}</span>
                      </div>
                      {g.some((t) => t.overrideStartAt) ? <small style={{ fontSize: "0.7rem" }}>* start time set by staff</small> : null}
                    </article>
                  );
                })}
                {(groups ? [] : list).map((t) => {
                  const start = t.overrideStartAt ?? t.suggestedStartAt;
                  const next = nextServingStatus(t.status);
                  const lateText = t.status === "SERVED" ? null : lateness(t);
                  const items = t.order.items.filter((i) => i.menuItem.course === t.course);
                  const table = t.order.reservation?.table.label;
                  return (
                    <article key={t.id} className={`kds-ticket st-${t.status}${lateText ? " is-late" : ""}`}>
                      <div className="kds-ticket-top">
                        <strong>{COURSE_LABELS[t.course] ?? t.course}</strong>
                        {table ? <span className="kds-table" title={`Table ${table}`}>{table}</span> : <span className="badge">No table</span>}
                      </div>
                      <ul className="kds-items">
                        {items.length ? (
                          items.map((i) => (
                            <li key={i.id}>
                              <b>{i.quantity}×</b>
                              <span>
                                {i.menuItem.name}
                                {i.customization ? <em>{i.customization}</em> : null}
                              </span>
                            </li>
                          ))
                        ) : (
                          <li>{t.label}</li>
                        )}
                      </ul>
                      <div className="kds-meta">
                        <span>
                          <Icon name="user" /> {t.order.customer.name}
                        </span>
                        <span>
                          <Icon name="clock" /> Serve {fmtTime(t.targetServeAt)}
                        </span>
                        {t.status === "PENDING" ? (
                          <span>
                            <Icon name="timer" /> Start {fmtTime(start)} {t.overrideStartAt ? "(override)" : "(suggested)"}
                          </span>
                        ) : null}
                        {t.status === "PREPARING" ? (
                          <span>
                            <Icon name="flame" /> {mins(now.getTime() - t.updatedAt.getTime())} / {t.prepMinutes} min
                          </span>
                        ) : (
                          <span>{t.prepMinutes} min prep</span>
                        )}
                        {t.status === "SERVED" ? <span>Served {fmtTime(t.updatedAt)}</span> : null}
                      </div>
                      {lateText ? (
                        <div className="kds-late" role="status">
                          <Icon name="alert" width={13} height={13} /> {lateText}
                        </div>
                      ) : null}
                      {next || t.status === "PENDING" ? (
                        <div className="kds-actions">
                          {next ? (
                            <form action={servingAdvanceAction}>
                              <input type="hidden" name="taskId" value={t.id} />
                              <ConfirmSubmit className="btn btn-sm" pendingLabel="Updating…">
                                {ADVANCE_LABEL[next]}
                              </ConfirmSubmit>
                            </form>
                          ) : null}
                          {t.status === "PENDING" ? (
                            <form action={servingOverrideAction} className="row-tight" style={{ flexWrap: "nowrap" }}>
                              <input type="hidden" name="taskId" value={t.id} />
                              <label htmlFor={`ov-${t.id}`} className="sr-only">
                                Override start time
                              </label>
                              <input id={`ov-${t.id}`} type="time" name="startTime" defaultValue={toTimeInput(start)} />
                              <ConfirmSubmit className="btn btn-ghost btn-sm" pendingLabel="…">
                                Set
                              </ConfirmSubmit>
                            </form>
                          ) : null}
                        </div>
                      ) : null}
                      {t.status !== "SERVED" ? <small style={{ fontSize: "0.72rem" }}>Order total {inr(t.order.total)}</small> : null}
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
