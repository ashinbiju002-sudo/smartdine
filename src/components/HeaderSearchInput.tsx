"use client";

import { useEffect, useRef, useState } from "react";

const PHRASES = ["Search restaurants...", "Search cuisines...", "Search dishes...", "Search dining offers..."];
// Used when the box is too narrow for the full phrases at a readable size
const SHORT = ["Restaurants...", "Cuisines...", "Dishes...", "Dining offers..."];
const EVERY_MS = 2500;
const FADE_MS = 250; // matches the ::placeholder transition in globals.css
const READABLE_PX = 12;
const SMALLEST_PX = 11;

/**
 * The header's search field. Its placeholder changes every 2.5 s with a fade, and rests while the
 * field has focus or text. The input stays uncontrolled, so the surrounding GET form is unaffected.
 */
export function HeaderSearchInput() {
  const ref = useRef<HTMLInputElement>(null);
  const [index, setIndex] = useState(0);
  const [hidden, setHidden] = useState(false);
  const [paused, setPaused] = useState(false);
  const [short, setShort] = useState(false);

  const sync = () => {
    const input = ref.current;
    if (input) setPaused(document.activeElement === input || input.value !== "");
  };

  useEffect(() => {
    sync(); // the browser may have restored text or focus before hydration
    window.addEventListener("pageshow", sync);
    return () => window.removeEventListener("pageshow", sync);
  }, []);

  useEffect(() => {
    if (paused) return;
    let fade: number | undefined;
    const timer = window.setInterval(() => {
      setHidden(true);
      window.clearTimeout(fade);
      fade = window.setTimeout(() => {
        setIndex((i) => (i + 1) % PHRASES.length);
        setHidden(false);
      }, FADE_MS);
    }, EVERY_MS);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(fade);
      setHidden(false); // never leave the placeholder invisible when stopped mid-fade
    };
  }, [paused]);

  // Fits every phrase to the box, so none is cut off and the size does not jump between them
  useEffect(() => {
    const input = ref.current;
    const ctx = document.createElement("canvas").getContext("2d");
    if (!input || !ctx) return;
    const fit = () => {
      const css = getComputedStyle(input);
      // Not clientWidth, which Chrome reports without the padding here. The clear button takes no room while empty (globals.css).
      const room = input.getBoundingClientRect().width - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) - 2;
      if (room <= 0) return; // the header search is hidden at this width
      const base = parseFloat(css.fontSize);
      ctx.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
      const sizeFor = (list: string[]) => Math.min(base, (base * room) / Math.max(...list.map((t) => ctx.measureText(t).width)));
      const full = sizeFor(PHRASES);
      const useShort = full < READABLE_PX;
      setShort(useShort);
      input.style.setProperty("--ph-size", `${Math.max(SMALLEST_PX, useShort ? sizeFor(SHORT) : full)}px`);
    };
    const ro = new ResizeObserver(fit);
    ro.observe(input);
    let live = true;
    void document.fonts?.ready.then(() => live && fit());
    return () => {
      live = false;
      ro.disconnect();
    };
  }, []);

  return (
    <input
      ref={ref}
      type="search"
      name="q"
      placeholder={(short ? SHORT : PHRASES)[index]}
      data-ph-hidden={hidden || undefined}
      aria-label="Restaurant or cuisine"
      autoComplete="off"
      onFocus={sync}
      onBlur={sync}
      onInput={sync}
    />
  );
}
