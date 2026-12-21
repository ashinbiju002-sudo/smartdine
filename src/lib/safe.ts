/**
 * Returns `path` only when it is a same-site relative path, otherwise `fallback`.
 * Blocks protocol-relative ("//evil.com") and backslash ("/\evil.com") forms that browsers
 * treat as external URLs, plus control characters.
 */
export function safePath(path: string | null | undefined, fallback: string): string {
  const p = (path ?? "").trim();
  if (!p.startsWith("/") || p.startsWith("//") || p.startsWith("/\\") || /[\u0000-\u001f\\]/.test(p)) return fallback;
  return p;
}

/** Image URL accepted for restaurant covers: a local /images/... file or an https URL. */
export function safeImageUrl(url: string): string | null {
  const u = url.trim();
  if (u === "") return "";
  if (/^\/images\/[\w./-]+\.(jpe?g|png|webp|avif)$/i.test(u) && !u.includes("..")) return u;
  try {
    const parsed = new URL(u);
    return parsed.protocol === "https:" && u.length <= 500 ? parsed.toString() : null;
  } catch {
    return null;
  }
}
