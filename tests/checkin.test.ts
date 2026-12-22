import { describe, expect, it } from "vitest";
import { checkInState, hashQrToken, isLateArrival, isQrToken, newNonce, passState, refSuffix, tokenFor } from "../src/lib/logic/checkin";
import { amountDue } from "../src/lib/logic/payments";
import { tableStates as diner } from "../src/lib/logic/availability";
import { tableStates as floor } from "../src/lib/partner/floor";

const at = (h: number, m = 0) => new Date(2026, 11, 24, h, m);
const res = { restaurantId: "r1", status: "CONFIRMED", startAt: at(19), endAt: at(20, 30), qrExpiresAt: at(20, 30) };
const secret = "x".repeat(40);

describe("QR token", () => {
  it("is opaque, stable per nonce and secret, and different for every nonce", () => {
    const n = newNonce();
    const t = tokenFor(n, secret);
    expect(isQrToken(t)).toBe(true);
    expect(tokenFor(n, secret)).toBe(t);
    expect(tokenFor(newNonce(), secret)).not.toBe(t);
    expect(tokenFor(n, "y".repeat(40))).not.toBe(t);
    expect(t).not.toContain(n);
    expect(hashQrToken(t)).not.toContain(t);
  });
  it("rejects other QR contents", () => {
    for (const s of ["", "https://example.com", "SD1.short", "SD-AB12CD", `${tokenFor(newNonce(), secret)}x`]) expect(isQrToken(s)).toBe(false);
  });
});

describe("booking reference", () => {
  it("accepts the ways staff type it", () => {
    for (const s of ["SD-AB12CD", "sd ab12cd", " ab12cd ", "SDAB12CD"]) expect(refSuffix(s)).toBe("ab12cd");
  });
  it("rejects anything else, including wildcards", () => {
    for (const s of ["", "SD-", "%%%%%%", "AB12C", "AB12CDE"]) expect(refSuffix(s)).toBeNull();
  });
});

describe("checkInState", () => {
  const s = (o: Partial<typeof res>, now = at(19)) => checkInState({ ...res, ...o }, "r1", now);
  it("covers every outcome", () => {
    expect(s({})).toBe("VALID");
    expect(checkInState(null, "r1")).toBe("INVALID");
    expect(s({ status: "CHECKED_IN" })).toBe("ALREADY_CHECKED_IN");
    expect(s({ status: "SEATED" })).toBe("ALREADY_CHECKED_IN");
    expect(s({ status: "CANCELLED" })).toBe("CANCELLED");
    expect(s({ status: "NO_SHOW" })).toBe("EXPIRED");
    expect(s({ status: "COMPLETED" })).toBe("EXPIRED");
  });
  it("opens 60 minutes before and closes at the end", () => {
    expect(s({}, at(17, 59))).toBe("TOO_EARLY");
    expect(s({}, at(18))).toBe("VALID");
    expect(s({}, at(20, 29))).toBe("VALID");
    expect(s({}, at(20, 30))).toBe("EXPIRED");
  });
  it("tells another restaurant nothing about the booking's state", () => {
    expect(checkInState({ ...res, status: "CANCELLED" }, "r2", at(19))).toBe("WRONG_RESTAURANT");
  });
});

describe("passState", () => {
  const base = { depositDue: 0, canPayOnline: true, hasSecret: true };
  const p = (o = {}, status = "CONFIRMED", now = at(12)) => passState({ status, endAt: at(20, 30) }, { ...base, ...o }, now);
  it("holds the QR back for an unpaid deposit only when it can be paid online", () => {
    expect(p()).toBe("READY");
    expect(p({ depositDue: 400 })).toBe("DEPOSIT_DUE");
    expect(p({ depositDue: 400, canPayOnline: false })).toBe("READY");
  });
  it("has no QR after arrival, closing, expiry or without a secret", () => {
    expect(p({}, "CHECKED_IN")).toBe("ARRIVED");
    expect(p({}, "CANCELLED")).toBe("CLOSED");
    expect(p({}, "CONFIRMED", at(21))).toBe("EXPIRED");
    expect(p({ hasSecret: false })).toBe("UNAVAILABLE");
  });
});

describe("CHECKED_IN elsewhere", () => {
  it("keeps the table held, and keeps the balance owed", () => {
    const b = [{ tableId: "a", status: "CHECKED_IN", startAt: at(19), endAt: at(20, 30) }];
    expect(floor([{ id: "a", active: true }], b, at(19))).toEqual({ a: "reserved" });
    expect(floor([{ id: "a", active: true }], b, at(21))).toEqual({ a: "reserved" }); // overrun, still here
    expect(diner([{ id: "a", capacity: 4, active: true } as never], b, 2, { startAt: at(20), endAt: at(21) })[0].state).toBe("BOOKED");
    expect(amountDue("CHECKED_IN", 400, 1000, 400).total).toBe(1000);
  });
});

describe("isLateArrival", () => {
  const r = { status: "CONFIRMED", startAt: at(19), endAt: at(20, 30), lateByMin: 0 };
  it("respects a reported delay and stops once arrived", () => {
    expect(isLateArrival(r, at(19, 5))).toBe(true);
    expect(isLateArrival({ ...r, lateByMin: 20 }, at(19, 5))).toBe(false);
    expect(isLateArrival({ ...r, status: "CHECKED_IN" }, at(19, 5))).toBe(false);
    expect(isLateArrival(r, at(20, 45))).toBe(false);
  });
});
