"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { confirmPlanAction, startPlanAction } from "@/app/actions/plan";
import { loadCheckout } from "@/components/PayButton";

type Response = { razorpay_payment_id: string; razorpay_signature: string };

/** Opens Razorpay Checkout to approve autopay; the server verifies the result before Pro turns on. */
export function SubscribeButton({ label, disabled }: { label: string; disabled?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function stop(message: string) {
    setError(message);
    setBusy(false);
  }

  async function subscribe() {
    setBusy(true);
    setError(null);
    try {
      const [loaded, start] = await Promise.all([loadCheckout(), startPlanAction()]);
      if (!start.ok) {
        router.refresh(); // an earlier payment may have just been found
        return stop(start.error);
      }
      if (!loaded || !window.Razorpay) return stop("The payment window could not load. Check your connection and try again.");
      const s = start.value;
      const rzp = new window.Razorpay({
        key: s.keyId,
        subscription_id: s.gatewaySubscriptionId,
        name: "SmartDine",
        description: "SmartDine Pro, monthly autopay",
        prefill: s.prefill,
        theme: { color: "#b4502b" },
        modal: { ondismiss: () => setBusy(false) },
        handler: async (r: Response) => {
          const res = await confirmPlanAction(s.subscriptionId, { paymentId: r.razorpay_payment_id, signature: r.razorpay_signature }).catch(() => ({
            ok: false,
            message: "We could not check your payment. Refresh in a moment to see its status.",
          }));
          setBusy(false);
          router.replace(`/partner/plan?${res.ok ? "ok" : "error"}=${encodeURIComponent(res.message)}`, { scroll: false });
        },
      });
      rzp.on("payment.failed", (r) => setError(r.error?.description ?? "The payment failed. You have not been charged."));
      rzp.open();
    } catch {
      stop("Something went wrong. Check your connection and try again.");
    }
  }

  return (
    <>
      <button type="button" className="btn btn-gold btn-block" onClick={subscribe} disabled={busy || disabled} aria-busy={busy}>
        {busy ? "Opening payment…" : label}
      </button>
      {error ? (
        <p className="plan-error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}
