import "./timezone";
import { PrismaClient, type Prisma } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/**
 * Pooled connection string with limits suited to serverless: a small pool per instance, because many
 * instances share the Supabase pooler. Values already in the URL win.
 */
function databaseUrl(): string | undefined {
  const raw = process.env.SUPABASE_DATABASE_URL;
  if (!raw) return undefined; // Prisma then reports the missing variable by name
  try {
    const url = new URL(raw);
    if (!url.searchParams.has("connection_limit")) url.searchParams.set("connection_limit", "5");
    if (!url.searchParams.has("pool_timeout")) url.searchParams.set("pool_timeout", "20");
    return url.toString();
  } catch {
    // Never echo the value: it contains the database password.
    throw new Error("SUPABASE_DATABASE_URL is not a valid URL. Percent-encode symbols in the password and remove any [ ] around it.");
  }
}

function createClient(): PrismaClient {
  const url = databaseUrl();
  return new PrismaClient({
    ...(url ? { datasources: { db: { url } } } : {}),
    // The database is a network hop away, so transactions get more room than Prisma's 2 s / 5 s defaults.
    transactionOptions: { maxWait: 10_000, timeout: 20_000 },
  });
}

export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

/** Either the root client or an interactive-transaction client. */
export type Tx = Prisma.TransactionClient;
