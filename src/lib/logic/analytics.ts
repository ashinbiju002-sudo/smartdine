// Time bucketing and KPI helpers for partner and admin analytics. Pure functions over rows
// already loaded from the database, so they are unit-testable and never invent data.

import { startOfDay } from "./time";

export type Range = "daily" | "weekly" | "monthly";

export interface Bucket {
  key: string;
  label: string;
  start: Date;
  end: Date;
  value: number;
}

const DAY = 86_400_000;

/** Monday 00:00 of the week containing `d` (local time). */
export function startOfWeek(d: Date): Date {
  const s = startOfDay(d);
  const dow = (s.getDay() + 6) % 7; // Monday = 0
  return new Date(s.getFullYear(), s.getMonth(), s.getDate() - dow);
}

export function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

/** Empty buckets ending with the one that contains `now`. */
export function makeBuckets(range: Range, now: Date, count?: number): Bucket[] {
  const n = count ?? (range === "daily" ? 14 : range === "weekly" ? 12 : 6);
  const out: Bucket[] = [];
  for (let i = n - 1; i >= 0; i--) {
    let start: Date;
    let end: Date;
    let label: string;
    if (range === "daily") {
      start = new Date(startOfDay(now).getTime() - i * DAY);
      start = new Date(start.getFullYear(), start.getMonth(), start.getDate()); // DST-safe
      end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
      label = start.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
    } else if (range === "weekly") {
      const w = startOfWeek(now);
      start = new Date(w.getFullYear(), w.getMonth(), w.getDate() - i * 7);
      end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
      label = start.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
    } else {
      const m = startOfMonth(now);
      start = new Date(m.getFullYear(), m.getMonth() - i, 1);
      end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
      label = start.toLocaleDateString("en-IN", { month: "short", year: "2-digit" });
    }
    out.push({ key: start.toISOString(), label, start, end, value: 0 });
  }
  return out;
}

/** Sums `value(row)` into the bucket whose [start, end) contains `at(row)`. */
export function bucketize<T>(rows: T[], buckets: Bucket[], at: (r: T) => Date, value: (r: T) => number): Bucket[] {
  const out = buckets.map((b) => ({ ...b, value: 0 }));
  for (const r of rows) {
    const t = at(r).getTime();
    const b = out.find((x) => t >= x.start.getTime() && t < x.end.getTime());
    if (b) b.value += value(r);
  }
  return out;
}

/** Weekday (0 = Monday) x hour matrix of summed values. */
export function weekdayHourMatrix<T>(rows: T[], at: (r: T) => Date, value: (r: T) => number): number[][] {
  const m = Array.from({ length: 7 }, () => Array(24).fill(0) as number[]);
  for (const r of rows) {
    const d = at(r);
    m[(d.getDay() + 6) % 7][d.getHours()] += value(r);
  }
  return m;
}

/** Percentage change, or null when there is no baseline to compare against. */
export function pctChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export function rate(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;
}

/** Hours ranked by value, highest first; ties keep chronological order. */
export function peakHours(byHour: number[], top = 3): { hour: number; value: number }[] {
  return byHour
    .map((value, hour) => ({ hour, value }))
    .filter((h) => h.value > 0)
    .sort((a, b) => b.value - a.value || a.hour - b.hour)
    .slice(0, top);
}
