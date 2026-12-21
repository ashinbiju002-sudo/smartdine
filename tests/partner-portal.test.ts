import { describe, expect, it } from "vitest";
import { countStates, tableStates } from "../src/lib/partner/floor";
import { deltaPct, greeting, operatingStatus } from "../src/lib/partner/status";

const at = (h: number, m = 0) => new Date(2026, 11, 16, h, m);
const base = { status: "APPROVED", acceptingBookings: true, openTime: "11:00", closeTime: "23:00" };

describe("operatingStatus", () => {
  it("is open within hours and closed outside", () => {
    expect(operatingStatus(base, at(12)).state).toBe("open");
    expect(operatingStatus(base, at(23, 30)).state).toBe("closed");
    expect(operatingStatus(base, at(9)).state).toBe("closed");
  });
  it("handles hours that run past midnight", () => {
    const night = { ...base, openTime: "18:00", closeTime: "02:00" };
    expect(operatingStatus(night, at(1)).state).toBe("open");
    expect(operatingStatus(night, at(19)).state).toBe("open");
    expect(operatingStatus(night, at(3)).state).toBe("closed");
  });
  it("reports paused bookings and unlisted restaurants", () => {
    expect(operatingStatus({ ...base, acceptingBookings: false }, at(12)).state).toBe("paused");
    expect(operatingStatus({ ...base, status: "PENDING" }, at(12))).toMatchObject({ state: "unlisted", label: "Pending approval" });
  });
});

describe("tableStates", () => {
  const now = at(19);
  const tables = [
    { id: "a", active: true },
    { id: "b", active: true },
    { id: "c", active: true },
    { id: "d", active: false },
  ];
  it("derives occupied, reserved, available and inactive", () => {
    const s = tableStates(
      tables,
      [
        { tableId: "a", status: "SEATED", startAt: at(17), endAt: at(18, 30) }, // overrunning seated party
        { tableId: "b", status: "CONFIRMED", startAt: at(20), endAt: at(21) }, // within 2 h
        { tableId: "c", status: "CONFIRMED", startAt: at(22), endAt: at(23) }, // later than 2 h
      ],
      now,
    );
    expect(s).toEqual({ a: "occupied", b: "reserved", c: "available", d: "inactive" });
    expect(countStates(s)).toEqual({ available: 1, reserved: 1, occupied: 1, inactive: 1 });
  });
  it("ignores confirmed bookings that already ended", () => {
    expect(tableStates([{ id: "a", active: true }], [{ tableId: "a", status: "CONFIRMED", startAt: at(16), endAt: at(17) }], now).a).toBe("available");
  });
});

describe("helpers", () => {
  it("deltaPct needs a baseline", () => {
    expect(deltaPct(12, 10)).toBeCloseTo(20);
    expect(deltaPct(5, 0)).toBeNull();
  });
  it("greets by time of day", () => {
    expect(greeting(at(9))).toBe("Good morning");
    expect(greeting(at(14))).toBe("Good afternoon");
    expect(greeting(at(20))).toBe("Good evening");
  });
});
