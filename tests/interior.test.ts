import { describe, expect, it } from "vitest";
import { defaultInterior, styleFor } from "@/lib/interior/defaults";
import {
  cellCenter,
  clampOpening,
  clampOpeningHeight,
  effectiveRoom,
  freeSpotOn,
  nearestWallTo,
  normalizeOpenings,
  openingWorld,
  pointToCell,
  wallBlocksView,
  wallEnds,
  wallFromEnds,
} from "@/lib/interior/geometry";
import { MAX_OBJECTS, parseFeatures, parseInterior, validateInterior, type InteriorDoc } from "@/lib/interior/schema";

const tables = [
  { zone: "Window", x: 0, y: 1 },
  { zone: "Main hall", x: 2, y: 2 },
  { zone: "Terrace", x: 5, y: 3 },
];

describe("defaultInterior", () => {
  it("produces a valid document", () => {
    const doc = defaultInterior("rest-a", tables, 5);
    const v = validateInterior(doc);
    expect(v.ok).toBe(true);
    expect(doc.objects.filter((o) => o.type === "wall")).toHaveLength(4);
    expect(doc.objects.some((o) => o.type === "door" && o.variant === "double")).toBe(true);
  });
  it("differs between restaurants and follows each restaurant's own tables", () => {
    const a = defaultInterior("cmxokhzfd000dvxxgu9fhktqr", tables, 5);
    const b = defaultInterior("cmxokhzfe000evxxgabcdefgh", [{ zone: "Main", x: 0, y: 0 }], 8);
    expect(JSON.stringify(a)).not.toEqual(JSON.stringify(b));
    expect(b.room.depth).toBeGreaterThan(a.room.depth); // more rows, deeper room
    // window table at the left edge gets a window on the left wall
    expect(a.objects.some((o) => o.type === "window" && o.wallId === "wall-left")).toBe(true);
    // terrace table gets greenery
    expect(a.objects.some((o) => o.id.startsWith("plant-g"))).toBe(true);
    expect(b.objects.some((o) => o.id.startsWith("plant-g"))).toBe(false);
  });
  it("is deterministic for the same restaurant", () => {
    expect(defaultInterior("r1", tables, 5)).toEqual(defaultInterior("r1", tables, 5));
  });
  it("keeps the table grid inside the room", () => {
    const doc = defaultInterior("r2", tables, 6);
    const e = effectiveRoom(doc.room, 6);
    expect(e.width).toBe(doc.room.width);
    expect(e.depth).toBe(doc.room.depth);
  });
});

describe("themed starter rooms", () => {
  const seeded: [string, string, string][] = [
    ["Malabar Spice House", "Kerala, South Indian, Seafood", "kerala"],
    ["Coastal Catch", "Seafood, Kerala", "coastal"],
    ["Green Leaf Veg Kitchen", "South Indian, Kerala", "garden"],
    ["Dragon Wok", "Chinese", "oriental"],
    ["Trattoria Fort", "Italian, Continental", "trattoria"],
    ["Bean & Brew Cafe", "Cafe, Continental, Desserts", "cafe"],
    ["Biryani Junction", "Kerala, North Indian", "heritage"],
  ];
  it("picks a theme from the restaurant's name and cuisines", () => {
    for (const [name, cuisines, style] of seeded) expect(styleFor({ name, cuisines })).toBe(style);
    expect(styleFor({ name: "The Corner Table", cuisines: "Continental" })).toBe("classic");
    expect(styleFor(undefined)).toBe("classic");
  });
  it("builds a valid room with signature pieces for every theme", () => {
    const signature: Record<string, string> = { kerala: "oilLamp", coastal: "fishingNet", garden: "divider", oriental: "lantern", trattoria: "oven", cafe: "counter", heritage: "counter" };
    for (const [name, cuisines, style] of seeded) {
      const doc = defaultInterior(`id-${name}`, tables, 5, { name, cuisines });
      const v = validateInterior(doc);
      expect(v.ok, `${name}: ${v.ok ? "" : v.error}`).toBe(true);
      expect(doc.room.style).toBe(style);
      expect(doc.objects.some((o) => o.type === signature[style]), name).toBe(true);
      // every piece stays inside the room
      for (const o of doc.objects.filter((x) => !x.wallId && x.type !== "wall")) {
        expect(o.x, `${name} ${o.id}`).toBeGreaterThanOrEqual(0);
        expect(o.x).toBeLessThanOrEqual(doc.room.width);
        expect(o.z).toBeGreaterThanOrEqual(0);
        expect(o.z).toBeLessThanOrEqual(doc.room.depth);
      }
    }
  });
  it("keeps windows off a back wall that holds a signature piece", () => {
    const doc = defaultInterior("t1", [], 4, { name: "Trattoria Fort", cuisines: "Italian" });
    expect(doc.objects.some((o) => o.type === "window" && o.wallId === "wall-back")).toBe(false);
    expect(doc.objects.some((o) => o.type === "window")).toBe(true);
  });
  it("leaves rooms without a profile unthemed", () => {
    expect(defaultInterior("r1", tables, 5).room.style).toBeUndefined();
  });
});

