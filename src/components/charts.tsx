"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

// Dependency-free SVG charts. Conventions (docs/IMPROVEMENT_PLAN.md, "Charts"):
// single series in the brand ember, bars <= 24px with a 4px rounded data end, 2px lines,
// hairline gridlines, selective direct labels (max + latest), a hover tooltip on every
// mark, and a "View as table" fallback so nothing depends on colour or hover alone.

export type Fmt = "inr" | "int" | "pct" | "min";

export function fmtValue(v: number, f: Fmt): string {
  if (f === "inr") return `₹${Math.round(v).toLocaleString("en-IN")}`;
  if (f === "pct") return `${v.toLocaleString("en-IN", { maximumFractionDigits: 1 })}%`;
  if (f === "min") return `${Math.round(v)} min`;
  return Math.round(v).toLocaleString("en-IN");
}

function compact(v: number, f: Fmt): string {
  if (f === "pct") return `${Math.round(v)}%`;
  const abs = Math.abs(v);
  const prefix = f === "inr" ? "₹" : "";
  if (abs >= 100_000) return `${prefix}${(v / 100_000).toLocaleString("en-IN", { maximumFractionDigits: 1 })}L`;
  if (abs >= 10_000) return `${prefix}${Math.round(v / 1000)}K`;
  return `${prefix}${Math.round(v).toLocaleString("en-IN")}`;
}

/** A "nice" axis maximum and 4 evenly spaced ticks. */
function niceScale(max: number): number[] {
  if (max <= 0) return [0, 1, 2, 3, 4];
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  return [0, 1, 2, 3, 4].map((i) => Math.round(i * step * 100) / 100);
}

function useWidth(initial = 640): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(initial);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver((entries) => {
      const cw = Math.floor(entries[0].contentRect.width);
      if (cw > 0) setW(cw);
    });
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

export interface Point {
  label: string;
  value: number;
  /** Optional longer label for the tooltip and table. */
  detail?: string;
}

function TableView({ data, fmt, valueLabel }: { data: Point[]; fmt: Fmt; valueLabel: string }) {
  return (
    <details className="table-view">
      <summary>View as table</summary>
      <div className="table-wrap" style={{ marginTop: 6 }}>
        <table className="data">
          <thead>
            <tr>
              <th>Period</th>
              <th className="num">{valueLabel}</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.label + (d.detail ?? "")}>
                <td>{d.detail ?? d.label}</td>
                <td className="num">{fmtValue(d.value, fmt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function Tip({ x, y, title, children }: { x: number; y: number; title: string; children: ReactNode }) {
  return (
    <div className="chart-tip" style={{ left: x, top: y }} role="status">
      <b>{title}</b>
      {children}
    </div>
  );
}

const PAD = { top: 18, right: 10, bottom: 28, left: 52 };

export function BarChart({
  data,
  fmt = "int",
  height = 220,
  valueLabel = "Value",
  reference,
  ariaLabel,
  highlightLast,
  highlightIndex,
}: {
  data: Point[];
  fmt?: Fmt;
  height?: number;
  valueLabel?: string;
  reference?: { label: string; value: number };
  ariaLabel: string;
  /** Mark the last bar (usually today) as the current one; styling decides how. */
  highlightLast?: boolean;
  /** Mark one bar (a peak, a chosen hour) as the one that matters; the rest go neutral. */
  highlightIndex?: number;
}) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(0, ...data.map((d) => d.value), reference?.value ?? 0);
  const ticks = niceScale(max);
  const top = ticks[ticks.length - 1] || 1;
  const plotW = Math.max(10, width - PAD.left - PAD.right);
  const plotH = height - PAD.top - PAD.bottom;
  const band = plotW / Math.max(1, data.length);
  const barW = Math.max(4, Math.min(24, band * 0.62));
  const y = (v: number) => PAD.top + plotH - (v / top) * plotH;
  const lead = highlightIndex ?? (highlightLast ? data.length - 1 : -1);
  const maxIdx = data.reduce((m, d, i) => (d.value > data[m].value ? i : m), 0);
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotW / 54))));

  return (
    <div className="chart" ref={ref} data-highlight={lead >= 0 ? "one" : undefined}>
      <svg width={width} height={height} role="img" aria-label={ariaLabel} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line className={t === 0 ? "baseline" : "gridline"} x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} />
            <text className="tick" x={PAD.left - 8} y={y(t) + 4} textAnchor="end">
              {compact(t, fmt)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = PAD.left + band * i + band / 2;
          const h = Math.max(0, plotH - (y(d.value) - PAD.top));
          const r = Math.min(4, h / 2, barW / 2);
          const x0 = cx - barW / 2;
          const yTop = y(d.value);
          const base = PAD.top + plotH;
          const path =
            h <= 0
              ? ""
              : `M${x0},${base} V${yTop + r} Q${x0},${yTop} ${x0 + r},${yTop} H${x0 + barW - r} Q${x0 + barW},${yTop} ${x0 + barW},${yTop + r} V${base} Z`;
          const showVal = d.value > 0 && (i === maxIdx || i === data.length - 1);
          return (
            <g key={d.label + i}>
              {path ? <path className={`bar ${hover !== null && hover !== i ? "dim" : ""}${i === lead ? " is-current" : ""}`} d={path} /> : null}
              {showVal ? (
                <text className="val" x={cx} y={yTop - 6} textAnchor="middle">
                  {compact(d.value, fmt)}
                </text>
              ) : null}
              {(i % labelEvery === 0 && data.length - 1 - i >= labelEvery) || i === data.length - 1 ? (
                <text className="tick" x={cx} y={height - 8} textAnchor="middle">
                  {d.label}
                </text>
              ) : null}
              <rect
                className="hit"
                x={PAD.left + band * i}
                y={PAD.top}
                width={band}
                height={plotH}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                tabIndex={0}
                aria-label={`${d.detail ?? d.label}: ${fmtValue(d.value, fmt)}`}
              />
            </g>
          );
        })}
        {reference && reference.value > 0 ? (
          <g>
            <line className="ref" x1={PAD.left} x2={width - PAD.right} y1={y(reference.value)} y2={y(reference.value)} />
            <text className="tick" x={width - PAD.right} y={y(reference.value) - 5} textAnchor="end">
              {reference.label} {compact(reference.value, fmt)}
            </text>
          </g>
        ) : null}
      </svg>
      {hover !== null ? (
        <Tip x={PAD.left + band * hover + band / 2} y={y(data[hover].value)} title={data[hover].detail ?? data[hover].label}>
          {valueLabel}: {fmtValue(data[hover].value, fmt)}
        </Tip>
      ) : null}
      <TableView data={data} fmt={fmt} valueLabel={valueLabel} />
    </div>
  );
}

