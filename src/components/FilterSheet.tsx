"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./Icon";

/**
 * Explore filters. On desktop the children render inline as the sidebar (the toggle is hidden by CSS).
 * Below 900px they collapse behind a "Filters" button and open as a bottom sheet with a backdrop,
 * Escape to close and focus kept in the sheet: everything behind it is inert while it is open. Without JavaScript a <noscript> style shows the
 * filters inline on phones too, so they are never unreachable.
 */
export function FilterSheet({ active, children }: { active: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.querySelector<HTMLElement>("input, select, button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    const btn = toggle.current;
    // Every element beside the sheet or beside one of its ancestors, up to <body>.
    const behind: HTMLElement[] = [];
    for (let el: HTMLElement | null = sheet.current; el && el !== document.body; el = el.parentElement) {
      for (const other of el.parentElement?.children ?? []) {
        if (other !== el && other instanceof HTMLElement && !other.inert) behind.push(other);
      }
    }
    behind.forEach((el) => (el.inert = true));
    // At 900px the sheet becomes the sidebar (globals.css), so the page must work again.
    const wide = window.matchMedia("(min-width: 900px)");
    const onWide = () => setOpen(false);
    wide.addEventListener("change", onWide);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
      wide.removeEventListener("change", onWide);
      behind.forEach((el) => (el.inert = false));
      btn?.focus();
    };
  }, [open]);

  return (
    <>
      <noscript>
        <style>{`.filter-sheet{display:block!important;position:static!important}.filter-toggle{display:none!important}`}</style>
      </noscript>
      <button ref={toggle} type="button" className="btn btn-ghost filter-toggle" aria-expanded={open} aria-controls="filter-sheet" onClick={() => setOpen(true)}>
        <Icon name="filter" width={16} height={16} /> Filters
        {active ? <span className="filter-count">{active}</span> : null}
      </button>
      <div ref={sheet} id="filter-sheet" className={`filter-sheet${open ? " is-open" : ""}`}>
        <div className="filter-sheet-backdrop" aria-hidden onClick={() => setOpen(false)} />
        <div ref={panel} className="filter-sheet-panel" {...(open ? { role: "dialog", "aria-modal": true, "aria-label": "Filters" } : {})}>
          <button type="button" className="icon-btn filter-sheet-close" aria-label="Close filters" onClick={() => setOpen(false)}>
            <Icon name="x" />
          </button>
          {children}
        </div>
      </div>
    </>
  );
}
