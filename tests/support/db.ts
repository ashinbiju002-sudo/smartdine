import { PrismaClient } from "@prisma/client";
import { inject } from "vitest";

/** Creates an empty, migrated database for this test file and points the app at it. */
export async function useTestDatabase(name: string): Promise<string> {
  const server = inject("pgServer");
  const admin = new PrismaClient({ datasources: { db: { url: `${server}/postgres` } } });
  await admin.$executeRawUnsafe(`CREATE DATABASE "${name}" TEMPLATE template_smartdine`);
  await admin.$disconnect();
  const url = `${server}/${name}`;
  process.env.SUPABASE_DATABASE_URL = url;
  process.env.SUPABASE_DIRECT_URL = url;
  return url;
}