describe("validateInterior", () => {
  const base = (): InteriorDoc => defaultInterior("r3", tables, 4);
  it("rejects openings without a host wall", () => {
    const d = base();
    d.objects.push({ id: "orphan", type: "window", x: 1, z: 1, rot: 0, w: 1, d: 0.1, h: 1, wallId: "nope" });
    expect(validateInterior(d)).toMatchObject({ ok: false });
  });
  it("rejects duplicate ids, unknown types, bad colours and disallowed materials", () => {
    const d1 = base();
    d1.objects.push({ ...d1.objects[0] });
    expect(validateInterior(d1).ok).toBe(false);
    expect(validateInterior({ ...base(), objects: [{ ...base().objects[0], type: "spaceship" }] }).ok).toBe(false);
    expect(validateInterior({ ...base(), room: { ...base().room, wallColor: "red" } }).ok).toBe(false);
    const d2 = base();
    d2.objects[0] = { ...d2.objects[0], material: "velvet" };
    expect(validateInterior(d2).ok).toBe(false);
  });
  it("rejects out-of-range values and too many objects", () => {
    expect(validateInterior({ ...base(), room: { ...base().room, width: 500 } }).ok).toBe(false);
    const d = base();
    const many = Array.from({ length: MAX_OBJECTS + 1 }, (_, i) => ({ id: `p${i}`, type: "plant" as const, x: 1, z: 1, rot: 0, w: 0.5, d: 0.5, h: 1 }));
    expect(validateInterior({ ...d, objects: many }).ok).toBe(false);
  });
  it("parseInterior returns null for garbage", () => {
    expect(parseInterior("{not json")).toBeNull();
    expect(parseInterior(JSON.stringify({ v: 2 }))).toBeNull();
    expect(parseInterior(JSON.stringify(base()))).not.toBeNull();
  });
});

describe("interior geometry", () => {
  it("maps grid cells into the room and back", () => {
    const room = { gridX: 1.5, gridZ: 2 };
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 6; x++) {
        const [px, pz] = cellCenter(room, x, y);
        expect(pointToCell(room, px, pz, 6, 4)).toEqual({ x, y });
      }
    expect(pointToCell(room, 0.5, 0.5, 6, 4)).toBeNull();
  });
  it("round-trips wall end points", () => {
    const w = { x: 5, z: 3, w: 4, rot: 30 };
    const [a, b] = wallEnds(w);
    const back = wallFromEnds(a, b);
    expect(back.x).toBeCloseTo(5);
    expect(back.z).toBeCloseTo(3);
    expect(back.w).toBeCloseTo(4);
    expect(back.rot).toBeCloseTo(30);
  });
  it("clamps openings inside their wall", () => {
    expect(clampOpening(4, 10, 1)).toEqual({ offset: 1.45, width: 1 });
    expect(clampOpening(1, 0, 3).width).toBeCloseTo(0.9);
    expect(clampOpeningHeight(3, 2.5, 1.5)).toEqual({ sill: 1.45, h: 1.5 });
  });
  it("places an opening along a rotated wall", () => {
    const p = openingWorld({ x: 0, z: 0, rot: 90 }, 2);
    expect(p.x).toBeCloseTo(0);
    expect(p.z).toBeCloseTo(2);
  });
  it("finds the nearest wall and a free spot on it", () => {
    const doc = defaultInterior("r4", [], 4);
    expect(nearestWallTo(doc.objects, doc.room.width / 2, 0.3)?.wall.id).toBe("wall-back");
    const left = doc.objects.find((o) => o.id === "wall-left")!;
    const spot = freeSpotOn(doc.objects, left, 1.5);
    expect(spot).not.toBeNull();
  });
  it("fades walls between the camera and the target only", () => {
    const front = { x: 10, z: 20, rot: 0 }; // wall along x at z=20
    expect(wallBlocksView(front, [10, 35], [10, 10])).toBe(true); // camera in front of room, looking in
    expect(wallBlocksView(front, [10, 15], [10, 10])).toBe(false); // camera inside
    const back = { x: 10, z: 0, rot: 0 };
    expect(wallBlocksView(back, [10, 35], [10, 10])).toBe(false); // far wall stays visible
  });
  it("normalizes openings after a wall shrinks and drops orphans", () => {
    const doc = defaultInterior("r5", [], 4);
    const back = doc.objects.find((o) => o.id === "wall-back")!;
    back.w = 3;
    doc.objects = doc.objects.filter((o) => o.id !== "wall-left");
    const n = normalizeOpenings(doc);
    for (const o of n.objects.filter((q) => q.wallId === "wall-back")) {
      expect(Math.abs(o.offset ?? 0) + o.w / 2).toBeLessThanOrEqual(1.5);
    }
    expect(n.objects.some((o) => o.wallId === "wall-left")).toBe(false);
    expect(validateInterior(n).ok).toBe(true);
  });
});

describe("parseFeatures", () => {
  it("keeps known features once, in order", () => {
    expect(parseFeatures("window, booth,window,spaceship")).toEqual(["window", "booth"]);
    expect(parseFeatures("")).toEqual([]);
  });
});
