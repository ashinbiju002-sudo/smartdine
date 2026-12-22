"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "../Icon";

export type PtNavItem = { href: string; label: string; icon: string; count?: number; alert?: boolean; /** Full page load: the scanner page has its own camera policy header. */ reload?: boolean };
export type PtNavGroup = { label: string; items: PtNavItem[] };

/** The single best match, so "/partner" is not also active on "/partner/menu". */
function activeHref(pathname: string, groups: PtNavGroup[]): string | undefined {
  const all = groups.flatMap((g) => g.items);
  return all
    .filter((i) => (i.href === "/partner" ? pathname === "/partner" : pathname === i.href || pathname.startsWith(`${i.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
}

export function PartnerNav({ groups }: { groups: PtNavGroup[] }) {
  const pathname = usePathname();
  const active = activeHref(pathname, groups);
  return (
    <nav className="pt-nav" aria-label="Partner sections">
      {groups.map((g) => (
        <div className="pt-nav-group" key={g.label} role="group" aria-label={g.label}>
          <span className="pt-nav-label" aria-hidden>
            {g.label}
          </span>
          {g.items.map((i) => {
            const Tag = i.reload ? "a" : Link;
            return (
            <Tag
              key={i.href}
              href={i.href}
              className="pt-link"
              aria-current={i.href === active ? "page" : undefined}
              title={i.label}
              aria-label={i.count ? `${i.label}, ${i.count}` : undefined}
            >
              <Icon name={i.icon} />
              <span className="pt-link-label">{i.label}</span>
              {i.count ? <span className={`pt-count${i.alert ? " is-alert" : ""}`}>{i.count > 99 ? "99+" : i.count}</span> : null}
            </Tag>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

/** Breadcrumb in the top bar: restaurant name, then the current section. */
export function Crumbs({ groups, root }: { groups: PtNavGroup[]; root: string }) {
  const pathname = usePathname();
  const href = activeHref(pathname, groups);
  const item = groups.flatMap((g) => g.items).find((i) => i.href === href);
  const group = groups.find((g) => g.items.some((i) => i.href === href));
  return (
    <nav className="pt-crumbs" aria-label="Breadcrumb">
      <Link href="/partner" className="pt-crumb-root">
        {root}
      </Link>
      {group && item && item.href !== "/partner" ? (
        <>
          <Icon name="chevronRight" className="pt-crumb-root pt-crumb-group" />
          <span className="pt-crumb-root pt-crumb-group pt-nowrap">{group.label}</span>
        </>
      ) : null}
      <Icon name="chevronRight" className="pt-crumb-root" />
      <strong aria-current="page">{item?.label ?? (pathname.startsWith("/partner/onboarding") ? "Register" : "Overview")}</strong>
    </nav>
  );
}
