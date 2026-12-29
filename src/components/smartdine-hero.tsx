"use client";

/**
 * SmartDine home hero: a rolling headline over a still window-light backdrop, a top-down dining table
 * whose dishes lift off as you pick an occasion, and a panel that turns the picked dishes into a real
 * restaurant search.
 *
 * It sits under the site header (no navigation of its own). Styles are scoped under .sdh in smartdine-hero.css.
 * Content lives in lib/hero-content.ts; restaurant counts come from the server page.
 */

import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import Link from "next/link";
import { AnimatePresence, domMax, LazyMotion, m, MotionConfig } from "motion/react";
import { Icon } from "@/components/Icon";
import { LinkSpinner } from "@/components/LinkSpinner";
import { HERO_DISHES, HERO_OCCASIONS, HERO_TABLE, type HeroDish, type HeroOccasion } from "@/lib/hero-content";
import "./smartdine-hero.css";

const cn = (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(" ");

// The house curve for every entrance and hover
const EASE_OUT = [0.22, 1, 0.36, 1] as const;

export type SmartDineHeroProps = {
  /** Restaurants matching each occasion's filter, by occasion id */
  occasionCounts: Record<string, number>;
  /** Approved restaurants per cuisine, keyed by lower-case cuisine */
  cuisineCounts: Record<string, number>;
  /** Small facts under the copy; real numbers only */
  stats?: Array<{ value: string; label: string }>;
  primary?: { label: string; href: string };
  secondary?: { label: string; href: string };
  dishes?: Record<string, HeroDish>;
  occasions?: HeroOccasion[];
  /** Rendered across the hero's lower edge, half on the dark scene and half on the page (the booking search) */
  children?: ReactNode;
  /** Forces reduced motion on or off; by default the visitor's setting is used */
  reducedMotion?: boolean;
};

type Ctx = {
  dishes: Record<string, HeroDish>;
  dishIds: string[];
  occasions: HeroOccasion[];
  reduced: boolean | undefined;
};
const HeroContext = createContext<Ctx | null>(null);
const useHero = () => {
  const v = useContext(HeroContext);
  if (!v) throw new Error("SmartDine hero parts must render inside <SmartDineHero>");
  return v;
};

// Server render and first paint assume the query fails; the real value lands on hydration
function useMediaQuery(query: string) {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}

function useReducedPreference() {
  const { reduced } = useHero();
  const system = useMediaQuery("(prefers-reduced-motion: reduce)");
  return reduced ?? system;
}

/* ----------------------------- Window light ----------------------------- */

// A still beam of evening light across the scene, drawn in CSS
function WindowLight() {
  return <div aria-hidden className="sdh-light" />;
}

/* ----------------------------- Headline ----------------------------- */

// One entrance on load: the headline rises line by line, everything else fades up a few pixels after it
const lineReveal = (index: number) => ({
  initial: { y: "108%" },
  animate: { y: "0%" },
  transition: { delay: 0.05 + index * 0.06, duration: 0.5, ease: EASE_OUT },
});

const fadeUp = (delay: number) => ({
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  transition: { delay, duration: 0.4, ease: EASE_OUT },
});

// A line that rolls letter by letter when its text changes: old letters lift out, new ones rise in
function RollingLine({ text, delay }: { text: string; delay: number }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <m.span key={text} className="sdh-roll">
        {text.split("").map((char, index) => (
          <m.span
            key={`${char}-${index}`}
            initial={{ y: "110%" }}
            animate={{ y: "0%", transition: { delay: delay + index * 0.03, duration: 0.5, ease: EASE_OUT } }}
            exit={{ y: "-110%", transition: { delay: index * 0.02, duration: 0.26, ease: [0.55, 0, 1, 0.45] } }}
            className="sdh-char"
          >
            {char === " " ? "\u00a0" : <span className="sdh-letter">{char}</span>}
          </m.span>
        ))}
      </m.span>
    </AnimatePresence>
  );
}

