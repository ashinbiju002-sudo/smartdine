// Fixed-window failure counter used to slow down password guessing. In-memory (single process),
// which suits the local MVP; a multi-instance deployment would move this to Redis or the DB.

interface Window {
  count: number;
  resetAt: number;
}

const store = new Map<string, Window>();

export function isLimited(key: string, max: number, now = Date.now()): { limited: boolean; retryAfterSec: number } {
  const w = store.get(key);
  if (!w || w.resetAt <= now) return { limited: false, retryAfterSec: 0 };
  return { limited: w.count >= max, retryAfterSec: Math.ceil((w.resetAt - now) / 1000) };
}

export function recordFailure(key: string, windowMs: number, now = Date.now()): void {
  const w = store.get(key);
  if (!w || w.resetAt <= now) store.set(key, { count: 1, resetAt: now + windowMs });
  else w.count += 1;
  if (store.size > 10_000) {
    for (const [k, v] of store) if (v.resetAt <= now) store.delete(k);
  }
}

/** Takes back one count, for an attempt that was counted up front and then succeeded. */
export function undoFailure(key: string): void {
  const w = store.get(key);
  if (w && w.count > 0) w.count -= 1;
}

export function clearFailures(key: string): void {
  store.delete(key);
}
