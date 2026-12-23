"use client";

import { useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import { claimDealAction } from "@/app/actions/customer";
import { useRemaining } from "./DealCountdown";
import { Icon } from "./Icon";

function Submit({ disabled, label }: { disabled: boolean; label: string }) {
  const { pending } = useFormStatus();
  return (
    <button className="btn btn-gold btn-block deal-reserve" type="submit" disabled={disabled || pending} aria-busy={pending || undefined}>
      <Icon name="tag" />
      {pending ? "Reserving…" : label}
    </button>
  );
}

/**
 * Reserve form for one deal. The server re-checks expiry and stock on submit; this component only
 * disables itself once the countdown passes expiry and refreshes the page so the deal moves to "closed".
 */
export function ReserveDeal({ dealId, left, max, expiresAt, back }: { dealId: string; left: number; max: number; expiresAt: string; back: string }) {
  const remaining = useRemaining(expiresAt);
  const expired = remaining <= 0;
  const router = useRouter();
  const refreshed = useRef(false);
  useEffect(() => {
    if (expired && !refreshed.current) {
      refreshed.current = true;
      router.refresh();
    }
  }, [expired, router]);

  const soldOut = left <= 0;
  const options = Array.from({ length: Math.max(1, Math.min(left, max)) }, (_, i) => i + 1);
  return (
    <form action={claimDealAction} className="deal-form">
      <input type="hidden" name="dealId" value={dealId} />
      <input type="hidden" name="back" value={back} />
      <div className="deal-form-row">
        <label htmlFor={`q_${dealId}`} className="sr-only">
          Portions
        </label>
        <select id={`q_${dealId}`} name="quantity" defaultValue="1" disabled={expired || soldOut}>
          {options.map((n) => (
            <option key={n} value={n}>
              {n} portion{n === 1 ? "" : "s"}
            </option>
          ))}
        </select>
        <Submit disabled={expired || soldOut} label={expired ? "Expired" : soldOut ? "Sold out" : "Reserve deal"} />
      </div>
      {!expired && !soldOut ? (
        <label className="check deal-confirm">
          <input type="checkbox" name="confirm" required /> I&rsquo;ll pick up during the window.
        </label>
      ) : null}
    </form>
  );
}
