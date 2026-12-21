import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { Icon } from "./Icon";

/** Minimal floating link to the dining assistant. Diners only; hidden on the assistant page itself (CSS). */
export async function AssistantFab() {
  const user = await getCurrentUser();
  if (user && user.role !== "CUSTOMER") return null;
  return (
    <Link href="/assistant" className="ai-fab" aria-label="Ask SmartDine AI">
      <Icon name="sparkles" />
      <span>Ask SmartDine AI</span>
    </Link>
  );
}
