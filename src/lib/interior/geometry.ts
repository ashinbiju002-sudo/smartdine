// Pure geometry shared by the 2D plan, the 3D scene and the designer. No three.js here.

import { CELL } from "@/lib/logic/floor3d";
import { FLOOR_COLS } from "@/lib/logic/floor";
import { catalog, isWallType } from "./catalog";
import type { InteriorDoc, InteriorObject, RoomSettings } from "./schema";

export const deg = (r: number) => (r * Math.PI) / 180;

/** Unit vector along an object's local x axis in plan space (x right, z down), for `rot` degrees clockwise. */
export function axis(rot: number): [number, number] {
  return [Math.cos(deg(rot)), Math.sin(deg(rot))];
}

/** three.js rotation.y for a plan rotation (three's +y rotation is counter-clockwise from above). */
export const threeRotY = (rot: number) => -deg(rot);

/** Centre of table grid cell (x, y) in room coordinates. */
export function cellCenter(room: Pick<RoomSettings, "gridX" | "gridZ">, x: number, y: number): [number, number] {
  return [room.gridX + (x + 0.5) * CELL, room.gridZ + (y + 0.5) * CELL];
}

/** Grid cell under a room point, or null when outside the table grid. */
export function pointToCell(room: Pick<RoomSettings, "gridX" | "gridZ">, px: number, pz: number, cols: number, rows: number): { x: number; y: number } | null {
  const x = Math.floor((px - room.gridX) / CELL);
  const y = Math.floor((pz - room.gridZ) / CELL);
  if (x < 0 || y < 0 || x >= cols || y >= rows) return null;
  return { x, y };
}

/** Room size actually drawn: never smaller than the table grid plus a small margin. */
export function effectiveRoom(room: RoomSettings, rows: number, cols = FLOOR_COLS): { width: number; depth: number } {
  return {
    width: Math.max(room.width, room.gridX + cols * CELL + 0.5),
    depth: Math.max(room.depth, room.gridZ + rows * CELL + 0.5),
  };
}

/** End points of a wall (or any object's long axis). */
export function wallEnds(o: Pick<InteriorObject, "x" | "z" | "w" | "rot">): [[number, number], [number, number]] {
  const [ax, az] = axis(o.rot);
  const h = o.w / 2;
  return [
    [o.x - ax * h, o.z - az * h],
    [o.x + ax * h, o.z + az * h],
  ];
}

/** Rebuilds a wall's centre/length/rotation from two end points (2D endpoint handles). */
export function wallFromEnds(a: [number, number], b: [number, number]): { x: number; z: number; w: number; rot: number } {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  return { x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, w: Math.max(0.2, Math.hypot(dx, dz)), rot: (Math.atan2(dz, dx) * 180) / Math.PI };
}

const EDGE = 0.05;

/** Keeps an opening inside its wall: width never exceeds the wall, offset keeps both jambs on the wall. */
export function clampOpening(wallLen: number, offset: number, width: number): { offset: number; width: number } {
  const w = Math.max(0.3, Math.min(width, wallLen - EDGE * 2));
  const lim = Math.max(0, wallLen / 2 - w / 2 - EDGE);
  return { offset: Math.max(-lim, Math.min(lim, offset)), width: w };
}

/** Clamps an opening's height and sill to its wall's height. */
export function clampOpeningHeight(wallH: number, sill: number, h: number): { sill: number; h: number } {
  const hh = Math.max(0.3, Math.min(h, wallH - 0.05));
  return { sill: Math.max(0, Math.min(sill, wallH - hh - 0.05)), h: hh };
}

/** World position and rotation of an opening placed in a wall. */
export function openingWorld(wall: Pick<InteriorObject, "x" | "z" | "rot">, offset: number): { x: number; z: number; rot: number } {
  const [ax, az] = axis(wall.rot);
  return { x: wall.x + ax * offset, z: wall.z + az * offset, rot: wall.rot };
}

