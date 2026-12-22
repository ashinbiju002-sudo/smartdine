"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./Icon";

/**
 * Explore filters. On desktop the children render inline as the sidebar (the toggle is hidden by CSS).
 * Below 900px they collapse behind a "Filters" button and open as a bottom sheet with a backdrop,
 * Escape to close and focus moved into the sheet. Without JavaScript a <noscript> style shows the
 * filters inline on phones too, so they are never unreachable.
 */
export function FilterSheet({ active, children }: { active: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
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
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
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
      <div id="filter-sheet" className={`filter-sheet${open ? " is-open" : ""}`}>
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
