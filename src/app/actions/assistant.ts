"use server";

import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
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

export async function askAssistantAction(question: string, context?: unknown): Promise<AssistantAnswer> {
  const q = String(question ?? "").trim();
  if (q.length < 1) {
    return { answer: "Please type a question.", facts: [], usedAI: false, intents: [] };
  }
  const parsed = ContextSchema.safeParse(context ?? {});
  const ctx = parsed.success ? parsed.data : { history: [], suggested: [] };
  const user = await getCurrentUser();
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
