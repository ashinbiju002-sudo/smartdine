import { createHash, timingSafeEqual } from "node:crypto";
import { runDailyUpkeep } from "@/lib/services/verification";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const digest = (s: string) => createHash("sha256").update(s).digest();

/** Called once a day by Vercel Cron, which sends CRON_SECRET. Without that setting it stays closed. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  if (secret.length < 16 || !timingSafeEqual(digest(req.headers.get("authorization") ?? ""), digest(`Bearer ${secret}`))) return new Response("Unauthorized", { status: 401 });
  return Response.json(await runDailyUpkeep());
}
