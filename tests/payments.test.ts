import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { amountDue, depositRequired, netPaid, refundDue, refundPlan, stillOwed } from "@/lib/logic/payments";
import { toPaise, verifyCheckoutSignature } from "@/lib/razorpay";

const paid = (id: string, amount: number, refundedAmount = 0, minute = 0) => ({
  id,
  amount,
  refundedAmount,
  paidAt: new Date(2026, 11, 20, 19, minute),
});

describe("what is due", () => {
  it("charges the deposit per guest plus active pre-orders", () => {
    expect(depositRequired(200, 4)).toBe(800);
    expect(amountDue("CONFIRMED", 800, 1240, 0)).toEqual({ deposit: 800, preorder: 1240, total: 2040 });
  });

  it("counts money paid towards the deposit first", () => {
    expect(amountDue("CONFIRMED", 800, 1240, 800)).toEqual({ deposit: 0, preorder: 1240, total: 1240 });
    expect(amountDue("CONFIRMED", 800, 1240, 500)).toEqual({ deposit: 300, preorder: 1240, total: 1540 });
    expect(amountDue("CONFIRMED", 800, 1240, 2040).total).toBe(0);
  });

  it("asks for more when the party grows or a pre-order is added after paying", () => {
    expect(amountDue("CONFIRMED", 1000, 0, 800)).toEqual({ deposit: 200, preorder: 0, total: 200 });
    expect(amountDue("CONFIRMED", 800, 500, 800)).toEqual({ deposit: 0, preorder: 500, total: 500 });
  });

  it("asks nothing for closed bookings", () => {
    for (const s of ["CANCELLED", "COMPLETED", "NO_SHOW"]) expect(amountDue(s, 800, 1240, 0).total).toBe(0);
  });
});

describe("refunds", () => {
  it("returns everything on cancellation except food already cooking", () => {
    expect(refundDue(2040, stillOwed("CANCELLED", 800, 0))).toBe(2040);
    expect(refundDue(2040, stillOwed("CANCELLED", 800, 1240))).toBe(800);
  });

  it("keeps the deposit for a no-show and returns unstarted pre-orders", () => {
    expect(refundDue(2040, stillOwed("NO_SHOW", 800, 0))).toBe(1240);
  });

  it("returns the difference when the party shrinks", () => {
    expect(refundDue(800, stillOwed("CONFIRMED", 400, 0))).toBe(400);
    expect(refundDue(800, stillOwed("CONFIRMED", 800, 0))).toBe(0);
  });

  it("splits a refund newest payment first, never beyond what each has left", () => {
    const rows = [paid("a", 800, 0, 0), paid("b", 1240, 1000, 30)];
    expect(netPaid(rows)).toBe(1040);
    expect(refundPlan(rows, 600)).toEqual([
      { id: "b", amount: 240 },
      { id: "a", amount: 360 },
    ]);
    expect(refundPlan(rows, 5000).reduce((s, x) => s + x.amount, 0)).toBe(1040);
    expect(refundPlan(rows, 0)).toEqual([]);
  });
});

describe("razorpay", () => {
  it("converts whole rupees to paise", () => {
    expect(toPaise(1240)).toBe(124000);
  });

  it("accepts only the signature made with the key secret", () => {
    const key = "test_secret";
    const sig = createHmac("sha256", key).update("order_1|pay_1").digest("hex");
    expect(verifyCheckoutSignature("order_1", "pay_1", sig, key)).toBe(true);
    expect(verifyCheckoutSignature("order_1", "pay_2", sig, key)).toBe(false);
    expect(verifyCheckoutSignature("order_1", "pay_1", sig, "other")).toBe(false);
    expect(verifyCheckoutSignature("order_1", "pay_1", "short", key)).toBe(false);
  });
});
