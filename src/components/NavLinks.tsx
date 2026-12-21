"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { Icon } from "./Icon";

export type NavItem = { href: string; label: string; icon: string; count?: number };

function isActive(pathname: string, href: string, exact?: boolean): boolean {
  if (href === "/") return pathname === "/";
  if (exact) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Top / bottom / sidebar navigation with aria-current on the active link. */
export function NavLinks({ items, className, exactRoots = [] }: { items: NavItem[]; className?: string; exactRoots?: string[] }) {
  const pathname = usePathname();
  // Pick the single best (longest) match so "/partner" is not also active on "/partner/menu".
  const active = items
    .filter((i) => isActive(pathname, i.href, exactRoots.includes(i.href)))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <>
      {items.map((n) => (
        <Link key={n.href} href={n.href} className={className} aria-current={n.href === active ? "page" : undefined}>
          <Icon name={n.icon} />
          <span>{n.label}</span>
          {n.count ? <span className="count">{n.count}</span> : null}
        </Link>
      ))}
    </>
  );
}

/** Account dropdown built on <details>; closes on navigation, outside click and Escape. */
export function UserMenu({ children, summary }: { children: ReactNode; summary: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const pathname = usePathname();
  useEffect(() => {
    if (ref.current) ref.current.open = false;
  }, [pathname]);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && ref.current?.open) {
        ref.current.open = false;
        ref.current.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("click", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  return (
    <details className="user-menu" ref={ref}>
      <summary aria-label="Account menu">{summary}</summary>
      <div className="menu">{children}</div>
    </details>
  );
}