export function LineChart({
  data,
  fmt = "int",
  height = 220,
  valueLabel = "Value",
  ariaLabel,
}: {
  data: Point[];
  fmt?: Fmt;
  height?: number;
  valueLabel?: string;
  ariaLabel: string;
}) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(0, ...data.map((d) => d.value));
  const ticks = niceScale(max);
  const top = ticks[ticks.length - 1] || 1;
  const plotW = Math.max(10, width - PAD.left - PAD.right);
  const plotH = height - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (data.length <= 1 ? plotW / 2 : (plotW * i) / (data.length - 1));
  const y = (v: number) => PAD.top + plotH - (v / top) * plotH;
  const line = data.map((d, i) => `${i ? "L" : "M"}${x(i)},${y(d.value)}`).join(" ");
  const area = data.length ? `${line} L${x(data.length - 1)},${PAD.top + plotH} L${x(0)},${PAD.top + plotH} Z` : "";
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotW / 60))));
  const last = data.length - 1;

  function onMove(e: React.MouseEvent<SVGRectElement>) {
    const rect = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    const px = e.clientX - rect.left;
    const i = Math.round(((px - PAD.left) / plotW) * (data.length - 1));
    setHover(Math.max(0, Math.min(last, i)));
  }

  return (
    <div className="chart" ref={ref}>
      <svg width={width} height={height} role="img" aria-label={ariaLabel} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line className={t === 0 ? "baseline" : "gridline"} x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} />
            <text className="tick" x={PAD.left - 8} y={y(t) + 4} textAnchor="end">
              {compact(t, fmt)}
            </text>
          </g>
        ))}
        {data.map((d, i) =>
          (i % labelEvery === 0 && last - i >= labelEvery) || i === last ? (
            <text key={d.label + i} className="tick" x={x(i)} y={height - 8} textAnchor={i === 0 ? "start" : i === last ? "end" : "middle"}>
              {d.label}
            </text>
          ) : null,
        )}
        <path className="area" d={area} />
        <path className="line" d={line} />
        {hover !== null ? <line className="xhair" x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + plotH} /> : null}
        {last >= 0 ? (
          <>
            <circle className="marker" cx={x(last)} cy={y(data[last].value)} r={4.5} />
            <text className="val" x={x(last)} y={y(data[last].value) - 10} textAnchor="end">
              {compact(data[last].value, fmt)}
            </text>
          </>
        ) : null}
        {hover !== null && hover !== last ? <circle className="marker" cx={x(hover)} cy={y(data[hover].value)} r={4.5} /> : null}
        <rect className="hit" x={PAD.left} y={PAD.top} width={plotW} height={plotH} onMouseMove={onMove} />
      </svg>
      {hover !== null ? (
        <Tip x={x(hover)} y={y(data[hover].value)} title={data[hover].detail ?? data[hover].label}>
          {valueLabel}: {fmtValue(data[hover].value, fmt)}
        </Tip>
      ) : null}
      <TableView data={data} fmt={fmt} valueLabel={valueLabel} />
    </div>
  );
}