const HeroCopy = memo(function HeroCopy({
  lines,
  primary,
  secondary,
  stats,
}: {
  lines: string[];
  primary: { label: string; href: string };
  secondary: { label: string; href: string };
  stats: Array<{ value: string; label: string }>;
}) {
  const lastLine = lines.length - 1;
  return (
    <div className="sdh-copy">
      <h2 id="sdh-title" className="sdh-display">
        <span className="sr-only">{lines.join(" ")}</span>
        {lines.map((line, index) => (
          <span key={index} aria-hidden className="sdh-mask">
            <m.span {...lineReveal(index)} className={cn("sdh-line", index === lastLine && "is-accent")}>
              <RollingLine text={line} delay={index * 0.09} />
            </m.span>
          </span>
        ))}
      </h2>
      <m.p {...fadeUp(0.2)} className="sdh-sub">
        Book a table by date, time and party size, or give Autopilot your budget and let it plan the meal. Every pick
        shows why it was chosen.
      </m.p>
      <m.div {...fadeUp(0.25)} className="sdh-actions">
        <Link href={primary.href} className="sdh-btn sdh-btn-primary">
          <span>{primary.label}</span>
          <LinkSpinner>
            <Icon name="arrowRight" width={18} height={18} />
          </LinkSpinner>
        </Link>
        <Link href={secondary.href} className="sdh-btn sdh-btn-secondary">
          <span>{secondary.label}</span>
          <LinkSpinner />
        </Link>
      </m.div>
      {stats.length > 0 ? (
        <m.dl {...fadeUp(0.3)} className="sdh-stats" aria-label="SmartDine at a glance">
          {stats.map((s) => (
            <div key={s.label}>
              <dt>{s.label}</dt>
              <dd>{s.value}</dd>
            </div>
          ))}
        </m.dl>
      ) : null}
    </div>
  );
});

/* ----------------------------- Occasion picker ----------------------------- */

