import { describe, expect, it } from "vitest";
import { currentLastSeating, freeTables, overlaps, pickTable, slotTimes, upcomingSlots, withinHours, type TableLite } from "@/lib/logic/availability";

const t = (h: number, m = 0) => new Date(2030, 0, 10, h, m);
const tables: TableLite[] = [
  { id: "a", label: "T1", capacity: 2, active: true },
  { id: "b", label: "T2", capacity: 4, active: true },
  { id: "c", label: "T3", capacity: 6, active: true },
  { id: "d", label: "T4", capacity: 4, active: false },
];

describe("overlaps", () => {
  it("detects overlapping windows", () => {
    expect(overlaps({ startAt: t(19), endAt: t(20, 30) }, { startAt: t(20), endAt: t(21) })).toBe(true);
  });
  it("treats back-to-back bookings as non-overlapping", () => {
    expect(overlaps({ startAt: t(19), endAt: t(20) }, { startAt: t(20), endAt: t(21) })).toBe(false);
  });
});

describe("pickTable", () => {
  const window = { startAt: t(19), endAt: t(20, 30) };
  it("picks the smallest table that fits the party", () => {
    expect(pickTable(tables, [], 3, window)?.label).toBe("T2");
    expect(pickTable(tables, [], 2, window)?.label).toBe("T1");
  });
  it("never assigns a table that is too small", () => {
    expect(pickTable(tables, [], 7, window)).toBeNull();
  });
  it("skips inactive tables and tables with overlapping bookings", () => {
    const bookings = [{ tableId: "b", startAt: t(18, 30), endAt: t(20) }];
    expect(pickTable(tables, bookings, 3, window)?.label).toBe("T3");
  });
  it("returns null when every fitting table is booked", () => {
    const bookings = [
      { tableId: "b", startAt: t(19), endAt: t(20, 30) },
      { tableId: "c", startAt: t(19), endAt: t(20, 30) },
    ];
    expect(pickTable(tables, bookings, 4, window)).toBeNull();
    expect(freeTables(tables, bookings, window).map((x) => x.label)).toEqual(["T1"]);
  });
});

describe("slotTimes / withinHours", () => {
  it("generates slots that leave enough dining time before close", () => {
    const slots = slotTimes("2030-01-10", "18:00", "21:00", 30, 90);
    expect(slots.map((s) => s.getHours() * 60 + s.getMinutes())).toEqual([1080, 1110, 1140, 1170]);
  });
  it("supports closing after midnight", () => {
    const slots = slotTimes("2030-01-10", "22:00", "01:00", 60, 60);
    expect(slots).toHaveLength(3);
  });
  it("checks a booking fits inside opening hours", () => {
    expect(withinHours(t(19, 30), 90, "2030-01-10", "11:00", "21:00")).toBe(true);
    expect(withinHours(t(20), 90, "2030-01-10", "11:00", "21:00")).toBe(false);
    expect(withinHours(t(10), 90, "2030-01-10", "11:00", "21:00")).toBe(false);
  });
});

describe("a service that runs past midnight", () => {
  const night = { openTime: "18:00", closeTime: "02:00", slotMinutes: 30, diningMinutes: 60 };
  const at = (d: number, h: number, m = 0) => new Date(2030, 0, d, h, m);
  it("still offers the rest of last night's service just after midnight", () => {
    const slots = upcomingSlots(night, "2030-01-10", at(10, 0, 10));
    expect(slots.slice(0, 3)).toEqual([at(10, 0, 30), at(10, 1), at(10, 18)]);
    expect(slots.at(-1)).toEqual(at(11, 1));
    expect(new Set(slots.map(Number)).size).toBe(slots.length);
  });
  it("adds nothing after last seating, on other days or for daytime hours", () => {
    expect(upcomingSlots(night, "2030-01-10", at(10, 1, 5))[0]).toEqual(at(10, 18));
    expect(upcomingSlots(night, "2030-01-11", at(10, 0, 10))[0]).toEqual(at(11, 18));
    expect(upcomingSlots({ ...night, openTime: "11:00", closeTime: "22:00" }, "2030-01-10", at(10, 0, 10))[0]).toEqual(at(10, 11));
  });
  it("knows the last seating of the service that is running", () => {
    expect(currentLastSeating(night, at(10, 0, 10))).toEqual(at(10, 1));
    expect(currentLastSeating(night, at(10, 19))).toEqual(at(11, 1));
    expect(currentLastSeating(night, at(10, 1, 5))).toBeNull();
    expect(currentLastSeating(night, at(10, 12))).toBeNull();
  });
});
