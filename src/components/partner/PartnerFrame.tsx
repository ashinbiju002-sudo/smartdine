"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "../Icon";

type FrameState = { collapsed: boolean; toggleCollapsed: () => void; open: boolean; setOpen: (v: boolean) => void };
const FrameCtx = createContext<FrameState | null>(null);

function useFrame(): FrameState {
  const ctx = useContext(FrameCtx);
  if (!ctx) throw new Error("PartnerFrame context missing");
  return ctx;
}

/**
 * Client shell of the partner portal: owns the collapsed rail (remembered in a cookie so the
 * server renders it the same way) and the mobile navigation drawer.
 */
export function PartnerFrame({
  initialCollapsed,
  sidebar,
  top,
  children,
  cookiePath = "/partner",
  className = "",
}: {
  initialCollapsed: boolean;
  sidebar: ReactNode;
  top: ReactNode;
  children: ReactNode;
  /** Where the collapsed-rail cookie is scoped; the admin console reuses this frame under /admin. */
  cookiePath?: string;
  className?: string;
}) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  const toggleCollapsed = useCallback(() => {
    setCollapsed((c) => {
      const next = !c;
      document.cookie = `pt_nav=${next ? "collapsed" : "open"}; path=${cookiePath}; max-age=31536000; samesite=lax`;
      return next;
    });
  }, [cookiePath]);

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <FrameCtx.Provider value={{ collapsed, toggleCollapsed, open, setOpen }}>
      <div className={`pt-app${className ? ` ${className}` : ""}${collapsed ? " is-collapsed" : ""}${open ? " is-open" : ""}`}>
        <aside className="pt-side" id="pt-sidebar" aria-label="Partner navigation">
          {sidebar}
        </aside>
        <button type="button" className="pt-scrim-nav" aria-label="Close navigation" tabIndex={-1} onClick={() => setOpen(false)} />
        <div className="pt-main">
          {top}
          <div className="pt-content">{children}</div>
        </div>
      </div>
    </FrameCtx.Provider>
  );
}

export function CollapseButton() {
  const { collapsed, toggleCollapsed } = useFrame();
  return (
    <button type="button" className="pt-link pt-collapse" onClick={toggleCollapsed} aria-expanded={!collapsed} aria-controls="pt-sidebar" title={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
      <Icon name="sidebar" className="pt-collapse-icon" />
      <span className="pt-link-label">Collapse</span>
    </button>
  );
}

export function MenuToggle() {
  const { open, setOpen } = useFrame();
  return (
    <button type="button" className="pt-icon-btn pt-menu-toggle" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="pt-sidebar" aria-label="Open navigation">
      <Icon name="menu" />
    </button>
  );
}

/**
 * Popover on <details>: closes on outside click, Escape (returning focus to the trigger) and
 * navigation. Used for notifications, the profile menu and table row actions.
 */
export function Popover({ summary, label, className = "", panelClassName = "", children }: { summary: ReactNode; label: string; className?: string; panelClassName?: string; children: ReactNode }) {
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
    <details className={`pt-pop ${className}`} ref={ref}>
      <summary aria-label={label}>{summary}</summary>
      <div className={`pt-pop-panel ${panelClassName}`}>{children}</div>
    </details>
  );
}