/** Projects a point onto a wall: signed offset along it from the centre, and distance from its line. */
export function projectOnWall(wall: Pick<InteriorObject, "x" | "z" | "rot">, px: number, pz: number): { offset: number; dist: number } {
  const [ax, az] = axis(wall.rot);
  const dx = px - wall.x;
  const dz = pz - wall.z;
  return { offset: dx * ax + dz * az, dist: Math.abs(-dx * az + dz * ax) };
}

/** The wall nearest a point (within the wall's length), with the projected offset. */
export function nearestWallTo(objects: InteriorObject[], px: number, pz: number): { wall: InteriorObject; offset: number; dist: number } | null {
  let best: { wall: InteriorObject; offset: number; dist: number } | null = null;
  for (const w of objects) {
    if (!isWallType(w.type)) continue;
    const p = projectOnWall(w, px, pz);
    const over = Math.max(0, Math.abs(p.offset) - w.w / 2);
    const d = Math.hypot(p.dist, over);
    if (!best || d < best.dist) best = { wall: w, offset: p.offset, dist: d };
  }
  return best;
}

/** Openings hosted by a wall, sorted along it, as [start, end] intervals in wall-offset space. */
export function openingsOn(objects: InteriorObject[], wallId: string): { o: InteriorObject; a: number; b: number }[] {
  return objects
    .filter((o) => catalog(o.type).opening && o.wallId === wallId)
    .map((o) => ({ o, a: (o.offset ?? 0) - o.w / 2, b: (o.offset ?? 0) + o.w / 2 }))
    .sort((p, q) => p.a - q.a);
}

/** Centre of the widest free stretch of a wall (for placing a new window/door), or null if under `need` metres. */
export function freeSpotOn(objects: InteriorObject[], wall: InteriorObject, need: number): number | null {
  const half = wall.w / 2 - EDGE;
  let cursor = -half;
  let best: { c: number; len: number } | null = null;
  for (const { a, b } of [...openingsOn(objects, wall.id), { a: half, b: half }]) {
    const len = a - cursor;
    if (len >= need + 0.2 && (!best || len > best.len)) best = { c: (cursor + a) / 2, len };
    cursor = Math.max(cursor, b);
  }
  return best ? best.c : null;
}

/**
 * True when the wall stands between the camera and what it looks at, i.e. the camera and the
 * orbit target are on opposite sides of the wall's plane. Such walls fade so they never hide the room.
 */
export function wallBlocksView(wall: Pick<InteriorObject, "x" | "z" | "rot">, cam: [number, number], target: [number, number]): boolean {
  const [ax, az] = axis(wall.rot);
  const nx = -az;
  const nz = ax;
  const side = (p: [number, number]) => (p[0] - wall.x) * nx + (p[1] - wall.z) * nz;
  const c = side(cam);
  const t = side(target);
  return Math.sign(c) !== Math.sign(t) && Math.abs(c) > 0.05;
}

/** Keeps every opening valid after its wall moved or was resized; drops openings whose wall is gone. */
export function normalizeOpenings(doc: InteriorDoc): InteriorDoc {
  const walls = new Map(doc.objects.filter((o) => isWallType(o.type)).map((o) => [o.id, o]));
  const objects: InteriorObject[] = [];
  for (const o of doc.objects) {
    if (!catalog(o.type).opening) {
      objects.push(o);
      continue;
    }
    const wall = o.wallId ? walls.get(o.wallId) : undefined;
    if (!wall) continue;
    const { offset, width } = clampOpening(wall.w, o.offset ?? 0, o.w);
    const { sill, h } = clampOpeningHeight(wall.h, o.sill ?? 0, o.h);
    const pos = openingWorld(wall, offset);
    objects.push({ ...o, offset, w: width, sill, h, x: pos.x, z: pos.z, rot: pos.rot, d: Math.max(o.d, wall.d + 0.02) });
  }
  return { ...doc, objects };
}
