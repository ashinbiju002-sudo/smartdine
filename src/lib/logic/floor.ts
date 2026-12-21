// Floor-plan layout: tables saved with grid positions keep them; the rest are auto-placed
// into the first free cells, so a restaurant that never arranged its floor still gets a plan.

export interface FloorTable {
  id: string;
  label: string;
  capacity: number;
  zone: string;
  posX: number | null;
  posY: number | null;
  active: boolean;
  /** Stored shape; "auto" (or missing) means derived from capacity. */
  shape?: string;
  /** Comma list of seat features (window, garden, private, outdoor, family, booth). */
  features?: string;
}

export const TABLE_SHAPES = ["auto", "round", "square", "rect"] as const;
export type TableShapeSetting = (typeof TABLE_SHAPES)[number];
export type TableShape = Exclude<TableShapeSetting, "auto">;

export const SHAPE_LABEL: Record<TableShapeSetting, string> = { auto: "Automatic", round: "Round", square: "Square", rect: "Rectangular" };

export function isShapeSetting(v: unknown): v is TableShapeSetting {
  return typeof v === "string" && (TABLE_SHAPES as readonly string[]).includes(v);
}

/** The shape both floor views draw: an explicit setting wins, otherwise 2 seats round, up to 4 square, more rectangular. */
export function resolveShape(t: { capacity: number; shape?: string | null }): TableShape {
  if (t.shape && t.shape !== "auto" && isShapeSetting(t.shape)) return t.shape as TableShape;
  return t.capacity <= 2 ? "round" : t.capacity <= 4 ? "square" : "rect";
}

export const FLOOR_COLS = 6;
export const MAX_FLOOR_ROWS = 12;

export interface Placed extends FloorTable {
  x: number;
  y: number;
}

export function layoutTables(tables: FloorTable[], cols = FLOOR_COLS): { placed: Placed[]; rows: number } {
  const taken = new Set<string>();
  const placed: Placed[] = [];
  const key = (x: number, y: number) => `${x},${y}`;
  for (const t of tables) {
    if (t.posX != null && t.posY != null && t.posX >= 0 && t.posX < cols && t.posY >= 0 && t.posY < MAX_FLOOR_ROWS && !taken.has(key(t.posX, t.posY))) {
      taken.add(key(t.posX, t.posY));
      placed.push({ ...t, x: t.posX, y: t.posY });
    }
  }
  const rest = tables
    .filter((t) => !placed.some((p) => p.id === t.id))
    .sort((a, b) => a.zone.localeCompare(b.zone) || a.capacity - b.capacity || a.label.localeCompare(b.label, undefined, { numeric: true }));
  let cursor = 0;
  for (const t of rest) {
    while (taken.has(key(cursor % cols, Math.floor(cursor / cols)))) cursor++;
    const x = cursor % cols;
    const y = Math.floor(cursor / cols);
    taken.add(key(x, y));
    placed.push({ ...t, x, y });
  }
  const rows = Math.max(1, ...placed.map((p) => p.y + 1));
  return { placed, rows };
}
