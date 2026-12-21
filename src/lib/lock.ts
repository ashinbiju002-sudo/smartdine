// In-process keyed mutex. Every write that assigns a table goes through withLock(`restaurant:<id>`),
// so availability re-check + insert run one at a time per restaurant. The database transaction
// remains the source of truth; this removes SQLite "database is locked" races under concurrent
// requests in a single Node process. A multi-instance deployment would use a database-level
// exclusion constraint (PostgreSQL) instead - see docs/IMPROVEMENT_PLAN.md.

const tails = new Map<string, Promise<unknown>>();

export async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const previous = tails.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((r) => (release = r));
  const tail = previous.then(() => current);
  tails.set(key, tail);
  try {
    await previous.catch(() => undefined);
    return await fn();
  } finally {
    release();
    if (tails.get(key) === tail) tails.delete(key);
  }
}

/** True for Prisma/SQLite write-conflict errors that are safe to report as "try again". */
export function isWriteConflict(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  if (!e) return false;
  return e.code === "P2034" || /database is locked|SQLITE_BUSY|write conflict/i.test(e.message ?? "");
}
