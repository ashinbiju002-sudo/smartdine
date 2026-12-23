import { describe, expect, it } from "vitest";
import { parseWhenWhere } from "@/lib/logic/whenWhere";

const areas = ["Fort Kochi", "Kakkanad", "MG Road", "Edappally"];
const wed = new Date(2026, 11, 16, 18, 0); // Wednesday

describe("parseWhenWhere", () => {
  it("reads area, tomorrow and a pm time", () => {
    expect(parseWhenWhere("italian in fort kochi around 8pm tomorrow", areas, wed)).toEqual({
      area: "Fort Kochi",
      dayOffset: 1,
      time: "20:00",
    });
  });
  it("reads minutes and am times", () => {
    expect(parseWhenWhere("breakfast at 9:30 am", areas, wed).time).toBe("09:30");
    expect(parseWhenWhere("at 12am", areas, wed).time).toBe("00:00");
  });
  it("maps meal words to default times", () => {
    expect(parseWhenWhere("quick lunch", areas, wed).time).toBe("13:00");
    expect(parseWhenWhere("dinner tonight", areas, wed)).toMatchObject({ dayOffset: 0, time: "20:00" });
  });
  it.each<[string, string | undefined]>([
    ["dinner at 9", "21:00"],
    ["tonight at 7 for 4", "19:00"],
    ["tomorrow night around 8", "20:00"],
    ["dinner at 9:30", "21:30"],
    ["dinner at 19:30", "19:30"],
    ["lunch at 1", "13:00"],
    ["lunch at 12", "12:00"],
    ["breakfast at 8", "08:00"],
    ["dinner at 9 pm", "21:00"],
    ["dinner for 9", "20:00"],
    ["table at 8", undefined],
  ])("reads the hour in: %s", (text, time) => {
    expect(parseWhenWhere(text, areas, wed).time).toBe(time);
  });
  it("resolves weekday names to the next such day", () => {
    expect(parseWhenWhere("friday dinner", areas, wed).dayOffset).toBe(2);
    expect(parseWhenWhere("wednesday dinner", areas, wed).dayOffset).toBe(7);
  });
  it("does not read guest counts or budgets as times", () => {
    expect(parseWhenWhere("for 4 under 1500", areas, wed).time).toBeUndefined();
  });
});

describe("kitchenWindow", () => {
  it("keeps a late-night course after midnight, drops earlier days and tomorrow", async () => {
    const { kitchenWindow } = await import("@/lib/logic/time");
    const now = new Date(2026, 11, 18, 0, 30); // 00:30 on the 18th
    const w = kitchenWindow(now);
    const inside = (d: Date) => d >= w.gte && d < w.lt;
    expect(inside(new Date(2026, 11, 17, 23, 15))).toBe(true); // last night's late table
    expect(inside(new Date(2026, 11, 16, 20, 0))).toBe(false); // two days ago, never marked served
    expect(inside(new Date(2026, 11, 18, 13, 0))).toBe(true); // today's lunch
    expect(inside(new Date(2026, 11, 19, 13, 0))).toBe(false); // tomorrow's pre-order
  });
});

describe("queue window", () => {
  it("counts this service's entries and ignores ones left open from earlier days", async () => {
    const { openQueueWhere, QUEUE_TTL_HOURS } = await import("@/lib/services/queue");
    const now = new Date(2026, 11, 18, 21, 0);
    const since = openQueueWhere(now).createdAt.gte;
    expect(QUEUE_TTL_HOURS).toBe(12);
    expect(new Date(2026, 11, 18, 19, 30) >= since).toBe(true); // joined this evening
    expect(new Date(2026, 11, 15, 19, 30) >= since).toBe(false); // left open three days ago
  });
});
