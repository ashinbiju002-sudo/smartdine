import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Prisma reads .env by itself. These win over it, so no test can ever reach the real database or send real mail.
const nowhere = "postgresql://nobody:nothing@127.0.0.1:1/none";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    globalSetup: ["tests/support/postgres.ts"],
    env: { SUPABASE_DATABASE_URL: nowhere, SUPABASE_DIRECT_URL: nowhere, SMTP_HOST: "" },
  },
});