// Sequential single-hue ramp for the cream theme: terracotta rising from the page tone (quiet -> busy).
const RAMP = ["#f2e9df", "#f6dccb", "#efc4a8", "#e6a581", "#d9835b", "#c85a32", "#a84325", "#7e2f1a"];

export function HeatMap({
  matrix,
  rows,
  hours,
  fmt = "int",
  valueLabel = "Covers",
}: {
  matrix: number[][];
  rows: string[];
  hours: number[];
  fmt?: Fmt;
  valueLabel?: string;
}) {
  const [hover, setHover] = useState<{ r: number; h: number } | null>(null);
  const max = Math.max(1, ...matrix.flatMap((row) => hours.map((h) => row[h] ?? 0)));
  const color = (v: number) => (v <= 0 ? "var(--surface-2)" : RAMP[Math.min(RAMP.length - 1, 1 + Math.floor((v / max) * (RAMP.length - 1.001)))]);
  const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "a" : "p"}`;
  return (
    <div className="chart">
      <div className="heat" style={{ gridTemplateColumns: `40px repeat(${hours.length}, minmax(0, 1fr))` }} role="table" aria-label={`${valueLabel} by weekday and hour`}>
        <div />
        {hours.map((h) => (
          <div key={h} className="lab" style={{ justifyContent: "center" }} role="columnheader">
            {hours.length > 12 && h % 2 ? "" : hourLabel(h)}
          </div>
        ))}
        {rows.map((name, r) => (
          <div key={name} style={{ display: "contents" }} role="row">
            <div className="lab" role="rowheader">
              {name}
            </div>
            {hours.map((h) => {
              const v = matrix[r]?.[h] ?? 0;
              return (
                <div
                  key={h}
                  className="cell"
                  role="cell"
                  tabIndex={0}
                  aria-label={`${name} ${hourLabel(h)}: ${fmtValue(v, fmt)} ${valueLabel.toLowerCase()}`}
                  style={{ background: color(v) }}
                  onMouseEnter={() => setHover({ r, h })}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover({ r, h })}
                  onBlur={() => setHover(null)}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="row-between" style={{ marginTop: 10 }}>
        <div className="heat-scale" aria-hidden>
          <span>Fewer</span>
          {RAMP.slice(1).map((c) => (
            <i key={c} style={{ background: c }} />
          ))}
          <span>More</span>
        </div>
        <small aria-live="polite">
          {hover ? `${rows[hover.r]} ${hourLabel(hover.h)}: ${fmtValue(matrix[hover.r]?.[hover.h] ?? 0, fmt)} ${valueLabel.toLowerCase()}` : "Hover a cell for its value"}
        </small>
      </div>
    </div>
  );
}

/** Ranked horizontal bars (top dishes, top restaurants). Labels sit outside the bar end. */
export function RankBars({ items, fmt = "int", valueLabel = "Value" }: { items: { label: string; value: number; sub?: string }[]; fmt?: Fmt; valueLabel?: string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="bars" role="list" aria-label={valueLabel}>
      {items.map((i) => (
        <div key={i.label} role="listitem" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", gap: "2px 12px", alignItems: "center" }} title={`${i.label}: ${fmtValue(i.value, fmt)}`}>
          <span style={{ fontSize: "0.86rem", fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{i.label}</span>
          <span style={{ fontSize: "0.84rem", fontVariantNumeric: "tabular-nums", color: "var(--ink-2)" }}>{fmtValue(i.value, fmt)}</span>
          <div className="bar-track" style={{ gridColumn: "1 / -1", height: 8 }}>
            <div className="bar-fill" style={{ width: `${(i.value / max) * 100}%` }} />
          </div>
          {i.sub ? <small style={{ gridColumn: "1 / -1", fontSize: "0.76rem" }}>{i.sub}</small> : null}
        </div>
      ))}
    </div>
  );
}
