// Vitest global setup: one throwaway local PostgreSQL for the whole run, migrated once. Each database
// test file gets its own copy, so files stay independent and run in parallel. Never touches Supabase.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import type { TestProject } from "vitest/node";

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });

export default async function setup({ provide }: TestProject) {
  const dir = mkdtempSync(path.join(tmpdir(), "smartdine-pg-"));
  const port = await freePort();
  const pg = new EmbeddedPostgres({
    databaseDir: path.join(dir, "data"),
    user: "postgres",
    password: "test",
    port,
    persistent: false,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: () => undefined,
  });
  const server = `postgresql://postgres:test@127.0.0.1:${port}`;
  try {
    await pg.initialise();
    await pg.start();
    await pg.createDatabase("template_smartdine");
    const url = `${server}/template_smartdine`;
    execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], {
      env: { ...process.env, SUPABASE_DATABASE_URL: url, SUPABASE_DIRECT_URL: url },
      stdio: "pipe",
    });
  } catch (err) {
    await pg.stop().catch(() => undefined);
    throw err;
  }
  provide("pgServer", server);
  return async () => {
    await pg.stop();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
}

declare module "vitest" {
  export interface ProvidedContext {
    pgServer: string;
  }
}
