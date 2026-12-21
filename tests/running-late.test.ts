import { describe, expect, it } from "vitest";
import { canReportLate, expectedArrival, lateHold, lateLabel, lateRequestError, LATE_MAX_MIN } from "@/lib/logic/lateness";
import { canMarkNoShow } from "@/lib/logic/seating";

const start = new Date("2026-12-20T19:00:00");
const end = new Date("2026-12-20T20:30:00");
const at = (hm: string) => new Date(`2026-12-20T${hm}:00`);

describe("running late", () => {
  it("opens an hour before the booking and closes 15 min after the expected arrival", () => {
    expect(canReportLate("CONFIRMED", start, 0, at("17:59"))).toBe(false);
    expect(canReportLate("CONFIRMED", start, 0, at("18:00"))).toBe(true);
    expect(canReportLate("CONFIRMED", start, 0, at("19:14"))).toBe(true);
    expect(canReportLate("CONFIRMED", start, 0, at("19:15"))).toBe(false);
    expect(canReportLate("CONFIRMED", start, 20, at("19:30"))).toBe(true);
  });

  it("is only for confirmed bookings", () => {
    for (const s of ["SEATED", "CANCELLED", "COMPLETED", "NO_SHOW"]) {
      expect(canReportLate(s, start, 0, at("18:30"))).toBe(false);
    }
  });

  it("rejects delays out of range or already in the past", () => {
    expect(lateRequestError(start, LATE_MAX_MIN + 1, at("18:30"))).toMatch(/up to/);
    expect(lateRequestError(start, -5, at("18:30"))).toMatch(/up to/);
    expect(lateRequestError(start, 1.5, at("18:30"))).toMatch(/up to/);
    expect(lateRequestError(start, 10, at("19:12"))).toMatch(/already passed/);
    expect(lateRequestError(start, 20, at("19:12"))).toBeNull();
    expect(lateRequestError(start, 0, at("19:12"))).toBeNull();
  });

  it("keeps the booked time and extends the hold by the change in delay", () => {
    const h = lateHold(start, end, 0, 20);
    expect(h.startAt).toEqual(start);
    expect(h.endAt).toEqual(at("20:50"));
    // Correcting 20 -> 10 shrinks the extended hold back by 10.
    expect(lateHold(start, at("20:50"), 20, 10).endAt).toEqual(at("20:40"));
    expect(expectedArrival(start, 30)).toEqual(at("19:30"));
  });

  it("does not allow a no-show before the reported arrival", () => {
    expect(canMarkNoShow(start, at("19:10"))).toBe(true);
    expect(canMarkNoShow(start, at("19:10"), 20)).toBe(false);
    expect(canMarkNoShow(start, at("19:20"), 20)).toBe(true);
  });

  it("labels the delay for staff with when it was reported", () => {
    const fmt = (d: Date) => d.toTimeString().slice(0, 5);
    expect(lateLabel(0, null, fmt)).toBeNull();
    expect(lateLabel(20, at("18:42"), fmt)).toBe("+20 min · reported 18:42");
  });
});
