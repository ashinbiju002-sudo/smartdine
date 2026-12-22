"use client";

import { useEffect } from "react";

/**
 * "Table confirmed" preloader: the tray draws on, the cloche dome traces over it, the knob drops
 * in and the confirmation check is drawn into the dome. On exit the lid lifts away to reveal the page.
 *
 * Shown on the first full page load of a browser session only. PRELOADER_SCRIPT (inlined in <head>)
 * adds `sd-preload` to <html> before first paint; without JavaScript, or with reduced motion, the
 * class is never added and the overlay stays `display: none`. The overlay is fixed and only fades,
 * so it never shifts layout. Client-side navigation keeps the root layout mounted, so it never replays.
 */

const STORAGE_KEY = "sd-preloaded";
const MIN_VISIBLE_MS = 1000; // the draw-on settles at ~0.95 s; this stops fast loads from flashing it
const FAILSAFE_MS = 2000; // always reveal the page by now, even if the app bundle is still loading
const EXIT_MS = 450;

/**
 * Runs before first paint. Kept tiny and defensive: any error simply means no preloader.
 * The failsafe lives here, not in React, so a slow bundle (dev mode, slow mobile networks) cannot hold the overlay.
 */
export const PRELOADER_SCRIPT = `try{if(!sessionStorage.getItem("${STORAGE_KEY}")&&!matchMedia("(prefers-reduced-motion: reduce)").matches){var r=document.documentElement;r.classList.add("sd-preload");sessionStorage.setItem("${STORAGE_KEY}","1");setTimeout(function(){if(!r.classList.contains("sd-preload")||r.classList.contains("sd-preload-out"))return;r.classList.add("sd-preload-out");setTimeout(function(){r.classList.remove("sd-preload","sd-preload-out")},${EXIT_MS})},${FAILSAFE_MS})}}catch(e){}`;

export function Preloader() {
  useEffect(() => {
    const root = document.documentElement;
    if (!root.classList.contains("sd-preload")) return;

    const timers: number[] = [];
    const hide = () => {
      if (!root.classList.contains("sd-preload") || root.classList.contains("sd-preload-out")) return;
      root.classList.add("sd-preload-out");
      timers.push(window.setTimeout(() => root.classList.remove("sd-preload", "sd-preload-out"), EXIT_MS));
    };
    // The page is interactive once this effect runs (hydration done), so don't wait for images and fonts (`load`).
    // performance.now() counts from navigation start, so the hold is measured from the first request.
    timers.push(window.setTimeout(hide, Math.max(0, MIN_VISIBLE_MS - performance.now())));

    return () => timers.forEach((t) => window.clearTimeout(t));
  }, []);

  return (
    <div className="preloader" aria-hidden="true">
      <div className="pl-stage">
        <svg className="pl-mark" viewBox="0 0 40 34" focusable="false">
          {/* tray */}
          <path className="pl-tray" d="M3 31H37" pathLength={1} />
          {/* lid: dome outline, dome fill, check, knob; lifted as one on exit */}
          <g className="pl-lid">
            <path className="pl-dome-line" d="M3 26A17 17 0 0 1 37 26" pathLength={1} />
            <path className="pl-dome-fill" d="M3 26A17 17 0 0 1 37 26Z" />
            <path className="pl-check" d="M12.5 18L17 22.5L26 13.5" pathLength={1} />
            <circle className="pl-knob" cx="20" cy="6.5" r="3.5" />
          </g>
        </svg>
        <p className="pl-word">
          Smart<span>Dine</span>
        </p>
      </div>
    </div>
  );
}
