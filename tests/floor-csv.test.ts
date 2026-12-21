import { describe, expect, it } from "vitest";
import { layoutTables, FLOOR_COLS } from "../src/lib/logic/floor";
import { csvRow } from "../src/lib/csv";

const t = (id: string, capacity: number, posX: number | null = null, posY: number | null = null) => ({ id, label: id, capacity, zone: "Main", posX, posY, active: true });

describe("floor layout", () => {
  it("keeps saved positions and auto-places the rest in free cells", () => {
    const { placed, rows } = layoutTables([t("A", 2, 0, 0), t("B", 4), t("C", 4, 1, 0)]);
    const at = (id: string) => placed.find((p) => p.id === id)!;
    expect([at("A").x, at("A").y]).toEqual([0, 0]);
    expect([at("C").x, at("C").y]).toEqual([1, 0]);
    expect([at("B").x, at("B").y]).toEqual([2, 0]); // first free cell
    expect(rows).toBe(1);
  });

  it("never puts two tables in one cell and ignores out-of-range saved positions", () => {
    const tables = [t("A", 2, 0, 0), t("B", 2, 0, 0), t("C", 2, FLOOR_COLS + 3, 0), ...Array.from({ length: 10 }, (_, i) => t(`X${i}`, 4))];
    const { placed } = layoutTables(tables);
    const cells = placed.map((p) => `${p.x},${p.y}`);
    expect(new Set(cells).size).toBe(tables.length);
    expect(placed.every((p) => p.x >= 0 && p.x < FLOOR_COLS)).toBe(true);
  });
});

describe("csvRow", () => {
  it("quotes fields and escapes quotes", () => {
    expect(csvRow(["a", 'say "hi"', 3, null])).toBe('"a","say ""hi""","3",""');
  });
  it("neutralises spreadsheet formula injection in text", () => {
    expect(csvRow(["=HYPERLINK(1)", "+1", "-x", "@cmd"])).toBe(`"'=HYPERLINK(1)","'+1","'-x","'@cmd"`);
    expect(csvRow([-5])).toBe('"-5"'); // numbers are left alone
  });
});
