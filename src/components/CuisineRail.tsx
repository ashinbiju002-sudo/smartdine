"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

export type CuisineItem = { label: string; count: number; image: string; photo: boolean };

const INTERVAL = 1500;
/** How long the row rests after someone scrolls it by hand. */
const REST = 3000;
/** All cuisines can fit on a wide screen, so the row is repeated to always have somewhere to scroll. */
const COPIES = 3;

/**
 * Homepage cuisine row: moves on by one dish every 1.5 seconds and loops without a visible jump.
 * It waits while the tab is hidden, keyboard focus is inside or someone is scrolling it by hand,
 * and stays a plain scrollable row for people who prefer reduced motion.
 */
export function CuisineRail({ items }: { items: CuisineItem[] }) {
  const rail = useRef<HTMLDivElement>(null);
  const [auto, setAuto] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setAuto(!mq.matches && items.length > 1);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, [items.length]);

  useEffect(() => {
    const el = rail.current;
    if (!auto || !el) return;
    let touched = -REST;
    const touch = () => {
      touched = performance.now();
    };
    const id = window.setInterval(() => {
      if (document.visibilityState !== "visible" || el.querySelector(":focus-visible")) return;
      if (performance.now() - touched < REST) return;
      const [first, second] = el.children as unknown as HTMLElement[];
      const step = second.offsetLeft - first.offsetLeft;
      const loop = step * items.length;
      // The copies look identical, so stepping back by whole loops cannot be seen.
      const left = el.scrollLeft % loop;
      if (left !== el.scrollLeft) el.scrollTo({ left, behavior: "instant" });
      el.scrollTo({ left: (Math.round(left / step) + 1) * step, behavior: "smooth" });
    }, INTERVAL);
    const events = ["wheel", "touchstart", "touchmove", "touchend"] as const;
    events.forEach((e) => el.addEventListener(e, touch, { passive: true }));
    return () => {
      window.clearInterval(id);
      events.forEach((e) => el.removeEventListener(e, touch));
    };
  }, [auto, items.length]);

  return (
    <div className="cuisine-rail" role="list" ref={rail}>
      {Array.from({ length: auto ? COPIES : 1 }, (_, copy) =>
        items.map((c) => (
          <Link
            key={`${copy}-${c.label}`}
            role="listitem"
            href={`/restaurants?cuisine=${encodeURIComponent(c.label)}`}
            className="cuisine-chip"
            aria-hidden={copy > 0 || undefined}
            tabIndex={copy > 0 ? -1 : undefined}
            prefetch={copy > 0 ? false : undefined}
          >
            <span className="cuisine-plate" aria-hidden>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={c.image} alt="" loading="lazy" className={c.photo ? "is-photo" : undefined} />
            </span>
            <strong>{c.label}</strong>
            <small>
              {c.count} restaurant{c.count === 1 ? "" : "s"}
            </small>
          </Link>
        )),
      )}
    </div>
  );
}
