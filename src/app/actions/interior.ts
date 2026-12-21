"use server";

// Interior designer persistence. The restaurant always comes from the signed-in partner's session,
// never from the client, so one restaurant can never read or write another's interior.

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requirePartner } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { normalizeOpenings } from "@/lib/interior/geometry";
import { validateInterior } from "@/lib/interior/schema";

export type InteriorResult = { ok: true; message: string; version: number; savedAt: string } | { ok: false; error: string };

function refresh(restaurantId: string) {
  revalidatePath("/partner/interior");
  revalidatePath("/partner/tables");
  revalidatePath(`/restaurants/${restaurantId}`);
}

/** Saves the partner's private draft. Diners keep seeing the published version. */
export async function saveInteriorDraft(raw: unknown): Promise<InteriorResult> {
  const { user, restaurant } = await requirePartner();
  const v = validateInterior(raw);
  if (!v.ok) return { ok: false, error: v.error };
  const fixed = validateInterior(normalizeOpenings(v.doc));
  if (!fixed.ok) return { ok: false, error: fixed.error };
  const row = await prisma.restaurantInterior.upsert({
    where: { restaurantId: restaurant.id },
    create: { restaurantId: restaurant.id, draft: fixed.json },
    update: { draft: fixed.json, version: { increment: 1 } },
  });
  await logActivity(user.id, "SETTINGS_CHANGED", "Restaurant", restaurant.id, `interior draft saved (${fixed.doc.objects.length} objects)`);
  refresh(restaurant.id);
  return { ok: true, message: "Draft saved. Publish when you want diners to see it.", version: row.version, savedAt: row.updatedAt.toISOString() };
}

/** Saves (optionally) and publishes the draft so diners see it when choosing a table. */
export async function publishInterior(raw?: unknown): Promise<InteriorResult> {
  const { user, restaurant } = await requirePartner();
  let json: string | null = null;
  if (raw !== undefined) {
    const v = validateInterior(raw);
    if (!v.ok) return { ok: false, error: v.error };
    const fixed = validateInterior(normalizeOpenings(v.doc));
    if (!fixed.ok) return { ok: false, error: fixed.error };
    json = fixed.json;
  } else {
    const row = await prisma.restaurantInterior.findUnique({ where: { restaurantId: restaurant.id } });
    if (!row) return { ok: false, error: "Save a layout before publishing." };
    const check = validateInterior(JSON.parse(row.draft));
    if (!check.ok) return { ok: false, error: check.error };
    json = check.json;
  }
  const now = new Date();
  const row = await prisma.restaurantInterior.upsert({
    where: { restaurantId: restaurant.id },
    create: { restaurantId: restaurant.id, draft: json, published: json, publishedAt: now },
    update: { draft: json, published: json, publishedAt: now, version: { increment: 1 } },
  });
  await logActivity(user.id, "SETTINGS_CHANGED", "Restaurant", restaurant.id, "interior published");
  refresh(restaurant.id);
  return { ok: true, message: "Published. Diners now see this interior when choosing a table.", version: row.version, savedAt: row.updatedAt.toISOString() };
}

/** Throws away unpublished changes (draft goes back to the published version). */
export async function discardInteriorDraft(): Promise<InteriorResult> {
  const { restaurant } = await requirePartner();
  const row = await prisma.restaurantInterior.findUnique({ where: { restaurantId: restaurant.id } });
  if (!row) return { ok: false, error: "There is nothing to discard." };
  if (!row.published) {
    await prisma.restaurantInterior.delete({ where: { restaurantId: restaurant.id } });
  } else {
    await prisma.restaurantInterior.update({ where: { restaurantId: restaurant.id }, data: { draft: row.published, version: { increment: 1 } } });
  }
  refresh(restaurant.id);
  return { ok: true, message: "Unpublished changes discarded.", version: row.version + 1, savedAt: new Date().toISOString() };
}
