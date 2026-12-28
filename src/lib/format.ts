export function inr(n: number): string {
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}

export function fmtDate(d: Date): string {
  return d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
}

export function fmtTime(d: Date): string {
  return d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });
}

/** Short human-friendly booking reference shown on confirmations (derived from the id). */
export function bookingRef(id: string): string {
  return `SD-${id.slice(-6).toUpperCase()}`;
}

/** Street address with the area, without repeating an area the address already contains. */
export function fullAddress(r: { address: string; area: string }): string {
  return r.address.includes(r.area) ? r.address : [r.address, r.area].filter(Boolean).join(", ");
}

/** With the year: for expiry dates and records that are read months later. */
export function fmtFullDate(d: Date): string {
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export function fmtDateTime(d: Date): string {
  return `${fmtDate(d)}, ${fmtTime(d)}`;
}

export function fmtHM(hm: string): string {
  const [h, m] = hm.split(":").map(Number);
  const d = new Date(2000, 0, 1, h, m);
  return fmtTime(d);
}

export function timeAgo(d: Date, now = new Date()): string {
  const mins = Math.round((now.getTime() - d.getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

export function priceLevel(level: number): string {
  return "₹".repeat(Math.max(1, Math.min(4, level)));
}

export const SPICE_LABELS = ["No spice", "Mild", "Medium", "Spicy", "Very spicy"];

export const COURSE_LABELS: Record<string, string> = {
  BEVERAGE: "Beverages",
  STARTER: "Starters",
  MAIN: "Main course",
  DESSERT: "Desserts",
};

export const DIET_LABELS: Record<string, string> = {
  VEGAN: "Vegan",
  VEGETARIAN: "Veg",
  NON_VEG: "Non-veg",
  ANY: "No restriction",
};

/** Reads a single string from Next.js searchParams. */
export function sp(params: Record<string, string | string[] | undefined>, key: string): string | undefined {
  const v = params[key];
  return Array.isArray(v) ? v[0] : v;
}

/**
 * Adds ?ok= / ?error= to a path. The parameter goes before any #fragment, otherwise the browser
 * keeps it in the hash and the page never sees the message. An older message of either kind is
 * replaced so repeated actions don't stack them.
 */
export function withMessage(path: string, kind: "ok" | "error", message: string): string {
  const hashAt = path.indexOf("#");
  const hash = hashAt >= 0 ? path.slice(hashAt) : "";
  const base = hashAt >= 0 ? path.slice(0, hashAt) : path;
  const qAt = base.indexOf("?");
  const pathname = qAt >= 0 ? base.slice(0, qAt) : base;
  const params = new URLSearchParams(qAt >= 0 ? base.slice(qAt + 1) : "");
  params.delete("ok");
  params.delete("error");
  params.set(kind, message);
  return `${pathname}?${params.toString()}${hash}`;
}
