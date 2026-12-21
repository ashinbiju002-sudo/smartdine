import { describe, expect, it } from "vitest";
import { withMessage } from "@/lib/format";
import { canMarkNoShow, canSeatNow, SEAT_EARLY_MIN } from "@/lib/logic/seating";

describe("withMessage", () => {
  it("adds the message as a query parameter", () => {
    expect(withMessage("/profile", "ok", "Saved")).toBe("/profile?ok=Saved");
    expect(withMessage("/deals?diet=VEG", "error", "Sold out")).toBe("/deals?diet=VEG&error=Sold+out");
  });
  it("keeps the #fragment last so the page still receives the message", () => {
    const url = withMessage("/restaurants/abc?date=2026-12-18&party=2#book", "error", "Taken");
    expect(url).toBe("/restaurants/abc?date=2026-12-18&party=2&error=Taken#book");
    expect(new URL(url, "http://x").searchParams.get("error")).toBe("Taken");
  });
  it("replaces an earlier message instead of stacking them", () => {
    expect(withMessage("/x?ok=Old&tab=1", "error", "New")).toBe("/x?tab=1&error=New");
  });
});

describe("seating rules", () => {
  const start = new Date(2026, 11, 20, 19, 30);
  const end = new Date(2026, 11, 20, 21, 0);
  it("allows seating from an hour before until the booking ends", () => {
    expect(canSeatNow(start, end, new Date(2026, 11, 18, 19, 30))).toBe(false);
    expect(canSeatNow(start, end, new Date(start.getTime() - (SEAT_EARLY_MIN + 1) * 60_000))).toBe(false);
    expect(canSeatNow(start, end, new Date(start.getTime() - SEAT_EARLY_MIN * 60_000))).toBe(true);
    expect(canSeatNow(start, end, new Date(2026, 11, 20, 20, 0))).toBe(true);
    expect(canSeatNow(start, end, end)).toBe(false);
  });
  it("allows a no-show only after the booked time", () => {
    expect(canMarkNoShow(start, new Date(2026, 11, 20, 19, 29))).toBe(false);
    expect(canMarkNoShow(start, start)).toBe(true);
  });
});
