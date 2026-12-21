import { fmtDateTime, inr } from "@/lib/format";
import type { PaymentSummary } from "@/lib/services/payments";
import { PayButton } from "./PayButton";

/** Booking payment: what is owed, what was paid or refunded, and the checkout button. */
export function PaymentCard({
  reservationId,
  summary,
  perGuest,
  partySize,
}: {
  reservationId: string;
  summary: PaymentSummary;
  perGuest: number;
  partySize: number;
}) {
  const { due, paid, refunded, payments } = summary;
  const test = payments.some((p) => p.mode === "TEST") || !payments.length;
  if (summary.deposit === 0 && summary.preorders === 0 && payments.length === 0) return null;
  return (
    <section className="card">
      <h2>Payment</h2>
      <table className="data pay-lines">
        <tbody>
          {summary.deposit > 0 ? (
            <tr>
              <td>
                Deposit <small>{inr(perGuest)} × {partySize}</small>
              </td>
              <td className="num">{inr(summary.deposit)}</td>
            </tr>
          ) : null}
          {summary.preorders > 0 ? (
            <tr>
              <td>Pre-order</td>
              <td className="num">{inr(summary.preorders)}</td>
            </tr>
          ) : null}
          {paid + refunded > 0 ? (
            <tr>
              <td>Paid online</td>
              <td className="num">−{inr(paid + refunded)}</td>
            </tr>
          ) : null}
          {refunded > 0 ? (
            <tr>
              <td>Refunded</td>
              <td className="num">+{inr(refunded)}</td>
            </tr>
          ) : null}
          <tr>
            <td>
              <strong>Due now</strong>
            </td>
            <td className="num">
              <strong>{inr(due.total)}</strong>
            </td>
          </tr>
        </tbody>
      </table>

      {due.total > 0 ? (
        summary.configured ? (
          <div style={{ marginTop: 12 }}>
            <PayButton reservationId={reservationId} label={`Pay ${inr(due.total)}`} />
          </div>
        ) : (
          <p className="muted" style={{ marginTop: 12 }}>
            Online payment is not set up on this server yet. Pay at the restaurant.
          </p>
        )
      ) : null}

      <p className="hint">
        {summary.deposit > 0 ? "The deposit comes off your bill. It is refunded if you cancel and kept if you do not show up. " : ""}
        Cancelled pre-orders are refunded unless the kitchen has started them.
        {test && summary.configured ? " Test mode: no real money moves." : ""}
      </p>

      {payments.length ? (
        <ul className="pay-receipts">
          {payments.map((p) => (
            <li key={p.id}>
              <span>
                {p.status === "PAID" ? `Paid ${inr(p.amount)}` : "Payment failed"}
                {p.refundedAmount ? ` · ${inr(p.refundedAmount)} refunded` : ""}
              </span>
              <small>
                {fmtDateTime(p.paidAt ?? p.createdAt)}
                {p.gatewayPaymentId ? ` · ${p.gatewayPaymentId}` : ""}
              </small>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
