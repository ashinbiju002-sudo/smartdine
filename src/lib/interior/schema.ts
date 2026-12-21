// Restaurant interior document: room settings + placed objects, stored per restaurant as JSON
// (RestaurantInterior.draft / .published) and validated here on every read and write.
//
// Frame: metres, origin at the room's top-left corner, x to the right, z "down" (towards the
// entrance side), matching the 2D plan. `rot` is in degrees, clockwise when seen from above.

import { z } from "zod";

import { FLOOR_MATERIALS, INTERIOR_STYLES, OBJECT_MATERIALS, OBJECT_TYPES, WINDOW_STYLES, catalog, isWallType } from "./catalog";

export * from "./catalog";

export const MAX_OBJECTS = 300;
export const MAX_DOC_BYTES = 200_000;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "colour must be #rrggbb");
const num = (min: number, max: number) => z.number().finite().min(min).max(max);

export const roomSchema = z.object({
  width: num(6, 80),
  depth: num(6, 80),
  wallHeight: num(2.4, 6),
  floor: z.enum(FLOOR_MATERIALS),
  wallColor: hex,
  windowStyle: z.enum(WINDOW_STYLES),
  /** Theme for furniture finishes, table settings and light colour; older documents have none ("classic"). */
  style: z.enum(INTERIOR_STYLES).optional(),
  /** Where the table grid's top-left corner sits in the room. */
  gridX: num(0, 60),
  gridZ: num(0, 60),
});

export const objectSchema = z.object({
  id: z.string().min(1).max(40).regex(/^[\w-]+$/),
  type: z.enum(OBJECT_TYPES),
  x: num(-5, 90),
  z: num(-5, 90),
  rot: num(-360, 360),
  w: num(0.05, 80),
  d: num(0.02, 20),
  h: num(0.02, 8),
  color: hex.optional(),
  material: z.enum(OBJECT_MATERIALS).optional(),
  variant: z.string().max(20).optional(),
  label: z.string().trim().max(40).optional(),
  /** Openings only: host wall, distance of the opening's centre from the wall's centre, sill height. */
  wallId: z.string().max(40).optional(),
  offset: num(-40, 40).optional(),
  sill: num(0, 5).optional(),
});

export const interiorSchema = z
  .object({
    v: z.literal(1),
    room: roomSchema,
    objects: z.array(objectSchema).max(MAX_OBJECTS),
  })
  .superRefine((doc, ctx) => {
    const ids = new Set<string>();
    const walls = new Set(doc.objects.filter((o) => isWallType(o.type)).map((o) => o.id));
    doc.objects.forEach((o, i) => {
      if (ids.has(o.id)) ctx.addIssue({ code: "custom", path: ["objects", i, "id"], message: "duplicate id" });
      ids.add(o.id);
      const cat = catalog(o.type);
      if (cat.opening && (!o.wallId || !walls.has(o.wallId))) ctx.addIssue({ code: "custom", path: ["objects", i, "wallId"], message: `${cat.label} must sit in a wall` });
      if (o.variant && !(cat.variants ?? []).some((v) => v.id === o.variant)) ctx.addIssue({ code: "custom", path: ["objects", i, "variant"], message: "unknown style" });
      if (o.material && cat.materials && !cat.materials.includes(o.material)) ctx.addIssue({ code: "custom", path: ["objects", i, "material"], message: "material not allowed" });
    });
  });

export type RoomSettings = z.infer<typeof roomSchema>;
export type InteriorObject = z.infer<typeof objectSchema>;
export type InteriorDoc = z.infer<typeof interiorSchema>;

/** Parses a stored document; null when missing or invalid (callers fall back to a default). */
export function parseInterior(json: string | null | undefined): InteriorDoc | null {
  if (!json) return null;
  try {
    const r = interiorSchema.safeParse(JSON.parse(json));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

/** Validates an incoming document (size limit included). */
export function validateInterior(raw: unknown): { ok: true; doc: InteriorDoc; json: string } | { ok: false; error: string } {
  const r = interiorSchema.safeParse(raw);
  if (!r.success) {
    const i = r.error.issues[0];
    return { ok: false, error: `Layout is invalid (${i.path.join(".") || "document"}: ${i.message}).` };
  }
  const json = JSON.stringify(r.data);
  if (json.length > MAX_DOC_BYTES) return { ok: false, error: "Layout is too large. Remove some objects and try again." };
  return { ok: true, doc: r.data, json };
}
