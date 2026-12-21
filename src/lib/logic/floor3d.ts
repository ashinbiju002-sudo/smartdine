// Pure geometry for the 3D floor view: grid <-> world mapping, table footprints and chair placement.
// Kept free of three.js so it can be unit-tested and shared by any renderer.

import type { TableShape } from "./floor";

/** World size of one floor-plan grid cell (metres). */
export const CELL = 3;
/** Half the depth of a chair, measured from its centre. */
export const CHAIR_HALF = 0.21;

export interface Footprint {
  shape: TableShape;
  /** Width along x (or diameter for round). */
  w: number;
  /** Depth along z (or diameter for round). */
  d: number;
}

/** Tabletop size for a shape and seat count, kept inside one grid cell with room for chairs. */
export function tableFootprint(shape: TableShape, capacity: number): Footprint {
  const seats = Math.max(1, capacity);
  if (shape === "round") {
    const dia = Math.min(1.6, 0.7 + seats * 0.1);
    return { shape, w: dia, d: dia };
  }
  if (shape === "square") {
    const side = Math.min(1.4, 0.75 + Math.ceil(seats / 4) * 0.22);
    return { shape, w: side, d: side };
  }
  const perSide = Math.ceil(Math.max(0, seats - 2) / 2);
  return { shape, w: Math.min(1.9, 0.9 + perSide * 0.28), d: 0.85 };
}

export interface ChairSpot {
  x: number;
  z: number;
  /** Rotation about y so the chair faces the table centre. */
  rot: number;
  /** Size factor (< 1 only when many chairs share one side). */
  scale: number;
}

const CHAIR_GAP = 0.32;

/**
 * Chair positions (relative to the table centre) for a given footprint and seat count.
 * Round: evenly around the rim. Square: spread across the four sides. Rectangular: an end chair at
 * each short side when there are 3+ seats, the rest split along the long sides.
 */
export function chairPositions(fp: Footprint, capacity: number): ChairSpot[] {
  const n = Math.max(0, Math.min(20, Math.floor(capacity)));
  if (n === 0) return [];
  const facing = (x: number, z: number) => Math.atan2(-x, -z);

  if (fp.shape === "round") {
    const r = fp.w / 2 + CHAIR_GAP;
    return Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2 + Math.PI / n;
      const x = Math.sin(a) * r;
      const z = Math.cos(a) * r;
      return { x, z, rot: facing(x, z), scale: Math.min(1, (2 * Math.PI * r) / n / 0.5) };
    });
  }

  const spots: ChairSpot[] = [];
  const hw = fp.w / 2 + CHAIR_GAP;
  const hd = fp.d / 2 + CHAIR_GAP;
  // Seats per side: [front(+z), back(-z), right(+x), left(-x)]
  let sides: [number, number, number, number];
  if (fp.shape === "square") {
    const base = Math.floor(n / 4);
    const extra = n % 4;
    sides = [base + (extra > 0 ? 1 : 0), base + (extra > 1 ? 1 : 0), base + (extra > 2 ? 1 : 0), base];
  } else {
    const ends = n >= 3 ? Math.min(2, n - 2) : 0;
    const long = n - ends;
    sides = [Math.ceil(long / 2), Math.floor(long / 2), ends > 0 ? 1 : 0, ends > 1 ? 1 : 0];
  }
  const spread = (count: number, len: number) =>
    Array.from({ length: count }, (_, i) => (count === 1 ? 0 : -len / 2 + (len / (count - 1)) * i) * 0.82);
  // chairs shrink when a side is crowded so they never overlap each other
  const fit = (count: number, len: number) => (count <= 1 ? 1 : Math.min(1, (len * 0.82) / (count - 1) / 0.48));
  const sFront = fit(sides[0], fp.w);
  const sBack = fit(sides[1], fp.w);
  const sSide = Math.min(fit(sides[2], fp.d), fit(sides[3], fp.d));
  for (const x of spread(sides[0], fp.w)) spots.push({ x, z: hd, rot: Math.PI, scale: sFront });
  for (const x of spread(sides[1], fp.w)) spots.push({ x, z: -hd, rot: 0, scale: sBack });
  for (const z of spread(sides[2], fp.d)) spots.push({ x: hw, z, rot: -Math.PI / 2, scale: sSide });
  for (const z of spread(sides[3], fp.d)) spots.push({ x: -hw, z, rot: Math.PI / 2, scale: sSide });
  return spots;
}

/** Centre of grid cell (x, y) in world space, with the plan centred on the origin. */
export function cellToWorld(x: number, y: number, cols: number, rows: number): [number, number] {
  return [(x - cols / 2 + 0.5) * CELL, (y - rows / 2 + 0.5) * CELL];
}

/** Grid cell under a world point, or null when outside the plan. */
export function worldToCell(wx: number, wz: number, cols: number, rows: number): { x: number; y: number } | null {
  const x = Math.floor(wx / CELL + cols / 2);
  const y = Math.floor(wz / CELL + rows / 2);
  if (x < 0 || y < 0 || x >= cols || y >= rows) return null;
  return { x, y };
}
