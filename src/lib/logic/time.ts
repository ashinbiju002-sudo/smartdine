// Time helpers. The MVP runs locally, so all times use the server's local timezone.

export function parseHM(hm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm.trim());
  if (!m) throw new Error(`Invalid time "${hm}"`);
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) throw new Error(`Invalid time "${hm}"`);
  return h * 60 + min;
}

/** Builds a local Date from "YYYY-MM-DD" and "HH:MM". Returns null when invalid. */
export function combineDateTime(date: string, hm: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  try {
    const minutes = parseHM(hm);
    const [y, mo, d] = date.split("-").map(Number);
    const dt = new Date(y, mo - 1, d, Math.floor(minutes / 60), minutes % 60, 0, 0);
    // Date rolls 31 February over into March; a date that does not exist is invalid instead.
    if (dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
    return Number.isNaN(dt.getTime()) ? null : dt;
  } catch {
    return null;
  }
}

export function addMinutes(d: Date, minutes: number): Date {
  return new Date(d.getTime() + minutes * 60_000);
}

export function minutesBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / 60_000);
}

export function toDateInput(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function toTimeInput(d: Date): string {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Start of the given local day. */
export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/**
 * The kitchen's working window: courses due from 12 hours ago until the end of today. A late-night
 * service stays on the board after midnight, while leftovers from earlier days (never marked served)
 * and tomorrow's pre-orders stay off it.
 */
export function kitchenWindow(now: Date): { gte: Date; lt: Date } {
  return { gte: new Date(now.getTime() - 12 * 3_600_000), lt: new Date(startOfDay(now).getTime() + 86_400_000) };
}

/** Orders that belong on today's kitchen: due in the window, or undated and placed within it. */
export function kitchenOrderWindow(now: Date) {
  const w = kitchenWindow(now);
  return { OR: [{ targetServeAt: w }, { targetServeAt: null, createdAt: w }] };
}

/** Rounds up to the next multiple of `step` minutes. */
export function roundUpToStep(d: Date, step: number): Date {
  const ms = step * 60_000;
  return new Date(Math.ceil(d.getTime() / ms) * ms);
}
