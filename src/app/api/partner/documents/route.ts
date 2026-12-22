import { getCurrentUser } from "@/lib/auth";
import { sameOrigin } from "@/lib/sameOrigin";
import { uploadDocument } from "@/lib/services/verification";
import { MAX_UPLOAD_BYTES } from "@/lib/uploads";

export const maxDuration = 60;

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "PARTNER") return Response.json({ error: "Sign in as a partner." }, { status: 401 });
  if (!sameOrigin(req)) return Response.json({ error: "Request refused." }, { status: 403 });
  if (Number(req.headers.get("content-length") ?? Infinity) > MAX_UPLOAD_BYTES + 64 * 1024) return Response.json({ error: "The file is larger than 4 MB." }, { status: 413 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File)) return Response.json({ error: "Choose a file." }, { status: 400 });
  const r = await uploadDocument(user, {
    kind: String(form.get("kind") ?? ""),
    number: String(form.get("number") ?? ""),
    expiresOn: String(form.get("expiresOn") ?? ""),
    fileName: file.name,
    data: Buffer.from(await file.arrayBuffer()),
  });
  return r.ok ? Response.json({ id: r.value.id }) : Response.json({ error: r.error }, { status: 422 });
}
