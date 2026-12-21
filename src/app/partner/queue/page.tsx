import { prisma } from "@/lib/db";
import { requirePartner } from "@/lib/auth";
import { fmtTime, sp, timeAgo } from "@/lib/format";
import { ruleBasedWait } from "@/lib/logic/queue";
import { processExpiredOffers } from "@/lib/services/recovery";
import { STAFF_ESTIMATE_FRESH_MIN } from "@/lib/services/queue";
import { queueStaffAction, updateWaitEstimateAction } from "@/app/actions/partner";
import { Icon } from "@/components/Icon";
import { Flash, StatusBadge, initials } from "@/components/ui";
import { ConfirmSubmit } from "@/components/partner/ConfirmSubmit";
import { Card, EmptyInline, Kpi, PtHead, SourceTag } from "@/components/partner/ui";
import { openQueueWhere } from "@/lib/services/queue";

export const metadata = { title: "Walk-in queue · Partner" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

function QueueAction({ id, action, children, className, confirm, title, confirmLabel, danger }: {
  id: string;
  action: "notify" | "seat" | "remove";
  children: React.ReactNode;
  className: string;
  confirm?: string;
  title?: string;
  confirmLabel?: string;
  danger?: boolean;
}) {
  return (
    <form action={queueStaffAction}>
      <input type="hidden" name="entryId" value={id} />
      <input type="hidden" name="action" value={action} />
      <input type="hidden" name="back" value="/partner/queue" />
      <ConfirmSubmit className={className} confirm={confirm} title={title} confirmLabel={confirmLabel} danger={danger}>
        {children}
      </ConfirmSubmit>
    </form>
  );
}

export default async function PartnerQueuePage({ searchParams }: Props) {
  const params = await searchParams;
  const { restaurant: r } = await requirePartner();
  await processExpiredOffers(r.id);
  const now = new Date();
  const [queue, offers, tables] = await Promise.all([
    prisma.waitlistEntry.findMany({
      where: { restaurantId: r.id, ...openQueueWhere(now) },
      include: { customer: { select: { name: true, phone: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.cancellationOffer.findMany({
      where: { restaurantId: r.id, createdAt: { gte: new Date(now.getTime() - 86_400_000) } },
      include: { customer: { select: { name: true } }, table: { select: { label: true } } },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
    prisma.restaurantTable.findMany({ where: { restaurantId: r.id, active: true }, select: { capacity: true } }),
  ]);
  const waitFresh = r.walkInWaitMin != null && r.walkInWaitAt && now.getTime() - r.walkInWaitAt.getTime() < STAFF_ESTIMATE_FRESH_MIN * 60_000;
  const longest = queue.length ? Math.round((now.getTime() - queue[0].createdAt.getTime()) / 60_000) : 0;
  const guests = queue.reduce((s, q) => s + q.partySize, 0);

  return (
    <>
      <PtHead title="Walk-in queue" description="Guests waiting for a table, in arrival order. Released tables are offered to compatible guests automatically." />
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />

      <div className="pt-kpis">
        <Kpi label="Parties waiting" value={queue.length} sub={`${guests} guests`} />
        <Kpi label="Open table offers" value={queue.filter((q) => q.status === "OFFERED").length} sub="awaiting the guest's reply" />
        <Kpi label="Longest wait so far" value={longest} unit=" min" sub={queue[0] ? queue[0].customer.name : "Nobody waiting"} />
        <Kpi label="Quoted walk-in wait" value={waitFresh ? r.walkInWaitMin : "–"} unit={waitFresh ? " min" : undefined} sub={waitFresh ? `updated ${timeAgo(r.walkInWaitAt!, now)}` : "not set or older than 2 h"} />
      </div>

      <div className="pt-split">
        <Card title="Queue" description="Notify a guest when a table is ready, then mark them seated" flush>
          {queue.length === 0 ? (
            <EmptyInline title="Nobody is waiting">Diners join the queue from your restaurant page when no table is free.</EmptyInline>
          ) : (
            <ul className="pt-list">
              {queue.map((q, i) => {
                const est = ruleBasedWait(i + 1, tables.filter((t) => t.capacity >= q.partySize).length, r.diningMinutes);
                return (
                  <li key={q.id} style={{ flexWrap: "wrap" }}>
                    <span className="pt-pos" aria-label={`Position ${i + 1}`}>
                      {i + 1}
                    </span>
                    <span className="pt-avatar sm" aria-hidden>
                      {initials(q.customer.name)}
                    </span>
                    <div className="grow">
                      <strong>
                        {q.customer.name} <span className="muted" style={{ fontWeight: 500 }}>· party of {q.partySize}</span>
                      </strong>
                      <small>
                        Joined {timeAgo(q.createdAt, now)}
                        {q.preferredAt ? ` · prefers ${fmtTime(q.preferredAt)}` : ""}
                        {q.customer.phone ? ` · ${q.customer.phone}` : ""} · est. ~{est} min (rule-based)
                      </small>
                    </div>
                    <StatusBadge status={q.status} />
                    {q.status === "OFFERED" ? (
                      <small>Offer pending</small>
                    ) : (
                      <div className="pt-actions">
                        {q.status === "WAITING" ? (
                          <QueueAction id={q.id} action="notify" className="btn btn-ghost btn-sm">
                            <Icon name="bell" /> Table ready
                          </QueueAction>
                        ) : null}
                        <QueueAction id={q.id} action="seat" className="btn btn-sm">
                          Seated
                        </QueueAction>
                        <QueueAction
                          id={q.id}
                          action="remove"
                          className="btn btn-ghost btn-sm btn-icon"
                          title="Remove from queue?"
                          confirm={`${q.customer.name} will be taken off the queue.`}
                          confirmLabel="Remove"
                          danger
                        >
                          <Icon name="trash" />
                          <span className="sr-only">Remove {q.customer.name}</span>
                        </QueueAction>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <div className="pt-stack">
          <Card title="Walk-in waiting time" description="Diners see this with its age; it is hidden after 2 hours">
            <form action={updateWaitEstimateAction} className="pt-toolbar">
              <input type="hidden" name="back" value="/partner/queue" />
              <label htmlFor="q-wait" className="sr-only">
                Walk-in wait in minutes
              </label>
              <input id="q-wait" name="walkInWaitMin" type="number" min={0} max={300} placeholder="Minutes" defaultValue={waitFresh ? (r.walkInWaitMin ?? undefined) : undefined} style={{ width: 110 }} />
              <ConfirmSubmit className="btn" pendingLabel="Saving…">
                Update
              </ConfirmSubmit>
            </form>
            <p className="hint" style={{ margin: "8px 0 0" }}>
              Leave empty and save to clear. Per-guest estimates use queue position, compatible tables and your {r.diningMinutes}-minute table time.
            </p>
          </Card>

          <Card title="Cancellation recovery" description="Released slots offered to the queue, last 24 hours" action={<SourceTag kind="live" />} flush>
            {offers.length === 0 ? (
              <EmptyInline title="No released slots" />
            ) : (
              <ul className="pt-list">
                {offers.map((o) => (
                  <li key={o.id}>
                    <span className="pt-time">{fmtTime(o.startAt)}</span>
                    <div className="grow">
                      <strong>{o.customer.name}</strong>
                      <small>
                        Table {o.table.label} ·{" "}
                        {o.status === "PENDING" ? `expires ${fmtTime(o.expiresAt)}` : o.respondedAt ? `responded ${timeAgo(o.respondedAt, now)}` : timeAgo(o.createdAt, now)}
                      </small>
                    </div>
                    <StatusBadge status={o.status} />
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
