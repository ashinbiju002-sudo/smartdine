// Fixed-window attempt counter used to slow down password guessing. Stored in the database, so the
// limit holds across server instances. Keys can contain emails or IPs, so only their hash is stored.

import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "./db";

export interface Limit {
  limited: boolean;
  retryAfterSec: number;
}

const hash = (key: string) => createHash("sha256").update(key).digest("hex");
const secondsUntil = (d: Date, now: number) => Math.max(1, Math.ceil((d.getTime() - now) / 1000));

export async function isLimited(key: string, max: number, now = Date.now()): Promise<Limit> {
  const w = await prisma.rateLimit.findUnique({ where: { key: hash(key) } });
  if (!w || w.resetAt.getTime() <= now) return { limited: false, retryAfterSec: 0 };
  return { limited: w.count >= max, retryAfterSec: secondsUntil(w.resetAt, now) };
}

/**
 * Counts one attempt and says whether it went over the limit. Counting and checking are a single
 * statement, so a burst of parallel attempts cannot slip past.
 */
export async function recordAttempt(key: string, max: number, windowMs: number, now = Date.now()): Promise<Limit> {
  const at = new Date(now);
  const resetAt = new Date(now + windowMs);
  // Columns hold UTC without a zone; converting explicitly keeps this right whatever the server timezone is.
  const utc = (d: Date) => Prisma.sql`(${d.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;
  const [w] = await prisma.$queryRaw<{ count: number; resetAt: Date }[]>`
    INSERT INTO "RateLimit" ("key", "count", "resetAt") VALUES (${hash(key)}, 1, ${utc(resetAt)})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimit"."resetAt" <= ${utc(at)} THEN 1 ELSE "RateLimit"."count" + 1 END,
      "resetAt" = CASE WHEN "RateLimit"."resetAt" <= ${utc(at)} THEN ${utc(resetAt)} ELSE "RateLimit"."resetAt" END
    RETURNING "count", "resetAt"`;
  // Now and then, drop windows that have ended.
  if (Math.random() < 0.01) await prisma.rateLimit.deleteMany({ where: { resetAt: { lt: at } } });
  return { limited: w.count > max, retryAfterSec: secondsUntil(w.resetAt, now) };
}

/** Takes back one count, for an attempt that was counted up front and then succeeded. */
export async function undoFailure(key: string): Promise<void> {
  await prisma.rateLimit.updateMany({ where: { key: hash(key), count: { gt: 0 } }, data: { count: { decrement: 1 } } });
}

export async function clearFailures(key: string): Promise<void> {
  await prisma.rateLimit.deleteMany({ where: { key: hash(key) } });
}
