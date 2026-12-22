import { getCurrentUser } from "@/lib/auth";
import { sameOrigin } from "@/lib/sameOrigin";
import { uploadPhoto } from "@/lib/services/verification";
import { MAX_UPLOAD_BYTES } from "@/lib/uploads";

export const maxDuration = 60;

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "PARTNER") return Response.json({ error: "Sign in as a partner." }, { status: 401 });
  if (!sameOrigin(req)) return Response.json({ error: "Request refused." }, { status: 403 });
  if (Number(req.headers.get("content-length") ?? Infinity) > MAX_UPLOAD_BYTES + 64 * 1024) return Response.json({ error: "The photo is larger than 4 MB." }, { status: 413 });
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) return Response.json({ error: "Choose a photo." }, { status: 400 });
  const r = await uploadPhoto(user, Buffer.from(await file.arrayBuffer()));
  return r.ok ? Response.json(r.value) : Response.json({ error: r.error }, { status: 422 });
}
