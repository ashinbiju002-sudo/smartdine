import { headers } from "next/headers";

/**
 * Address used for rate limits. A visitor can send their own X-Forwarded-For, and proxies append the
 * address they saw, so only the last entry is trustworthy. With more than one proxy in front of the
 * app, take the entry that many places from the end instead.
 */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",").at(-1)?.trim() || h.get("x-real-ip")?.trim() || "local";
}