// A radio group: one tab stop, arrow keys move the choice
function OccasionPicker({
  active,
  dish,
  onPick,
  onPeek,
}: {
  active: string;
  dish: string | null;
  onPick: (id: string) => void;
  onPeek: (id: string | null) => void;
}) {
  const { occasions } = useHero();
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const listRef = useRef<HTMLDivElement>(null);
  const activeIndex = occasions.findIndex((o) => o.id === active);

  // Marks a list that scrolls, so CSS can fade whichever edge hides tabs
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const update = () => {
      const hidden = list.scrollWidth - list.clientWidth;
      if (hidden < 2) list.removeAttribute("data-overflow");
      else list.setAttribute("data-overflow", list.scrollLeft >= hidden - 2 ? "end" : "start");
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(list);
    list.addEventListener("scroll", update, { passive: true });
    return () => {
      ro.disconnect();
      list.removeEventListener("scroll", update);
    };
  }, []);

  // With a mouse there is no touch swipe and the scrollbar is hidden, so the wheel and dragging move the tabs
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    let drag: { id: number; x: number; left: number; moved: boolean } | null = null;
    let swallowClick = false;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return; // zoom and sideways scrolling already work
      const before = list.scrollLeft;
      list.scrollLeft += e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 16 : e.deltaY;
      if (list.scrollLeft !== before) e.preventDefault(); // at either end the page scrolls as usual
    };
    const onDown = (e: PointerEvent) => {
      swallowClick = false;
      if (e.pointerType !== "mouse" || e.button !== 0 || list.scrollWidth <= list.clientWidth) return;
      drag = { id: e.pointerId, x: e.clientX, left: list.scrollLeft, moved: false };
    };
    const onMove = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (!(e.buttons & 1)) {
        drag = null; // released outside the tabs
        return;
      }
      const dx = e.clientX - drag.x;
      if (!drag.moved) {
        if (Math.abs(dx) < 6) return;
        drag.moved = true;
        list.setPointerCapture(e.pointerId);
      }
      list.scrollLeft = drag.left - dx;
    };
    const onUp = () => {
      swallowClick = Boolean(drag?.moved);
      drag = null;
    };
    // The click that ends a drag must not choose a tab
    const onClick = (e: MouseEvent) => {
      if (!swallowClick) return;
      swallowClick = false;
      e.preventDefault();
      e.stopPropagation();
    };
    list.addEventListener("wheel", onWheel, { passive: false });
    list.addEventListener("pointerdown", onDown);
    list.addEventListener("pointermove", onMove);
    list.addEventListener("pointerup", onUp);
    list.addEventListener("pointercancel", onUp);
    list.addEventListener("click", onClick, true);
    return () => {
      list.removeEventListener("wheel", onWheel);
      list.removeEventListener("pointerdown", onDown);
      list.removeEventListener("pointermove", onMove);
      list.removeEventListener("pointerup", onUp);
      list.removeEventListener("pointercancel", onUp);
      list.removeEventListener("click", onClick, true);
    };
  }, []);

  // Keeps the chosen tab in view when it changes
  useEffect(() => {
    const button = buttonRefs.current[activeIndex];
    const list = listRef.current;
    if (!button || !list || list.scrollWidth <= list.clientWidth) return;
    list.scrollTo({ left: button.offsetLeft - 24, behavior: "smooth" });
  }, [activeIndex]);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, number>)[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (activeIndex + step + occasions.length) % occasions.length;
    onPick(occasions[next].id);
    buttonRefs.current[next]?.focus();
  };

  return (
    <div className="sdh-picker-wrap">
      <p className="sdh-picker-label" id="sdh-picker-label">
        What&apos;s the occasion?
      </p>
      <div
        ref={listRef}
        role="radiogroup"
        aria-labelledby="sdh-picker-label"
        onKeyDown={handleKeyDown}
        onPointerLeave={() => onPeek(null)}
        className="sdh-picker"
      >
        {occasions.map((o, index) => {
          const isActive = o.id === active;
          const usesDish = Boolean(dish) && o.dishes.includes(dish as string);
          return (
            <button
              key={o.id}
              ref={(node) => {
                buttonRefs.current[index] = node;
              }}
              type="button"
              role="radio"
              aria-checked={isActive}
              tabIndex={isActive ? 0 : -1}
              onClick={() => onPick(o.id)}
              onPointerEnter={(e: ReactPointerEvent<HTMLButtonElement>) => {
                if (e.pointerType === "mouse") onPeek(isActive ? null : o.id);
              }}
              className={cn("sdh-tab", isActive && "is-active")}
            >
              {isActive && (
                <m.span layoutId="sdh-picker-pill" transition={{ type: "spring", stiffness: 380, damping: 32 }} className="sdh-tab-pill" />
              )}
              <Icon name={o.icon} width={16} height={16} />
              <span className="sdh-tab-text">{o.label}</span>
              <AnimatePresence>
                {usesDish && (
                  <m.span
                    aria-hidden
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    exit={{ scale: 0 }}
                    transition={{ type: "spring", stiffness: 500, damping: 28 }}
                    className="sdh-tab-dot"
                  />
                )}
              </AnimatePresence>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ----------------------------- Table ----------------------------- */

const LIFT_TWEEN = { duration: 0.35, ease: EASE_OUT } as const;
const LIFT = 6;
const LIFT_SCALE = 1.022;
const DIM = 0.72;

// A plate cut out of the table photo and laid exactly over its own pixels; picked, it lifts off the table
const TableDish = memo(function TableDish({
  id,
  picked,
  active,
  order,
  reduceMotion,
  onToggle,
  onActive,
}: {
  id: string;
  picked: boolean;
  active: boolean;
  order: number;
  reduceMotion: boolean;
  onToggle: (id: string) => void;
  onActive: (id: string | null) => void;
}) {
  const { dishes, dishIds } = useHero();
  const bySize = useMemo(
    () => [...dishIds].sort((a, b) => dishes[b].box[2] * dishes[b].box[3] - dishes[a].box[2] * dishes[a].box[3]),
    [dishIds, dishes],
  );
  const dish = dishes[id];
  const [left, top, width, height] = dish.box;
  const labelBelow = top < 14;
  const style = {
    left: `${left}%`,
    top: `${top}%`,
    width: `${width}%`,
    height: `${height}%`,
    // Smaller plates sit above larger ones; the pointed-at plate above all, so its label is never covered
    zIndex: active ? 40 : 11 + bySize.indexOf(id),
  } as CSSProperties;

  const lifted = picked && !reduceMotion;
  const delay = picked && !reduceMotion ? order * 0.06 : 0;
  const target = { opacity: picked || active ? 1 : 0, y: lifted ? -LIFT : 0, scale: lifted ? LIFT_SCALE : 1 };
  const transition = { opacity: { duration: 0.35, delay, ease: EASE_OUT }, default: { ...LIFT_TWEEN, delay } };

  return (
    <button
      type="button"
      aria-pressed={picked}
      aria-label={`${dish.name}, ${dish.cuisine}`}
      onClick={() => onToggle(id)}
      onPointerEnter={() => onActive(id)}
      onPointerLeave={() => onActive(null)}
      onFocus={() => onActive(id)}
      onBlur={() => onActive(null)}
      style={style}
      className="sdh-dish"
    >
      <m.img
        src={dish.image}
        alt=""
        draggable={false}
        decoding="async"
        initial={false}
        animate={target}
        transition={transition}
        className={cn("sdh-dish-img", picked ? "is-lifted" : "is-preview")}
      />
      <AnimatePresence>
        {active && (
          <m.span
            initial={{ opacity: 0, y: labelBelow ? -4 : 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className={cn("sdh-tag", labelBelow ? "is-below" : "is-above")}
          >
            <span className={cn("sdh-tag-mark", picked && "is-on")}>
              <Icon name={picked ? "check" : "plus"} width={12} height={12} strokeWidth={3} />
            </span>
            <span className="sdh-tag-name">{dish.name}</span>
            <span className="sdh-tag-meta">{picked ? "On your table" : dish.cuisine}</span>
          </m.span>
        )}
      </AnimatePresence>
    </button>
  );
});

function DiningTable({
  occasion,
  picks,
  preview,
  active,
  reduceMotion,
  onToggle,
  onActive,
}: {
  occasion: string;
  picks: string[];
  preview: HeroOccasion | null;
  active: string | null;
  reduceMotion: boolean;
  onToggle: (id: string) => void;
  onActive: (id: string | null) => void;
}) {
  const { dishes, dishIds } = useHero();
  // Reading order, top to bottom then left to right, so Tab moves across the table naturally
  const order = useMemo(
    () => [...dishIds].sort((a, b) => dishes[a].box[1] - dishes[b].box[1] || dishes[a].box[0] - dishes[b].box[0]),
    [dishIds, dishes],
  );
  const bright = (preview ? preview.id : occasion) === "all" && picks.length === 0;

  return (
    <div className="sdh-frame">
      <div data-bright={bright || undefined} className="sdh-board">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={HERO_TABLE.large}
          srcSet={`${HERO_TABLE.small} 960w, ${HERO_TABLE.large} 1600w`}
          sizes="(min-width: 1024px) 56vw, calc(100vw - 40px)"
          alt={HERO_TABLE.alt}
          width={HERO_TABLE.width}
          height={HERO_TABLE.height}
          fetchPriority="high"
          decoding="async"
          className="sdh-table-photo"
        />
        {/* Everything off the menu falls into shadow; picked plates are drawn back on top at full light */}
        <m.div
          aria-hidden
          initial={false}
          animate={{ opacity: bright ? 0 : picks.length ? DIM : 0.12 }}
          transition={{ duration: 0.5, ease: EASE_OUT }}
          className="sdh-dim"
        />
        {order.map((id) => (
          <TableDish
            key={id}
            id={id}
            picked={picks.includes(id)}
            active={active === id}
            order={picks.indexOf(id)}
            reduceMotion={reduceMotion}
            onToggle={onToggle}
            onActive={onActive}
          />
        ))}
        <AnimatePresence>
          {preview && (
            <m.p
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              className="sdh-chip sdh-chip-preview"
            >
              <Icon name="eye" width={14} height={14} />
              Preview · {preview.label}
              {preview.dishes.length ? ` · ${preview.dishes.length} dishes` : ""}
            </m.p>
          )}
        </AnimatePresence>
        <p className="sdh-chip sdh-chip-hint">Tap a dish to add or remove it</p>
      </div>
    </div>
  );
}

/* ----------------------------- Your table (selection panel) ----------------------------- */

function mostCommon(values: string[]) {
  const tally = new Map<string, number>();
  for (const v of values) tally.set(v, (tally.get(v) ?? 0) + 1);
  return [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

const TablePanel = memo(function TablePanel({
  occasion,
  picks,
  customised,
  count,
  cuisineCounts,
  onRemove,
  onReset,
}: {
  occasion: HeroOccasion;
  picks: string[];
  customised: boolean;
  count: number | null;
  cuisineCounts: Record<string, number>;
  onRemove: (id: string) => void;
  onReset: () => void;
}) {
  const { dishes } = useHero();

  // Untouched occasions use their own filter; hand-picked dishes search their most common cuisine
  const target = useMemo(() => {
    if (!customised || (occasion.id === "all" && picks.length === 0)) {
      return { href: occasion.href, cta: occasion.cta, count, basis: occasion.basis };
    }
    const cuisine = mostCommon(picks.map((id) => dishes[id].cuisine));
    if (!cuisine) return null;
    return {
      href: `/restaurants?cuisine=${encodeURIComponent(cuisine)}`,
      cta: `Show ${cuisine} restaurants`,
      count: cuisineCounts[cuisine.toLowerCase()] ?? 0,
      basis: `serving ${cuisine}`,
    };
  }, [customised, occasion, picks, dishes, cuisineCounts, count]);

  const n = target?.count ?? null;
  const summary = target ? (n === null ? target.basis : `${n} ${n === 1 ? "restaurant" : "restaurants"} ${target.basis}`) : "";

  return (
    <div className="sdh-panel">
      <div className="sdh-panel-head">
        <p className="sdh-panel-title">
          Your table
          <span className="sdh-panel-sub">
            {" · "}
            {picks.length === 0 ? (occasion.id === "all" ? "Everything" : "Nothing picked") : customised ? "Your picks" : occasion.label}
          </span>
        </p>
        <p className="sdh-panel-count" aria-hidden>
          {n !== null ? (
            <span className="sdh-tally">
              <AnimatePresence mode="popLayout" initial={false}>
                <m.span
                  key={`${target?.href}-${n}`}
                  initial={{ y: "100%" }}
                  animate={{ y: "0%" }}
                  exit={{ y: "-100%" }}
                  transition={{ duration: 0.3, ease: EASE_OUT }}
                >
                  {n}
                </m.span>
              </AnimatePresence>
            </span>
          ) : null}
          <span>{target ? (n === null ? target.basis : `${n === 1 ? "restaurant" : "restaurants"} ${target.basis}`) : "Pick a dish or an occasion"}</span>
        </p>
        <span className="sr-only" aria-live="polite">
          {target ? summary : "No dishes picked"}
        </span>
      </div>

      <ul className="sdh-picks" aria-label="Dishes on your table">
        <AnimatePresence initial={false} mode="popLayout">
          {picks.map((id) => (
            <m.li
              key={id}
              layout
              initial={{ opacity: 0, scale: 0.6 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.6 }}
              transition={{ duration: 0.3, ease: EASE_OUT }}
            >
              <button type="button" onClick={() => onRemove(id)} aria-label={`Remove ${dishes[id].name}`} title={dishes[id].name} className="sdh-pick">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={dishes[id].image} alt="" width={32} height={32} loading="lazy" decoding="async" />
                <span className="sdh-pick-x">
                  <Icon name="x" width={10} height={10} strokeWidth={3} />
                </span>
              </button>
            </m.li>
          ))}
        </AnimatePresence>
        {picks.length === 0 && <li className="sdh-picks-empty">Tap dishes on the table to match restaurants.</li>}
      </ul>

      <div className="sdh-panel-actions">
        {customised && (
          <button type="button" onClick={onReset} aria-label={`Reset to ${occasion.label}`} title={`Reset to ${occasion.label}`} className="sdh-icon-btn">
            <Icon name="refresh" width={16} height={16} />
          </button>
        )}
        {target ? (
          <Link href={target.href} className="sdh-btn sdh-btn-secondary sdh-btn-sm">
            <span>{target.cta}</span>
            <LinkSpinner>
              <Icon name="arrowRight" width={16} height={16} />
            </LinkSpinner>
          </Link>
        ) : null}
      </div>
    </div>
  );
});

/* ----------------------------- Hero ----------------------------- */

const reveal = (delay: number) => ({
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  transition: { delay, duration: 0.4, ease: EASE_OUT },
});

function HeroBody({
  occasionCounts,
  cuisineCounts,
  stats,
  primary,
  secondary,
}: Required<Pick<SmartDineHeroProps, "occasionCounts" | "cuisineCounts" | "stats" | "primary" | "secondary">>) {
  const { occasions } = useHero();
  const [occasionId, setOccasionId] = useState(occasions[0].id);
  const [picks, setPicks] = useState<string[]>(occasions[0].dishes);
  const [active, setActive] = useState<string | null>(null);
  const [peek, setPeek] = useState<string | null>(null);
  const reduceMotion = useReducedPreference();

  const occasion = occasions.find((o) => o.id === occasionId) ?? occasions[0];
  const customised = picks.length !== occasion.dishes.length || picks.some((id) => !occasion.dishes.includes(id));
  const preview = peek ? occasions.find((o) => o.id === peek) ?? null : null;

  const handlePick = (id: string) => {
    const next = occasions.find((o) => o.id === id);
    if (!next) return;
    setOccasionId(id);
    setPicks(next.dishes);
    setPeek(null);
  };
  const handleToggle = useCallback((id: string) => {
    setPicks((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }, []);
  const handleRemove = useCallback((id: string) => setPicks((cur) => cur.filter((x) => x !== id)), []);
  const handleReset = useCallback(() => setPicks(occasion.dishes), [occasion.dishes]);

  return (
    <>
      <WindowLight />
      <div className="container sdh-grid">
        <HeroCopy lines={occasion.title} primary={primary} secondary={secondary} stats={stats} />
        <div className="sdh-stage">
          <m.div {...reveal(0.1)}>
            <OccasionPicker active={occasionId} dish={active} onPick={handlePick} onPeek={setPeek} />
          </m.div>
          <m.div {...reveal(0.15)}>
            <DiningTable
              occasion={occasionId}
              picks={preview ? preview.dishes : picks}
              preview={preview}
              active={active}
              reduceMotion={reduceMotion}
              onToggle={handleToggle}
              onActive={setActive}
            />
          </m.div>
          <m.div {...reveal(0.2)}>
            <TablePanel
              occasion={occasion}
              picks={picks}
              customised={customised}
              count={occasionCounts[occasion.id] ?? null}
              cuisineCounts={cuisineCounts}
              onRemove={handleRemove}
              onReset={handleReset}
            />
          </m.div>
        </div>
      </div>
    </>
  );
}

export function SmartDineHero({
  occasionCounts,
  cuisineCounts,
  stats = [],
  primary = { label: "Explore restaurants", href: "/restaurants" },
  secondary = { label: "Ask the dining assistant", href: "/assistant" },
  dishes = HERO_DISHES,
  occasions = HERO_OCCASIONS,
  children,
  reducedMotion,
}: SmartDineHeroProps) {
  const ctx = useMemo<Ctx>(() => ({ dishes, dishIds: Object.keys(dishes), occasions, reduced: reducedMotion }), [dishes, occasions, reducedMotion]);

  return (
    <HeroContext.Provider value={ctx}>
      <LazyMotion features={domMax}>
        <MotionConfig reducedMotion={reducedMotion === true ? "always" : "user"}>
          <section className="sdh" aria-labelledby="sdh-title" data-slot="smartdine-hero">
            <div className="sdh-scene">
              <HeroBody occasionCounts={occasionCounts} cuisineCounts={cuisineCounts} stats={stats} primary={primary} secondary={secondary} />
            </div>
            {children ? <div className="sdh-foot">{children}</div> : null}
          </section>
        </MotionConfig>
      </LazyMotion>
    </HeroContext.Provider>
  );
}

export default SmartDineHero;
