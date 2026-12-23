import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtDateTime, sp, timeAgo } from "@/lib/format";
import { MUTABLE_TYPES } from "@/lib/notify";
import {
  clearReadNotificationsAction,
  markNotificationsReadAction,
  notificationSettingsAction,
  openNotificationAction,
} from "@/app/actions/customer";
import { Icon } from "@/components/Icon";
import { ConfirmButton } from "@/components/ConfirmButton";
import { Alert, Empty, Flash, PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";

export const metadata = { title: "Notifications" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const TYPE_ICON: Record<string, string> = {
  BOOKING: "calendar",
  QUEUE: "hourglass",
  ORDER: "receipt",
  OFFER: "table",
  GROUP: "users",
  DEAL: "tag",
  REVIEW: "star",
  SYSTEM: "info",
};

export default async function NotificationsPage({ searchParams }: Props) {
  const params = await searchParams;
  const user = await requireUser();
  const tab = sp(params, "tab") === "settings" ? "settings" : sp(params, "tab") === "unread" ? "unread" : "all";
  const [items, unread, readCount] = await Promise.all([
    prisma.notification.findMany({
      where: { userId: user.id, ...(tab === "unread" ? { read: false } : {}) },
      orderBy: { createdAt: "desc" },
      take: 60,
    }),
    prisma.notification.count({ where: { userId: user.id, read: false } }),
    prisma.notification.count({ where: { userId: user.id, read: true } }),
  ]);
  const muted = new Set(user.mutedNotifications.split(",").filter(Boolean));

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle="Booking, queue, order, cancellation and deal updates"
        action={
          tab !== "settings" ? (
            <div className="row">
              {unread > 0 ? (
                <form action={markNotificationsReadAction}>
                  <SubmitButton className="btn btn-ghost btn-sm">
                    <Icon name="check" /> Mark all read
                  </SubmitButton>
                </form>
              ) : null}
              {readCount > 0 ? (
                <form action={clearReadNotificationsAction}>
                  <ConfirmButton className="btn btn-ghost btn-sm" message={`Delete ${readCount} read notification(s)?`}>
                    <Icon name="trash" /> Clear read
                  </ConfirmButton>
                </form>
              ) : null}
            </div>
          ) : null
        }
      />
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />
      <nav className="tabs" aria-label="Notification views">
        <Link href="/notifications" aria-current={tab === "all" ? "page" : undefined}>
          All
        </Link>
        <Link href="/notifications?tab=unread" aria-current={tab === "unread" ? "page" : undefined}>
          Unread {unread ? <span className="badge badge-gold">{unread}</span> : null}
        </Link>
        <Link href="/notifications?tab=settings" aria-current={tab === "settings" ? "page" : undefined}>
          <Icon name="settings" width={15} height={15} /> Settings
        </Link>
      </nav>

      {tab === "settings" ? (
        <form action={notificationSettingsAction} className="card stack-sm" style={{ maxWidth: 640 }}>
          <h2 style={{ margin: 0 }}>What should we tell you about?</h2>
          <p className="muted" style={{ margin: 0 }}>
            Booking confirmations, changes, cancellations, queue and table offers are always sent, because they affect your reservation.
          </p>
          <ul className="list">
            {MUTABLE_TYPES.map((m) => (
              <li key={m.type}>
                <label className="check" style={{ alignItems: "flex-start" }}>
                  <input type="checkbox" name="enabled" value={m.type} defaultChecked={!muted.has(m.type)} />
                  <span>
                    <strong style={{ display: "block" }}>{m.label}</strong>
                    <small>{m.hint}</small>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <SubmitButton className="btn btn-gold" style={{ justifySelf: "start" }}>
            Save settings
          </SubmitButton>
        </form>
      ) : items.length === 0 ? (
        <Empty icon="bell" title={tab === "unread" ? "You're all caught up" : "No notifications yet"} />
      ) : (
        <>
          {muted.size > 0 ? (
            <Alert tone="info">
              You have muted {[...muted].map((m) => MUTABLE_TYPES.find((x) => x.type === m)?.label.toLowerCase() ?? m.toLowerCase()).join(", ")}.{" "}
              <Link href="/notifications?tab=settings">Change</Link>
            </Alert>
          ) : null}
          <ul className="list card" style={{ padding: "6px 20px" }}>
            {items.map((n) => (
              <li key={n.id} className="row" style={{ alignItems: "flex-start", gap: 14 }}>
                <span
                  aria-hidden
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 10,
                    flex: "none",
                    display: "grid",
                    placeItems: "center",
                    background: n.read ? "var(--surface-2)" : "var(--ember-soft)",
                    color: n.read ? "var(--muted)" : "var(--ember-ink)",
                  }}
                >
                  <Icon name={TYPE_ICON[n.type] ?? "bell"} width={17} height={17} />
                </span>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row-between">
                    <strong style={{ fontWeight: n.read ? 550 : 700 }}>
                      {n.title}
                      {!n.read ? <span className="sr-only"> (unread)</span> : null}
                    </strong>
                    <small title={fmtDateTime(n.createdAt)}>{timeAgo(n.createdAt)}</small>
                  </div>
                  <p style={{ margin: "2px 0 0", color: "var(--ink-2)" }}>{n.body}</p>
                </div>
                {n.link ? (
                  <form action={openNotificationAction}>
                    <input type="hidden" name="id" value={n.id} />
                    <SubmitButton className="btn btn-ghost btn-sm">
                      Open
                    </SubmitButton>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
