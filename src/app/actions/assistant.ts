"use server";

import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { clientIp } from "@/lib/clientIp";
import { isLimited, recordFailure } from "@/lib/rateLimit";
import { askAssistant, type AssistantAnswer } from "@/lib/services/assistant";

// Conversation state is kept in the browser and sent with each question. It is untrusted:
// lengths are capped here, and restaurant names are checked against the database in the service.
const ContextSchema = z.object({
  history: z
    .array(z.object({ role: z.enum(["user", "bot"]), text: z.string().max(4000) }))
    .max(40)
    .default([]),
  suggested: z.array(z.string().max(120)).max(50).default([]),
});

// The assistant is open to guests and each question can call a paid AI provider.
const ASK_WINDOW_MS = 5 * 60_000;
const MAX_ASKS = 30;

export async function askAssistantAction(question: string, context?: unknown): Promise<AssistantAnswer> {
  const q = String(question ?? "").trim();
  if (q.length < 1) {
    return { answer: "Please type a question.", facts: [], usedAI: false, intents: [] };
  }
  const parsed = ContextSchema.safeParse(context ?? {});
  const ctx = parsed.success ? parsed.data : { history: [], suggested: [] };
  const user = await getCurrentUser();
  const key = `ask:${user?.id ?? (await clientIp())}`;
  const limit = isLimited(key, MAX_ASKS);
  if (limit.limited) {
    const mins = Math.ceil(limit.retryAfterSec / 60);
    return { answer: `You have asked a lot of questions in a short time. Please try again in ${mins} minute${mins === 1 ? "" : "s"}.`, facts: [], usedAI: false, intents: [] };
  }
  recordFailure(key, ASK_WINDOW_MS);
  try {
    return await askAssistant(q, user, ctx);
  } catch (err) {
    console.error("[assistant] request failed:", err instanceof Error ? err.message : err);
    return {
      answer: "The assistant hit an internal error. You can still browse restaurants, menus and deals directly.",
      facts: [],
      usedAI: false,
      intents: [],
      provider: { mode: "fallback", reason: "Internal server error in the assistant (see server log)." },
    };
  }
}
