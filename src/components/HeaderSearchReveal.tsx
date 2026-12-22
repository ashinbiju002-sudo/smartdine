"use client";

import { useEffect } from "react";

/**
 * Homepage only: while the booking panel (`target`) is on screen, the header's compact search
 * would duplicate it, so <html> gets `sd-booking-visible` and the CSS hides the header search.
 * Scrolling past the panel removes the class and the compact search fades in. Without
 * IntersectionObserver (or without JS) the header search simply stays visible.
 */
export function HeaderSearchReveal({ target }: { target: string }) {
  useEffect(() => {
    const el = document.querySelector(target);
    const root = document.documentElement;
    if (!el || typeof IntersectionObserver === "undefined") return;
    // The sticky header covers the top 72px, so a panel hidden under it counts as scrolled past.
    const io = new IntersectionObserver(([entry]) => root.classList.toggle("sd-booking-visible", entry.isIntersecting), {
      rootMargin: "-72px 0px 0px 0px",
    });
    io.observe(el);
    return () => {
      io.disconnect();
      root.classList.remove("sd-booking-visible");
    };
  }, [target]);
  return null;
}
