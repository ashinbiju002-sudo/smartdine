import { createHash, timingSafeEqual } from "node:crypto";
import { runDailyUpkeep } from "@/lib/services/verification";
import { syncSubscriptions } from "@/lib/services/plan";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const digest = (s: string) => createHash("sha256").update(s).digest();

/** Called once a day by Vercel Cron, which sends CRON_SECRET. Without that setting it stays closed. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  if (secret.length < 16 || !timingSafeEqual(digest(req.headers.get("authorization") ?? ""), digest(`Bearer ${secret}`))) return new Response("Unauthorized", { status: 401 });
  // Independent jobs: one failing must not stop the other.
  const [upkeep, plans] = await Promise.allSettled([runDailyUpkeep(), syncSubscriptions()]);
  for (const r of [upkeep, plans]) if (r.status === "rejected") console.error("daily job", r.reason);
  const failed = upkeep.status === "rejected" || plans.status === "rejected";
  return Response.json({ ...(upkeep.status === "fulfilled" ? upkeep.value : {}), plans: plans.status === "fulfilled" ? plans.value : null }, { status: failed ? 500 : 200 });
}
