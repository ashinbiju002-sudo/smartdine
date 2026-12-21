import { aiProviderStatus, describeAiError } from "@/lib/ai";
import { prisma } from "@/lib/db";
import { AssistantChat } from "@/components/AssistantChat";
import { PageHeader } from "@/components/ui";

export const metadata = { title: "Dining assistant" };
export const dynamic = "force-dynamic";

export default async function AssistantPage() {
  const restaurants = await prisma.restaurant.findMany({
    where: { status: "APPROVED" },
    select: { id: true, name: true, area: true, cuisines: true, imageUrl: true, rating: true },
  });
  const status = aiProviderStatus();
  const failing = status.lastError && (!status.lastOk || status.lastError.at > status.lastOk.at);
  const tone = !status.configured || failing ? "alert-warn" : "alert-info";
  const message = !status.configured
    ? "Fallback mode: no GEMINI_API_KEY is configured, so the assistant answers from SmartDine's data with simple rules. All features still work."
    : failing && status.lastError
      ? `AI mode: Gemini (${status.models.join(", ")}). The last request failed: ${describeAiError(status.lastError)} Replies use fallback mode until Gemini responds.`
      : `AI mode: Gemini (${status.models[0]}) chats with you using SmartDine's current data. Each reply shows which mode answered it.`;

  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      <PageHeader
        title="Dining assistant"
        subtitle="Ask about restaurants, menus, hours, free tables, deals or your bookings. Answers come only from SmartDine's current data."
      />
      <div className={`alert ${tone}`}>{message}</div>
      <AssistantChat restaurants={restaurants} />
    </div>
  );
}
