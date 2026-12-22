import { ACTIVE_STATUSES } from "@/lib/logic/status";
import type { ReactNode } from "react";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { NavLinks, type NavItem } from "./NavLinks";
import { initials } from "./ui";

async function itemsFor(user: User): Promise<{ title: string; items: NavItem[]; exact: string[] }> {
  if (user.role === "ADMIN") {
    const [pending, reports] = await Promise.all([
      prisma.restaurant.count({ where: { status: "PENDING" } }),
      prisma.report.count({ where: { status: "OPEN" } }),
    ]);
    return {
      title: "Admin console",
      exact: ["/admin"],
      items: [
        { href: "/admin", label: "Overview", icon: "chart" },
        { href: "/admin/restaurants", label: "Restaurants", icon: "store", count: pending || undefined },
        { href: "/admin/users", label: "Users & roles", icon: "users" },
        { href: "/admin/reservations", label: "Reservations", icon: "calendar" },
        { href: "/admin/reports", label: "Reports", icon: "flag", count: reports || undefined },
        { href: "/admin/activity", label: "Activity log", icon: "activity" },
        { href: "/notifications", label: "Notifications", icon: "bell" },
      ],
    };
  }
  if (user.role === "PARTNER") {
    const r = await prisma.restaurant.findFirst({ where: { ownerId: user.id }, select: { id: true, name: true } });
    const [pendingToday, unreplied] = r
      ? await Promise.all([
          prisma.reservation.count({
            where: { restaurantId: r.id, status: "CONFIRMED", startAt: { gte: new Date(), lt: new Date(new Date().setHours(23, 59, 59, 999)) } },
          }),
          prisma.review.count({ where: { restaurantId: r.id, reply: null, comment: { not: "" } } }),
        ])
      : [0, 0];
    return {
      title: r?.name ?? "Partner",
      exact: ["/partner"],
      items: [
        { href: "/partner", label: "Overview", icon: "home" },
        { href: "/partner/reservations", label: "Reservations", icon: "calendar", count: pendingToday || undefined },
        { href: "/partner/tables", label: "Floor & tables", icon: "table" },
        { href: "/partner/menu", label: "Menu & pricing", icon: "book" },
        { href: "/partner/kitchen", label: "Kitchen", icon: "flame" },
        { href: "/partner/customers", label: "Customers", icon: "users" },
        { href: "/partner/analytics", label: "Analytics", icon: "chart" },
        { href: "/partner/reviews", label: "Reviews", icon: "star", count: unreplied || undefined },
        { href: "/partner/deals", label: "Surplus deals", icon: "tag" },
        { href: "/partner/settings", label: "Settings", icon: "settings" },
      ],
    };
  }
  const [upcoming, unread] = await Promise.all([
    prisma.reservation.count({ where: { customerId: user.id, status: { in: ACTIVE_STATUSES }, endAt: { gt: new Date() } } }),
    prisma.notification.count({ where: { userId: user.id, read: false } }),
  ]);
  return {
    title: "My dining",
    exact: ["/dashboard"],
    items: [
      { href: "/dashboard", label: "Overview", icon: "home" },
      { href: "/dashboard/reservations", label: "Reservations", icon: "calendar", count: upcoming || undefined },
      { href: "/favorites", label: "Favourites", icon: "heart" },
      { href: "/groups", label: "Group dining", icon: "users" },
      { href: "/notifications", label: "Notifications", icon: "bell", count: unread || undefined },
      { href: "/profile", label: "Profile & diet", icon: "user" },
    ],
  };
}

/** Sidebar dashboard layout (horizontal scroller on small screens). */
export async function DashShell({ user, children }: { user: User | null; children: ReactNode }) {
  if (!user) return <>{children}</>;
  const { title, items, exact } = await itemsFor(user);
  return (
    <div className="dash">
      <nav className="dash-nav" aria-label={`${title} navigation`}>
        <div className="dn-head">
          <span className="avatar">{initials(user.name)}</span>
          <span style={{ minWidth: 0 }}>
            <strong style={{ display: "block", fontSize: "0.92rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title}</strong>
            <small>{user.role === "CUSTOMER" ? user.name : user.role === "PARTNER" ? "Partner dashboard" : "Platform admin"}</small>
          </span>
        </div>
        <NavLinks items={items} exactRoots={exact} />
      </nav>
      <div className="stack" style={{ minWidth: 0 }}>
        {children}
      </div>
    </div>
  );
}
