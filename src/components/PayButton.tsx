"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { confirmPaymentAction, startPaymentAction } from "@/app/actions/customer";

type RazorpayResponse = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayInstance = { open: () => void; on: (event: string, fn: (r: { error?: { description?: string } }) => void) => void };
declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

const SCRIPT = "https://checkout.razorpay.com/v1/checkout.js";

export function loadCheckout(): Promise<boolean> {
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const s = document.createElement("script");
    s.src = SCRIPT;
    s.onload = () => resolve(Boolean(window.Razorpay));
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}

/** Opens Razorpay Checkout for what is due; the server verifies the result before anything counts as paid. */
export function PayButton({ reservationId, label }: { reservationId: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const done = (kind: "ok" | "error", message: string) =>
    router.replace(`/reservations/${reservationId}?${kind}=${encodeURIComponent(message)}`, { scroll: false });

  async function pay() {
    setBusy(true);
    setError(null);
    const [loaded, start] = await Promise.all([loadCheckout(), startPaymentAction(reservationId)]);
    if (!start.ok) {
      setError(start.error);
      setBusy(false);
      return;
    }
    if (!loaded || !window.Razorpay) {
      setError("The payment window could not load. Check your connection and try again.");
      setBusy(false);
      return;
    }
    const o = start.value;
    const rzp = new window.Razorpay({
      key: o.keyId,
      order_id: o.gatewayOrderId,
      amount: o.amountPaise,
      currency: "INR",
      name: "SmartDine",
      description: `${o.restaurantName} · ${o.description}`,
      prefill: o.prefill,
      theme: { color: "#b4502b" },
      modal: { ondismiss: () => setBusy(false) },
      handler: async (r: RazorpayResponse) => {
        const res = await confirmPaymentAction(o.paymentId, {
          orderId: r.razorpay_order_id,
          paymentId: r.razorpay_payment_id,
          signature: r.razorpay_signature,
        });
        setBusy(false);
        done(res.ok ? "ok" : "error", res.message);
      },
    });
    rzp.on("payment.failed", (r) => setError(r.error?.description ?? "The payment failed. You have not been charged."));
    rzp.open();
  }

  return (
    <div className="stack-sm">
      <button type="button" className="btn btn-gold" onClick={pay} disabled={busy} aria-busy={busy}>
        {busy ? "Opening payment…" : label}
      </button>
      {error ? (
        <p className="hint" role="alert" style={{ color: "var(--red)" }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
