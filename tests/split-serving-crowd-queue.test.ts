import { describe, expect, it } from "vitest";
import { equalSplit, itemSplit } from "@/lib/logic/split";
import { buildServingPlan, canTransition, nextServingStatus } from "@/lib/logic/serving";
import { estimateMealMinutes, planForTime } from "@/lib/logic/timePlanner";
import { evaluateBaseline, forecastDay } from "@/lib/logic/crowd";
import { findCompatibleEntry, ruleBasedWait } from "@/lib/logic/queue";

describe("bill split", () => {
  it("equal split always sums to the total", () => {
    expect(equalSplit(1000, 3)).toEqual([334, 333, 333]);
    expect(equalSplit(1000, 3).reduce((a, b) => a + b, 0)).toBe(1000);
  });
  it("item split is proportional and sums to the total", () => {
    const shares = itemSplit({ A: 300, B: 100 }, 420);
    expect(shares).toEqual({ A: 315, B: 105 });
    const odd = itemSplit({ A: 100, B: 100, C: 100 }, 316);
    expect(Object.values(odd).reduce((a, b) => a + b, 0)).toBe(316);
  });
  it("rejects invalid input", () => {
    expect(() => equalSplit(100, 0)).toThrow();
  });
});

describe("serving sequence", () => {
  const first = new Date(2030, 0, 10, 19, 10);
  it("orders courses and backs off start times by prep duration", () => {
    const plan = buildServingPlan(
      [
        { course: "DESSERT", prepMinutes: 5, name: "Payasam", quantity: 2 },
        { course: "STARTER", prepMinutes: 10, name: "Vada", quantity: 1 },
        { course: "MAIN", prepMinutes: 20, name: "Biryani", quantity: 3 },
      ],
      first,
    );
    expect(plan.map((s) => s.course)).toEqual(["STARTER", "MAIN", "DESSERT"]);
    expect(plan[0].targetServeAt).toEqual(first);
    expect(plan[0].suggestedStartAt.getTime()).toBe(first.getTime() - 10 * 60_000);
    expect(plan[1].targetServeAt.getTime()).toBe(first.getTime() + 15 * 60_000);
    expect(plan[1].label).toBe("3 x Biryani");
  });
  it("only allows forward transitions one step at a time", () => {
    expect(nextServingStatus("PENDING")).toBe("PREPARING");
    expect(canTransition("PENDING", "READY")).toBe(false);
    expect(canTransition("READY", "SERVED")).toBe(true);
    expect(nextServingStatus("SERVED")).toBeNull();
  });
});

describe("dining time planner", () => {
  it("estimates meal time with and without pre-order", () => {
    const dishes = [{ course: "MAIN", prepMinutes: 20 }];
    expect(estimateMealMinutes(dishes)).toBe(5 + 20 + 25);
    expect(estimateMealMinutes(dishes, true)).toBe(5 + 25);
  });
  it("only recommends dishes that fit the time available", () => {
    const plan = planForTime(
      [
        { id: "1", name: "Dosa", course: "MAIN", prepMinutes: 10, price: 100 },
        { id: "2", name: "Biryani", course: "MAIN", prepMinutes: 30, price: 250 },
      ],
      45,
    );
    expect(plan.fits.map((d) => d.name)).toEqual(["Dosa"]);
    expect(plan.suggestedCombo.map((d) => d.name)).toEqual(["Dosa"]);
  });
});

describe("crowd baseline", () => {
  const obs = [0, 1, 2, 3].map((w) => ({ date: new Date(2030, 0, 1 + w * 7), weekday: 2, hour: 20, guests: 20 + w * 2 }));
  it("averages history for the same weekday/hour and labels confidence", () => {
    const [f] = forecastDay(obs, 2, [20], 40);
    expect(f.expectedGuests).toBe(23);
    expect(f.confidence).toBe("MEDIUM");
    expect(f.level).toBe("MODERATE");
  });
  it("reports unknown when there is no data", () => {
    expect(forecastDay(obs, 3, [20], 40)[0].level).toBe("UNKNOWN");
  });
  it("evaluates on held-out recent data", () => {
    const res = evaluateBaseline(obs, 7);
    expect(res.tested).toBe(1);
    expect(res.mae).toBe(4);
  });
});

describe("queue & cancellation recovery matching", () => {
  it("estimates wait in table-turn waves", () => {
    expect(ruleBasedWait(1, 2, 90)).toBe(45);
    expect(ruleBasedWait(3, 2, 90)).toBe(90);
    expect(ruleBasedWait(0, 2, 90)).toBe(0);
  });
  const slot = { startAt: new Date(2030, 0, 10, 19, 30), capacity: 4 };
  const entry = (id: string, party: number, minsAgo: number, preferredAt: Date | null = null, status = "WAITING") => ({
    id,
    customerId: `c-${id}`,
    partySize: party,
    preferredAt,
    createdAt: new Date(2030, 0, 10, 18, 0 - minsAgo),
    status,
  });
  it("picks the earliest compatible waiting party", () => {
    const e = findCompatibleEntry([entry("late", 2, 5), entry("early", 6, 30), entry("mid", 3, 20)], slot);
    expect(e?.id).toBe("mid");
  });
  it("respects preferred time tolerance and previous offers", () => {
    const far = entry("far", 2, 30, new Date(2030, 0, 10, 22, 0));
    const ok = entry("ok", 2, 10, new Date(2030, 0, 10, 19, 0));
    expect(findCompatibleEntry([far, ok], slot)?.id).toBe("ok");
    expect(findCompatibleEntry([far, ok], slot, ["c-ok"])).toBeNull();
  });
  it("ignores entries that are not waiting", () => {
    expect(findCompatibleEntry([entry("x", 2, 10, null, "OFFERED")], slot)).toBeNull();
  });
});
