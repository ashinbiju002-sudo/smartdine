import { describe, expect, it } from "vitest";
import { resolveShape, isShapeSetting, layoutTables } from "@/lib/logic/floor";
import { CELL, CHAIR_HALF, cellToWorld, chairPositions, tableFootprint, worldToCell } from "@/lib/logic/floor3d";
import { tableStates, type TableLite } from "@/lib/logic/availability";

describe("resolveShape", () => {
  it("derives the shape from capacity when automatic", () => {
    expect(resolveShape({ capacity: 2 })).toBe("round");
    expect(resolveShape({ capacity: 4, shape: "auto" })).toBe("square");
    expect(resolveShape({ capacity: 8, shape: null })).toBe("rect");
  });
  it("respects an explicit setting and ignores unknown values", () => {
    expect(resolveShape({ capacity: 2, shape: "rect" })).toBe("rect");
    expect(resolveShape({ capacity: 6, shape: "round" })).toBe("round");
    expect(resolveShape({ capacity: 2, shape: "hexagon" })).toBe("round");
    expect(isShapeSetting("square")).toBe(true);
    expect(isShapeSetting("oval")).toBe(false);
  });
});

describe("chairPositions", () => {
  for (const shape of ["round", "square", "rect"] as const) {
    for (const seats of [1, 2, 3, 4, 5, 6, 8, 10, 12]) {
      it(`${shape} table with ${seats} seats gets exactly ${seats} chairs, all clear of the top`, () => {
        const fp = tableFootprint(shape, seats);
        const chairs = chairPositions(fp, seats);
        expect(chairs).toHaveLength(seats);
        for (const c of chairs) {
          const outside = shape === "round" ? Math.hypot(c.x, c.z) > fp.w / 2 : Math.abs(c.x) > fp.w / 2 || Math.abs(c.z) > fp.d / 2;
          expect(outside).toBe(true);
          // chair stays within its grid cell so neighbouring sets never collide
          expect(Math.abs(c.x) + CHAIR_HALF * c.scale).toBeLessThanOrEqual(CELL / 2);
          expect(Math.abs(c.z) + CHAIR_HALF * c.scale).toBeLessThanOrEqual(CELL / 2);
        }
      });
    }
  }
  it("faces every chair towards the table centre", () => {
    const fp = tableFootprint("round", 6);
    for (const c of chairPositions(fp, 6)) {
      // chair forward is local +z rotated by rot about y: (sin, cos)
      const fx = Math.sin(c.rot);
      const fz = Math.cos(c.rot);
      expect(fx * -c.x + fz * -c.z).toBeGreaterThan(0);
    }
    for (const c of chairPositions(tableFootprint("rect", 6), 6)) {
      expect(Math.sin(c.rot) * -c.x + Math.cos(c.rot) * -c.z).toBeGreaterThan(0);
    }
  });
  it("never lets chairs on one side overlap", () => {
    for (const shape of ["square", "rect"] as const)
      for (const seats of [4, 6, 8, 12, 16, 20]) {
        const chairs = chairPositions(tableFootprint(shape, seats), seats);
        for (let i = 0; i < chairs.length; i++)
          for (let j = i + 1; j < chairs.length; j++) {
            const a = chairs[i];
            const b = chairs[j];
            if (a.rot !== b.rot) continue;
            expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(0.4 * Math.max(a.scale, b.scale) - 1e-9);
          }
      }
  });
  it("returns no chairs for zero capacity", () => {
    expect(chairPositions(tableFootprint("square", 0), 0)).toEqual([]);
  });
});

describe("grid <-> world mapping", () => {
  it("round-trips every cell of the plan", () => {
    const cols = 6;
    const rows = 5;
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const [wx, wz] = cellToWorld(x, y, cols, rows);
        expect(worldToCell(wx, wz, cols, rows)).toEqual({ x, y });
      }
  });
  it("returns null outside the plan", () => {
    expect(worldToCell(-100, 0, 6, 4)).toBeNull();
    expect(worldToCell(0, 100, 6, 4)).toBeNull();
  });
  it("uses the same positions as the 2D layout", () => {
    const { placed } = layoutTables([
      { id: "a", label: "T1", capacity: 2, zone: "Main", posX: 3, posY: 1, active: true, shape: "auto" },
      { id: "b", label: "T2", capacity: 4, zone: "Main", posX: null, posY: null, active: true },
    ]);
    expect(placed.find((p) => p.id === "a")).toMatchObject({ x: 3, y: 1 });
    expect(placed.find((p) => p.id === "b")).toMatchObject({ x: 0, y: 0 });
  });
});

describe("tableStates (diner floor plan)", () => {
  const d = (h: number, m = 0) => new Date(2030, 0, 10, h, m);
  const tables: TableLite[] = [
    { id: "a", label: "T1", capacity: 2, active: true },
    { id: "b", label: "T2", capacity: 4, active: true },
    { id: "c", label: "T3", capacity: 4, active: true },
    { id: "d", label: "T4", capacity: 4, active: false },
  ];
  it("separates occupied (seated) from reserved and keeps the other states", () => {
    const s = tableStates(
      tables,
      [
        { tableId: "b", startAt: d(19), endAt: d(20, 30), status: "SEATED" },
        { tableId: "c", startAt: d(19, 30), endAt: d(21), status: "CONFIRMED" },
      ],
      3,
      { startAt: d(20), endAt: d(21, 30) },
    );
    expect(Object.fromEntries(s.map((x) => [x.id, x.state]))).toEqual({ a: "TOO_SMALL", b: "OCCUPIED", c: "BOOKED", d: "INACTIVE" });
  });
  it("treats an overlapping booking without status as reserved", () => {
    const s = tableStates(tables, [{ tableId: "b", startAt: d(19), endAt: d(21) }], 2, { startAt: d(20), endAt: d(21) });
    expect(s.find((x) => x.id === "b")?.state).toBe("BOOKED");
  });
});
