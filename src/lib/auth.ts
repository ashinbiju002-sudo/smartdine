import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import type { Restaurant, User } from "@prisma/client";
import { prisma } from "./db";

const COOKIE = "sd_session";
const TTL_DAYS = 7;

export type Role = "CUSTOMER" | "PARTNER" | "ADMIN";

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

let dummy: Promise<string> | null = null;
/** A real bcrypt hash of a random value, compared against when an email is unknown (timing-safe login). */
export function dummyPasswordHash(): Promise<string> {
  dummy ??= bcrypt.hash(crypto.randomBytes(16).toString("hex"), 10);
  return dummy;
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/** Creates a DB-backed session. Only the token hash is stored server-side. */
export async function createSession(userId: string): Promise<void> {
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + TTL_DAYS * 86_400_000);
  // Housekeeping: drop this user's expired sessions whenever a new one is issued.
  await prisma.session.deleteMany({ where: { userId, expiresAt: { lt: new Date() } } });
  await prisma.session.create({ data: { id: hashToken(token), userId, expiresAt } });
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await prisma.session.deleteMany({ where: { id: hashToken(token) } });
  jar.delete(COOKIE);
}

export const getCurrentUser = cache(async (): Promise<User | null> => {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { id: hashToken(token) },
    include: { user: true },
  });
  if (!session) return null;
  if (session.expiresAt < new Date()) {
    await prisma.session.deleteMany({ where: { id: session.id } });
    return null;
  }
  if (session.user.status !== "ACTIVE") return null;
  return session.user;
});

/** Server-side role guard for pages and actions. */
export async function requireUser(roles?: Role[]): Promise<User> {
  const user = await getCurrentUser();
  if (!user) {
    const path = (await headers()).get("x-pathname") ?? "";
    redirect(path.startsWith("/") && !path.startsWith("//") && !path.startsWith("/login") ? `/login?next=${encodeURIComponent(path)}` : "/login");
  }
  if (roles && !roles.includes(user.role as Role)) {
    redirect(`/?error=${encodeURIComponent("You do not have access to that area.")}`);
  }
  return user;
}

/** Partner guard: returns the partner and their restaurant, or sends them to onboarding. */
export async function requirePartner(): Promise<{ user: User; restaurant: Restaurant }> {
  const user = await requireUser(["PARTNER"]);
  const restaurant = await prisma.restaurant.findFirst({
    where: { ownerId: user.id },
    orderBy: { createdAt: "asc" },
  });
  if (!restaurant) redirect("/partner/onboarding");
  return { user, restaurant };
}

export function homeFor(role: string): string {
  if (role === "ADMIN") return "/admin";
  if (role === "PARTNER") return "/partner";
  return "/dashboard";
}
