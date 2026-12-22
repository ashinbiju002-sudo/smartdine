import { getCurrentUser } from "@/lib/auth";
import { documentFor } from "@/lib/services/verification";
import { signedUrl } from "@/lib/storage";

/** Checks permission on every request, then hands over a link that works for one minute. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
  const user = await getCurrentUser();
  // The same answer for "missing" and "not yours".
  const doc = user ? await documentFor(user, (await params).id) : null;
  if (!doc) return new Response("Document not found.", { status: 404, headers });
  try {
    return new Response(null, { status: 303, headers: { ...headers, Location: await signedUrl(doc.path) } });
  } catch (err) {
    console.error("document link", err instanceof Error ? err.message : err);
    return new Response("The document could not be opened. Please try again.", { status: 502, headers });
  }
}
