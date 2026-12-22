"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { HERO_DISHES } from "@/lib/hero-content";
import { Icon } from "./Icon";

/*
 * Home banner: terracotta, condensed display type on the left, cut-out dishes on the right.
 * The dishes are the same local cut-outs the occasion table uses (scripts/build-hero-table.py).
 * Three slides, one per thing SmartDine does; autoplay pauses on hover, focus, when the tab is
 * hidden, on request, and never runs for people who prefer reduced motion.
 */

type Plate = { dish: keyof typeof HERO_DISHES; x: string; y: string; w: string; r?: string; d?: string };
type Slide = {
  title: string[];
  sub: string;
  primary: { label: string; href: string };
  secondary: { label: string; href: string };
  plates: Plate[];
};

const SLIDES: Slide[] = [
  {
    title: ["Kochi's", "tables,", "live"],
    sub: "Real availability from every partner restaurant. Book, pre‑order and pay the deposit in one go.",
    primary: { label: "Explore restaurants", href: "/restaurants" },
    secondary: { label: "Ask SmartDine AI", href: "/assistant" },
    plates: [
      { dish: "kerala", x: "2%", y: "6%", w: "54%", r: "-6deg" },
      { dish: "biryani", x: "50%", y: "0%", w: "44%", r: "8deg", d: "0.08s" },
      { dish: "prawn", x: "40%", y: "46%", w: "46%", r: "-3deg", d: "0.16s" },
    ],
  },
  {
    title: ["Your budget.", "Your table.", "Planned."],
    sub: "Give Autopilot your budget, party size and time. It ranks restaurants and builds the meal, with every score explained.",
    primary: { label: "Plan with Autopilot", href: "/autopilot" },
    secondary: { label: "Compare restaurants", href: "/compare" },
    plates: [
      { dish: "pizza", x: "0%", y: "10%", w: "52%", r: "4deg" },
      { dish: "pasta", x: "48%", y: "2%", w: "44%", r: "-8deg", d: "0.08s" },
      { dish: "salad", x: "36%", y: "48%", w: "44%", r: "6deg", d: "0.16s" },
    ],
  },
  {
    title: ["Good food.", "Fair price.", "Zero waste."],
    sub: "Restaurants list unsold, freshly prepared dishes at a discount. Reserve a portion and pick it up in its window.",
    primary: { label: "See today's deals", href: "/deals" },
    secondary: { label: "Group dining", href: "/groups" },
    plates: [
      { dish: "grill", x: "4%", y: "8%", w: "50%", r: "-4deg" },
      { dish: "dessert", x: "56%", y: "4%", w: "32%", r: "10deg", d: "0.08s" },
      { dish: "coffee", x: "60%", y: "52%", w: "24%", r: "-6deg", d: "0.16s" },
      { dish: "tea", x: "30%", y: "60%", w: "24%", r: "4deg", d: "0.24s" },
    ],
  },
];

const INTERVAL = 7000;

export function HomeBanner() {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false); // user asked to stop
  const [hold, setHold] = useState(false); // hover or focus inside
  const [reduced, setReduced] = useState(true);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const go = useCallback((i: number) => setIndex((i + SLIDES.length) % SLIDES.length), []);

  useEffect(() => {
    if (paused || hold || reduced) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") setIndex((i) => (i + 1) % SLIDES.length);
    }, INTERVAL);
    return () => window.clearInterval(id);
  }, [paused, hold, reduced]);

  return (
    <section
      className="hb"
      aria-roledescription="carousel"
      aria-label="SmartDine highlights"
      onMouseEnter={() => setHold(true)}
      onMouseLeave={() => setHold(false)}
      onFocus={() => setHold(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHold(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") go(index + 1);
        if (e.key === "ArrowLeft") go(index - 1);
      }}
    >
      <div className="hb-track">
        {SLIDES.map((s, i) => {
          const active = i === index;
          const Heading = i === 0 ? "h1" : "h2";
          return (
            <div
              key={s.title.join(" ")}
              className={`hb-slide${active ? " is-active" : ""}`}
              role="group"
              aria-roledescription="slide"
              aria-label={`${i + 1} of ${SLIDES.length}`}
              aria-hidden={!active}
              inert={!active}
            >
              <div>
                <Heading className="hb-title">
                  {s.title.map((line) => (
                    <span key={line}>{line}</span>
                  ))}
                </Heading>
                <p className="hb-sub">{s.sub}</p>
                <div className="hb-actions">
                  <Link href={s.primary.href} className="hb-cta hb-cta-primary">
                    {s.primary.label} <Icon name="arrowRight" />
                  </Link>
                  <Link href={s.secondary.href} className="hb-cta hb-cta-ghost">
                    {s.secondary.label}
                  </Link>
                </div>
              </div>
              <div className="hb-art" aria-hidden>
                {s.plates.map((p) => (
                  <span
                    key={p.dish}
                    className="hb-dish"
                    style={{ "--x": p.x, "--y": p.y, "--w": p.w, "--r": p.r ?? "0deg", "--d": p.d ?? "0s" } as React.CSSProperties}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={HERO_DISHES[p.dish].image} alt="" loading={i === 0 ? "eager" : "lazy"} decoding="async" />
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div className="hb-nav">
        <div className="hb-dots" role="group" aria-label="Choose a slide">
          {SLIDES.map((s, i) => (
            <button
              key={i}
              type="button"
              className="hb-dot"
              aria-label={`Slide ${i + 1}: ${s.title.join(" ")}`}
              aria-current={i === index ? "true" : undefined}
              onClick={() => go(i)}
            />
          ))}
        </div>
        {!reduced ? (
          <button type="button" className="hb-pause" onClick={() => setPaused((p) => !p)} aria-pressed={paused}>
            {paused ? "Play" : "Pause"}
          </button>
        ) : null}
        <div className="hb-arrows">
          <button type="button" className="hb-arrow" aria-label="Previous slide" onClick={() => go(index - 1)}>
            <Icon name="chevronLeft" />
          </button>
          <button type="button" className="hb-arrow" aria-label="Next slide" onClick={() => go(index + 1)}>
            <Icon name="chevronRight" />
          </button>
        </div>
      </div>
    </section>
  );
}
