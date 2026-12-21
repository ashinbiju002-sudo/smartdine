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
const MIN_VISIBLE_MS = 1600; // the draw-on settles at ~1.4 s; this stops fast loads from flashing it
const FAILSAFE_MS = 6000; // always reveal the page by now, even if `load` never fires
const EXIT_MS = 700;

/** Runs before first paint. Kept tiny and defensive: any error simply means no preloader. */
export const PRELOADER_SCRIPT = `try{if(!sessionStorage.getItem("${STORAGE_KEY}")&&!matchMedia("(prefers-reduced-motion: reduce)").matches){document.documentElement.classList.add("sd-preload");sessionStorage.setItem("${STORAGE_KEY}","1")}}catch(e){}`;

export function Preloader() {
  useEffect(() => {
    const root = document.documentElement;
    if (!root.classList.contains("sd-preload")) return;

    let done = false;
    const timers: number[] = [];
    const hide = () => {
      if (done) return;
      done = true;
      root.classList.add("sd-preload-out");
      timers.push(window.setTimeout(() => root.classList.remove("sd-preload", "sd-preload-out"), EXIT_MS));
    };
    // performance.now() counts from navigation start, so the hold is measured from the first request.
    const hideAfterHold = () => timers.push(window.setTimeout(hide, Math.max(0, MIN_VISIBLE_MS - performance.now())));

    timers.push(window.setTimeout(hide, Math.max(0, FAILSAFE_MS - performance.now())));
    if (document.readyState === "complete") hideAfterHold();
    else window.addEventListener("load", hideAfterHold, { once: true });

    return () => {
      window.removeEventListener("load", hideAfterHold);
      timers.forEach((t) => window.clearTimeout(t));
    };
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
