import { prisma } from "@/lib/db";
import { layoutTables, type FloorTable } from "@/lib/logic/floor";
import { defaultInterior } from "./defaults";
import { parseInterior, type InteriorDoc } from "./schema";

export interface LoadedInterior {
  doc: InteriorDoc;
  /** "draft" | "published" | "default" (not saved yet). */
  source: "draft" | "published" | "default";
  hasDraftChanges: boolean;
  publishedAt: Date | null;
  version: number;
}

/**
 * Loads a restaurant's interior. Partners (`which: "draft"`) get their draft, falling back to the
 * published copy; diners (`which: "published"`) only ever get the published copy. Both fall back to
 * a starter room generated from this restaurant's own tables, themed on its name and cuisines (`known`
 * passes those in when the caller already has them).
 */
export async function loadInterior(restaurantId: string, tables: FloorTable[], which: "draft" | "published", known?: { name: string; cuisines: string }): Promise<LoadedInterior> {
  const [row, profile] = await Promise.all([
    prisma.restaurantInterior.findUnique({ where: { restaurantId } }),
    known ?? prisma.restaurant.findUnique({ where: { id: restaurantId }, select: { name: true, cuisines: true } }),
  ]);
  const published = parseInterior(row?.published);
  const draft = which === "draft" ? parseInterior(row?.draft) : null;
  const meta = { hasDraftChanges: !!row && row.draft !== row.published, publishedAt: row?.publishedAt ?? null, version: row?.version ?? 0 };
  if (draft) return { doc: draft, source: "draft", ...meta };
  if (published) return { doc: published, source: "published", ...meta };
  const { placed, rows } = layoutTables(tables);
  return { doc: defaultInterior(restaurantId, placed, Math.max(4, rows + 1), profile ?? undefined), source: "default", ...meta };
}
