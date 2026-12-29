import Link from "next/link";
import { SubmitButton } from "@/components/SubmitButton";
import type { ReactNode } from "react";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { logoutAction } from "@/app/actions/auth";
import { timeAgo } from "@/lib/format";
import { operatingStatus } from "@/lib/partner/status";
import { kitchenOrderWindow, startOfDay } from "@/lib/logic/time";
import { Icon, LogoMark } from "../Icon";
import { initials, VerifiedBadge } from "../ui";
import { CollapseButton, MenuToggle, PartnerFrame, Popover } from "./PartnerFrame";
import { Crumbs, PartnerNav, type PtNavGroup } from "./PartnerNav";
import { openQueueWhere } from "@/lib/services/queue";

/** Full-viewport partner portal: grouped sidebar, top bar and the page. */
export async function PartnerShell({ user, collapsed, children }: { user: User; collapsed: boolean; children: ReactNode }) {
  const now = new Date();
  const r = await prisma.restaurant.findFirst({
    where: { ownerId: user.id },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, status: true, acceptingBookings: true, openTime: true, closeTime: true, imageUrl: true, area: true, verifiedAt: true },
  });
  const dayEnd = new Date(startOfDay(now).getTime() + 86_400_000);
  const [toArrive, queue, kitchen, unreplied, liveDeals, notes, unread] = await Promise.all([
    r ? prisma.reservation.count({ where: { restaurantId: r.id, status: "CONFIRMED", startAt: { gte: new Date(now.getTime() - 3 * 3_600_000), lt: dayEnd } } }) : 0,
    r ? prisma.waitlistEntry.count({ where: { restaurantId: r.id, ...openQueueWhere(now) } }) : 0,
    r ? prisma.order.count({ where: { restaurantId: r.id, status: { in: ["CONFIRMED", "PREPARING"] }, ...kitchenOrderWindow(now) } }) : 0,
    r ? prisma.review.count({ where: { restaurantId: r.id, reply: null, comment: { not: "" } } }) : 0,
    r ? prisma.surplusDeal.count({ where: { restaurantId: r.id, active: true, expiresAt: { gt: now } } }) : 0,
    prisma.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 6 }),
    prisma.notification.count({ where: { userId: user.id, read: false } }),
  ]);

  const groups: PtNavGroup[] = r
    ? [
        {
          label: "Workspace",
          items: [
            { href: "/partner", label: "Overview", icon: "dashboard" },
            { href: "/partner/scan", label: "Scan QR", icon: "scan", reload: true },
            { href: "/partner/reservations", label: "Reservations", icon: "calendar", count: toArrive },
            { href: "/partner/tables", label: "Floor & Tables", icon: "table" },
            { href: "/partner/interior", label: "Interior", icon: "layers" },
            { href: "/partner/queue", label: "Walk-in Queue", icon: "hourglass", count: queue, alert: queue > 0 },
          ],
        },
        {
          label: "Restaurant operations",
          items: [
            { href: "/partner/menu", label: "Menu & Pricing", icon: "book" },
            { href: "/partner/kitchen", label: "Kitchen", icon: "chef", count: kitchen, alert: kitchen > 0 },
            { href: "/partner/deals", label: "Surplus Deals", icon: "leaf", count: liveDeals },
          ],
        },
        {
          label: "Business management",
          items: [
            { href: "/partner/customers", label: "Customers", icon: "users" },
            { href: "/partner/analytics", label: "Analytics", icon: "chart" },
            { href: "/partner/reviews", label: "Reviews", icon: "star", count: unreplied, alert: unreplied > 0 },
          ],
        },
        {
          label: "Preferences",
          items: [
            { href: "/partner/verification", label: "Verification", icon: "shield" },
            { href: "/partner/plan", label: "Plan & Billing", icon: "wallet" },
            { href: "/partner/settings", label: "Settings", icon: "settings" },
            { href: "/partner/help", label: "Help & Support", icon: "help" },
          ],
        },
      ]
    : [{ label: "Get started", items: [{ href: "/partner/onboarding", label: "Register restaurant", icon: "store" }, { href: "/partner/verification", label: "Application status", icon: "shield" }] }];

  const op = r ? operatingStatus(r, now) : null;
  const firstName = user.name.split(" ")[0];

  const sidebar = (
    <>
      <div className="pt-side-head">
        <Link href="/partner" className="pt-logo" aria-label="SmartDine Partner, overview">
          <LogoMark className="pt-logo-mark" size={30} />
          <span className="pt-logo-text">
            <span className="brand-name">
              Smart<span className="brand-accent">Dine</span>
            </span>
            <small>Partner portal</small>
          </span>
        </Link>
      </div>
      {r ? (
        <div className="pt-rest" title={r.name}>
          <span className="pt-rest-avatar" aria-hidden>
            {initials(r.name)}
          </span>
          <span className="pt-rest-info">
            <strong>{r.name}</strong>
            <span>
              <span className="status-dot" style={{ color: op?.state === "open" ? "var(--st-available)" : op?.state === "paused" ? "var(--st-occupied)" : "var(--st-inactive)" }} aria-hidden />
              {op?.label}
              {r.area ? ` · ${r.area}` : ""}
            </span>
            <VerifiedBadge r={r} />
          </span>
        </div>
      ) : null}
      <PartnerNav groups={groups} />
      <div className="pt-side-foot">
        <CollapseButton />
        <form action={logoutAction}>
          <SubmitButton className="pt-link" title="Sign out">
            <Icon name="logout" />
            <span className="pt-link-label">Sign out</span>
          </SubmitButton>
        </form>
      </div>
    </>
  );

  const top = (
    <header className="pt-top">
      <MenuToggle />
      <Crumbs groups={groups} root={r?.name ?? "Partner"} />
      <div className="pt-top-right">
        {r ? (
          <form action="/partner/customers" method="get" className="pt-search" role="search">
            <Icon name="search" />
            <label htmlFor="pt-q" className="sr-only">
              Search guests by name or phone
            </label>
            <input id="pt-q" type="search" name="q" placeholder="Search guests" autoComplete="off" />
          </form>
        ) : null}
        <span className="pt-date">{now.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}</span>
        {op ? (
          <Link href="/partner/settings#availability" className={`pt-open is-${op.state === "unlisted" ? "closed" : op.state}`} title={`${op.label} · ${op.detail}`}>
            <span className="pt-open-text">{op.label}</span>
            <span className="sr-only"> · {op.detail}. Change availability in settings.</span>
          </Link>
        ) : null}
        {r ? (
          // A plain link: the scanner page needs its own response headers to open the camera.
          <a href="/partner/scan" className="pt-icon-btn pt-scan-btn" aria-label="Scan customer QR" title="Scan customer QR">
            <Icon name="scan" />
          </a>
        ) : null}
        <Popover
          label={`Notifications, ${unread} unread`}
          panelClassName="wide"
          summary={
            <span className="pt-icon-btn" aria-hidden>
              <Icon name="bell" />
              {unread > 0 ? <span className="pt-dot">{unread > 9 ? "9+" : unread}</span> : null}
            </span>
          }
        >
          <div className="pt-pop-head">
            <strong>Notifications</strong>
            {unread ? <span className="badge badge-gold">{unread} unread</span> : null}
          </div>
          {notes.length === 0 ? (
            <div className="pt-empty-inline">
              <strong>You are all caught up</strong>
              New bookings, cancellations and reviews appear here.
            </div>
          ) : (
            <ul className="pt-notes">
              {notes.map((n) => (
                <li key={n.id} className={n.read ? "" : "unread"}>
                  <a href={n.link ?? "/notifications"}>
                    <i aria-hidden />
                    <span>
                      <strong>{n.title}</strong>
                      <span>{n.body}</span>
                      <small>{timeAgo(n.createdAt, now)}</small>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
          <div className="pt-pop-foot">
            <Link href="/notifications">View all notifications</Link>
          </div>
        </Popover>
        <Popover
          label="Account menu"
          summary={
            <span className="pt-profile-sum" aria-hidden>
              <span className="pt-avatar">{initials(user.name)}</span>
              <span className="pt-name">{firstName}</span>
              <Icon name="chevronDown" />
            </span>
          }
        >
          <div className="pt-pop-head" style={{ display: "block", margin: "-6px -6px 6px", padding: "10px 12px" }}>
            <strong style={{ display: "block" }}>{user.name}</strong>
            <small style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis" }}>{user.email}</small>
          </div>
          {r ? (
            <>
              <Link className="pt-pop-item" href="/partner/settings">
                <Icon name="settings" /> Restaurant settings
              </Link>
              {r.status === "APPROVED" ? (
                <Link className="pt-pop-item" href={`/restaurants/${r.id}`}>
                  <Icon name="external" /> View public page
                </Link>
              ) : null}
            </>
          ) : null}
          <Link className="pt-pop-item" href="/notifications?tab=settings">
            <Icon name="bell" /> Notification preferences
          </Link>
          <Link className="pt-pop-item" href="/partner/help">
            <Icon name="help" /> Help & support
          </Link>
          <div className="pt-pop-sep" />
          <form action={logoutAction}>
            <SubmitButton className="pt-pop-item danger">
              <Icon name="logout" /> Sign out
            </SubmitButton>
          </form>
        </Popover>
      </div>
    </header>
  );

  return (
    <PartnerFrame initialCollapsed={collapsed} sidebar={sidebar} top={top}>
      {children}
    </PartnerFrame>
  );
}
