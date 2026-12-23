import Link from "next/link";
import { SubmitButton } from "@/components/SubmitButton";
import type { ReactNode } from "react";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { logoutAction } from "@/app/actions/auth";
import { Icon, LogoMark } from "../Icon";
import { initials } from "../ui";
import { CollapseButton, MenuToggle, PartnerFrame, Popover } from "../partner/PartnerFrame";
import { Crumbs, PartnerNav, type PtNavGroup } from "../partner/PartnerNav";

/**
 * Admin console shell. Reuses the partner portal frame (sidebar, top bar, collapse, mobile drawer)
 * with the blue diner accent, so the console reads as its own workspace rather than part of the
 * diner site.
 */
export async function AdminShell({ user, collapsed, children }: { user: User; collapsed: boolean; children: ReactNode }) {
  const now = new Date();
  const [pending, reports, unread] = await Promise.all([
    prisma.partnerApplication.count({ where: { status: "PENDING" } }),
    prisma.report.count({ where: { status: "OPEN" } }),
    prisma.notification.count({ where: { userId: user.id, read: false } }),
  ]);

  const groups: PtNavGroup[] = [
    {
      label: "Platform",
      items: [
        { href: "/admin", label: "Overview", icon: "chart" },
        { href: "/admin/restaurants", label: "Restaurants", icon: "store" },
        { href: "/admin/users", label: "Users & roles", icon: "users" },
        { href: "/admin/reservations", label: "Reservations", icon: "calendar" },
      ],
    },
    {
      label: "Trust & safety",
      items: [
        { href: "/admin/verification", label: "Partner verification", icon: "shield", count: pending, alert: pending > 0 },
        { href: "/admin/reports", label: "Reports", icon: "flag", count: reports, alert: reports > 0 },
        { href: "/admin/activity", label: "Activity log", icon: "activity" },
      ],
    },
  ];

  const sidebar = (
    <>
      <div className="pt-side-head">
        <Link href="/admin" className="pt-logo" aria-label="SmartDine admin console, overview">
          <LogoMark className="pt-logo-mark" size={30} />
          <span className="pt-logo-text">
            <span className="brand-name">
              Smart<span className="brand-accent">Dine</span>
            </span>
            <small>Admin console</small>
          </span>
        </Link>
      </div>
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
      <Crumbs groups={groups} root="Admin" />
      <div className="pt-top-right">
        <span className="pt-date">{now.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}</span>
        <Link href="/notifications" className="pt-icon-btn" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}>
          <Icon name="bell" />
          {unread ? <span className="pt-dot">{unread > 9 ? "9+" : unread}</span> : null}
        </Link>
        <Popover
          label="Account menu"
          summary={
            <span className="pt-profile-sum" aria-hidden>
              <span className="pt-avatar">{initials(user.name)}</span>
              <span className="pt-name">{user.name.split(" ")[0]}</span>
              <Icon name="chevronDown" />
            </span>
          }
        >
          <div className="pt-pop-head" style={{ display: "block", margin: "-8px -8px 8px", padding: "12px" }}>
            <strong style={{ display: "block" }}>{user.name}</strong>
            <small style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis" }}>{user.email}</small>
          </div>
          <Link className="pt-pop-item" href="/notifications?tab=settings">
            <Icon name="bell" /> Notification preferences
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
    <PartnerFrame initialCollapsed={collapsed} sidebar={sidebar} top={top} cookiePath="/admin" className="pt-admin">
      {children}
    </PartnerFrame>
  );
}
