import Link from "next/link";
import { SubmitButton } from "@/components/SubmitButton";
import { ButtonLink } from "@/components/ButtonLink";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { logoutAction } from "@/app/actions/auth";
import { Icon, Logo } from "./Icon";
import { NavLinks, UserMenu, type NavItem } from "./NavLinks";
import { initials } from "./ui";

function navFor(role: string | null): NavItem[] {
  if (role === "PARTNER") {
    return [
      { href: "/partner", label: "Dashboard", icon: "dashboard" },
      { href: "/partner/reservations", label: "Reservations", icon: "calendar" },
      { href: "/partner/kitchen", label: "Kitchen", icon: "chef" },
      { href: "/partner/analytics", label: "Analytics", icon: "chart" },
    ];
  }
  if (role === "ADMIN") {
    return [
      { href: "/admin", label: "Overview", icon: "dashboard" },
      { href: "/admin/restaurants", label: "Restaurants", icon: "store" },
      { href: "/admin/users", label: "Users", icon: "users" },
      { href: "/admin/reservations", label: "Reservations", icon: "calendar" },
      { href: "/admin/activity", label: "Activity", icon: "activity" },
    ];
  }
  return [
    { href: "/restaurants", label: "Explore", icon: "compass" },
    { href: "/map", label: "Map", icon: "map" },
    { href: "/autopilot", label: "Autopilot", icon: "route" },
    { href: "/deals", label: "Deals", icon: "tag" },
    { href: "/groups", label: "Groups", icon: "users" },
    { href: "/assistant", label: "Assistant", icon: "chat" },
  ];
}

function bottomFor(role: string | null): NavItem[] {
  if (role === "PARTNER") {
    return [
      { href: "/partner", label: "Today", icon: "dashboard" },
      { href: "/partner/reservations", label: "Bookings", icon: "calendar" },
      { href: "/partner/tables", label: "Floor", icon: "table" },
      { href: "/partner/kitchen", label: "Kitchen", icon: "chef" },
      { href: "/partner/analytics", label: "Insights", icon: "chart" },
    ];
  }
  if (role === "ADMIN") {
    return [
      { href: "/admin", label: "Overview", icon: "dashboard" },
      { href: "/admin/restaurants", label: "Listings", icon: "store" },
      { href: "/admin/users", label: "Users", icon: "users" },
      { href: "/admin/activity", label: "Activity", icon: "activity" },
    ];
  }
  return [
    { href: "/", label: "Home", icon: "home" },
    { href: "/restaurants", label: "Explore", icon: "compass" },
    { href: "/map", label: "Map", icon: "map" },
    { href: "/autopilot", label: "Autopilot", icon: "route" },
    role ? { href: "/dashboard", label: "My dining", icon: "calendar" } : { href: "/login", label: "Sign in", icon: "user" },
  ];
}

export async function SiteHeader() {
  const user = await getCurrentUser();
  const unread = user ? await prisma.notification.count({ where: { userId: user.id, read: false } }) : 0;
  const role = user?.role ?? null;
  const roleLabel = role === "PARTNER" ? "Restaurant partner" : role === "ADMIN" ? "Administrator" : "Diner";
  const diner = role !== "PARTNER" && role !== "ADMIN";
  // Areas that have a listed restaurant, for the header's location picker
  const areas = diner
    ? (await prisma.restaurant.findMany({ where: { status: "APPROVED" }, select: { area: true }, distinct: ["area"], orderBy: { area: "asc" } })).map((a) => a.area)
    : [];

  return (
    <>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className="site-header">
        <div className="container bar">
          <Link href={role === "PARTNER" ? "/partner" : role === "ADMIN" ? "/admin" : "/"} className="brand" aria-label="SmartDine home">
            <Logo />
          </Link>
          <nav className="nav" aria-label="Main">
            <NavLinks items={navFor(role)} exactRoots={["/partner", "/admin"]} />
          </nav>
          {diner ? (
            <form action="/restaurants" method="get" className="header-search" role="search" aria-label="Search restaurants">
              <label className="hs-loc">
                <Icon name="pin" />
                <span className="sr-only">Area</span>
                <select name="area" defaultValue="">
                  <option value="">All Kochi</option>
                  {areas.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </label>
              <input type="search" name="q" placeholder="Restaurant or cuisine" aria-label="Restaurant or cuisine" autoComplete="off" />
              <SubmitButton aria-label="Search">
                <Icon name="search" />
              </SubmitButton>
            </form>
          ) : null}
          <div className="header-right">
            {user ? (
              <>
                <Link href="/notifications" className="icon-btn" aria-label={`Notifications, ${unread} unread`}>
                  <Icon name="bell" />
                  {unread > 0 ? <span className="dot">{unread > 9 ? "9+" : unread}</span> : null}
                </Link>
                <UserMenu
                  summary={
                    <>
                      <span className="avatar">{initials(user.name)}</span>
                      <span className="name-label">{user.name.split(" ")[0]}</span>
                      <Icon name="chevronDown" width={14} height={14} />
                    </>
                  }
                >
                  <div className="menu-head">
                    <strong>{user.name}</strong>
                    <small>{user.email}</small>
                    <span className="role-tag">{roleLabel}</span>
                  </div>
                  {role === "CUSTOMER" ? (
                    <>
                      <Link href="/dashboard">
                        <Icon name="dashboard" /> My dining
                      </Link>
                      <Link href="/dashboard/reservations">
                        <Icon name="calendar" /> Reservations
                      </Link>
                      <Link href="/favorites">
                        <Icon name="heart" /> Favourites
                      </Link>
                      <Link href="/profile">
                        <Icon name="settings" /> Profile &amp; preferences
                      </Link>
                    </>
                  ) : role === "PARTNER" ? (
                    <>
                      <Link href="/partner">
                        <Icon name="dashboard" /> Partner dashboard
                      </Link>
                      <Link href="/partner/settings">
                        <Icon name="settings" /> Restaurant settings
                      </Link>
                    </>
                  ) : (
                    <>
                      <Link href="/admin">
                        <Icon name="shield" /> Admin console
                      </Link>
                      <Link href="/restaurants">
                        <Icon name="compass" /> View public listings
                      </Link>
                    </>
                  )}
                  <Link href="/notifications">
                    <Icon name="bell" /> Notifications{unread ? ` (${unread})` : ""}
                  </Link>
                  <form action={logoutAction}>
                    <SubmitButton>
                      <Icon name="logout" /> Sign out
                    </SubmitButton>
                  </form>
                </UserMenu>
              </>
            ) : (
              <>
                <Link href="/login" className="header-link">
                  Sign in
                </Link>
                <ButtonLink href="/register" className="btn btn-gold btn-sm">
                  Join free
                </ButtonLink>
              </>
            )}
          </div>
        </div>
      </header>
      <nav className="bottom-nav" aria-label="Quick">
        <NavLinks items={bottomFor(role)} exactRoots={["/", "/partner", "/admin"]} />
      </nav>
    </>
  );
}
