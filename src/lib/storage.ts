// Supabase Storage over its REST API. Server only: the service key bypasses every storage policy and must
// never reach a browser, so it is read here and nowhere else.

export const DOCUMENT_BUCKET = "partner-documents"; // private
export const PHOTO_BUCKET = "restaurant-photos"; // public
export const SIGNED_URL_SECONDS = 60;

function config(): { url: string; key: string } | null {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return url && key ? { url, key } : null;
}

export const storageConfigured = () => config() !== null;

async function call(method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}): Promise<Response> {
  const c = config();
  if (!c) throw new Error("Storage is not configured");
  return fetch(`${c.url}/storage/v1${path}`, {
    method,
    headers: { apikey: c.key, Authorization: `Bearer ${c.key}`, ...headers },
    body,
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
}
const json = { "Content-Type": "application/json" };
const encode = (path: string) => path.split("/").map(encodeURIComponent).join("/");

async function describe(res: Response): Promise<string> {
  const b = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
  return `${res.status} ${b.message ?? b.error ?? ""}`.trim();
}

let checked: Promise<void> | null = null;
/** Creates the buckets if needed and refuses to go on if the document bucket is public. */
function ready(): Promise<void> {
  checked ??= (async () => {
    for (const [id, isPublic, types] of [
      [DOCUMENT_BUCKET, false, ["application/pdf", "image/jpeg"]],
      [PHOTO_BUCKET, true, ["image/jpeg"]],
    ] as const) {
      let res = await call("GET", `/bucket/${id}`);
      if (!res.ok) {
        const made = await call("POST", "/bucket", JSON.stringify({ id, name: id, public: isPublic, file_size_limit: 5 * 1024 * 1024, allowed_mime_types: types }), json);
        res = await call("GET", `/bucket/${id}`);
        if (!res.ok) throw new Error(`Bucket ${id}: ${await describe(made.ok ? res : made)}`);
      }
      const b = (await res.json()) as { public?: boolean };
      if (b.public !== isPublic) throw new Error(`Bucket ${id} must be ${isPublic ? "public" : "private"}`);
    }
  })();
  checked.catch(() => (checked = null)); // try again next time
  return checked;
}

export async function putFile(bucket: string, path: string, data: Buffer, mime: string): Promise<void> {
  await ready();
  const res = await call("POST", `/object/${bucket}/${encode(path)}`, new Uint8Array(data), { "Content-Type": mime, "x-upsert": "false", "cache-control": bucket === PHOTO_BUCKET ? "max-age=31536000" : "no-store" });
  if (!res.ok) throw new Error(`Upload: ${await describe(res)}`);
}

export async function removeFiles(bucket: string, paths: string[]): Promise<void> {
  if (!paths.length) return;
  const res = await call("DELETE", `/object/${bucket}`, JSON.stringify({ prefixes: paths }), json);
  if (!res.ok) throw new Error(`Delete: ${await describe(res)}`);
}

/** A link to one private file that stops working after a minute. Check permission before calling. */
export async function signedUrl(path: string): Promise<string> {
  await ready();
  const res = await call("POST", `/object/sign/${DOCUMENT_BUCKET}/${encode(path)}`, JSON.stringify({ expiresIn: SIGNED_URL_SECONDS }), json);
  if (!res.ok) throw new Error(`Sign: ${await describe(res)}`);
  const { signedURL } = (await res.json()) as { signedURL: string };
  return `${config()!.url}/storage/v1${signedURL}`;
}

export const publicUrl = (path: string) => `${config()!.url}/storage/v1/object/public/${PHOTO_BUCKET}/${encode(path)}`;
