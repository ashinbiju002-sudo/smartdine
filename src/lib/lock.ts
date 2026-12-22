// Mutual exclusion for writes that check something and then act on it.
//
// withLock() takes PostgreSQL advisory locks inside a transaction, so it holds across every server
// instance and is released on commit or rollback. Work must go through the `tx` it is given: using the
// root client inside would need a second connection while holding the first.
//
// The in-process queue in front only saves connections: waiters in this process queue here instead of
// each occupying a pooled connection. Overlapping table bookings are also refused by the database
// itself (the "Reservation_no_table_overlap" constraint).

import { prisma, type Tx } from "./db";

const tails = new Map<string, Promise<unknown>>();

/** One at a time per key, within this process only. */
export async function serialise<T>(key: string, fn: () => Promise<T>): Promise<T> {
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

/** Runs `fn` in a transaction that holds every key. Keys are taken in sorted order, so callers cannot deadlock. */
export async function withLock<T>(keys: string | string[], fn: (tx: Tx) => Promise<T>, options?: { timeout?: number }): Promise<T> {
  const sorted = [...new Set([keys].flat())].sort();
  const run = () =>
    prisma.$transaction(async (tx) => {
      for (const key of sorted) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
      return fn(tx);
    }, options);
  return sorted.reduceRight<() => Promise<T>>((next, key) => () => serialise(key, next), run)();
}

/** Locks one row until the transaction ends, so what is read next cannot change underneath it. */
export async function lockRow(tx: Tx, table: "Reservation" | "GroupSession" | "Order" | "Restaurant", id: string): Promise<void> {
  switch (table) {
    case "Reservation":
      await tx.$executeRaw`SELECT 1 FROM "Reservation" WHERE "id" = ${id} FOR UPDATE`;
      return;
    case "GroupSession":
      await tx.$executeRaw`SELECT 1 FROM "GroupSession" WHERE "id" = ${id} FOR UPDATE`;
      return;
    case "Order":
      await tx.$executeRaw`SELECT 1 FROM "Order" WHERE "id" = ${id} FOR UPDATE`;
      return;
    case "Restaurant":
      await tx.$executeRaw`SELECT 1 FROM "Restaurant" WHERE "id" = ${id} FOR UPDATE`;
  }
}

/**
 * Errors that are safe to report as "try again": a write conflict or deadlock, a transaction that
 * could not start or finish in time, or the overlap constraint refusing a double booking (23P01).
 */
export function isWriteConflict(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  if (!e) return false;
  return e.code === "P2034" || e.code === "P2028" || /23P01|40P01|40001|Reservation_no_table_overlap|write conflict/i.test(e.message ?? "");
}
