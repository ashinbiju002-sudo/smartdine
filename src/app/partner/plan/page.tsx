import Link from "next/link";
import { cancelPlanAction } from "@/app/actions/plan";
import { Icon } from "@/components/Icon";
import { Alert, Flash } from "@/components/ui";
import { ConfirmSubmit } from "@/components/partner/ConfirmSubmit";
import { SubscribeButton } from "@/components/partner/SubscribeButton";
import { Card, EmptyInline, PtHead } from "@/components/partner/ui";
import { prisma } from "@/lib/db";
import { requirePartner } from "@/lib/auth";
import { fmtFullDate, inr, sp } from "@/lib/format";
import { isPro, PRO_PRICE } from "@/lib/logic/plan";
import { razorpayKeyId, razorpayMode } from "@/lib/razorpay";
import { currentPlan } from "@/lib/services/plan";

export const metadata = { title: "Plan & billing · Partner" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const FREE = ["Bookings, floor plan and QR check-in", "Menu, pre-orders and kitchen", "Deals, reviews and analytics"];
const PRO = ["Everything in Free", "Pro badge on your listing", "A chance to be Featured at the top of the restaurant list"];
const INVOICE: Record<string, [string, string]> = { paid: ["Paid", "badge-green"], issued: ["Due", "badge-amber"], cancelled: ["Cancelled", ""], expired: ["Expired", ""] };

function Features({ items }: { items: string[] }) {
  return (
    <ul className="plan-list">
      {items.map((x) => (
        <li key={x}>
          <Icon name="check" /> {x}
        </li>
      ))}
    </ul>
  );
}

export default async function PartnerPlanPage({ searchParams }: Props) {
  const params = await searchParams;
  const { restaurant } = await requirePartner();
  const { sub, invoices } = await currentPlan(restaurant.id);
  const { proUntil } = await prisma.restaurant.findUniqueOrThrow({ where: { id: restaurant.id }, select: { proUntil: true } });
  const pro = isPro({ proUntil });
  const configured = Boolean(razorpayKeyId());
  const listed = restaurant.status === "APPROVED";
  // Autopay is approved and has not been turned off.
  const autopay = sub !== null && ["authenticated", "active", "pending"].includes(sub.status) && !sub.cancelAtEnd;
  const until = sub?.currentEnd ? fmtFullDate(sub.currentEnd) : null;

  return (
    <>
      <PtHead title="Plan & billing" description="Pro is optional. Everything you use today stays free." />
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />
      {sub?.status === "pending" ? <Alert tone="warn">Your last renewal was declined. Razorpay will try again. Check your card or UPI app.</Alert> : null}
      {sub?.status === "halted" ? <Alert tone="error">Autopay stopped after several failed payments. Subscribe again to keep Pro.</Alert> : null}
      {sub?.status === "authenticated" ? <Alert>Autopay is approved. Pro turns on when the first payment clears.</Alert> : null}

      <div className="plan-grid">
        <section className="plan-card" aria-labelledby="plan-free">
          <div className="plan-top">
            <h2 id="plan-free">Free</h2>
            {pro ? null : <span className="badge badge-green">Current plan</span>}
          </div>
          <p className="plan-price">
            <strong>{inr(0)}</strong> <span>a month</span>
          </p>
          <Features items={FREE} />
          <p className="plan-foot">No card needed.</p>
        </section>

        <section className="plan-card is-pro" aria-labelledby="plan-pro">
          <div className="plan-top">
            <h2 id="plan-pro">Pro</h2>
            {pro ? <span className="badge badge-green">Current plan</span> : null}
          </div>
          <p className="plan-price">
            <strong>{inr(PRO_PRICE)}</strong> <span>a month</span>
          </p>
          <Features items={PRO} />
          <div className="plan-foot">
            {autopay ? (
              <p>Autopay is on.</p>
            ) : pro && sub?.cancelAtEnd ? (
              <p>Pro stays on until {until}. You can subscribe again after that.</p>
            ) : (
              <>
                <SubscribeButton label="Subscribe with autopay" disabled={!configured || !listed} />
                <p>
                  {!listed
                    ? "Available once your restaurant is listed."
                    : !configured
                      ? "Online payment is not set up on this server yet."
                      : `${inr(PRO_PRICE)} today, then ${inr(PRO_PRICE)} every month by card or UPI until you cancel.${razorpayMode() === "TEST" ? " Test mode: no real money moves." : ""}`}
                </p>
                <p>
                  By subscribing you accept the <Link href="/partner-terms">partner terms</Link>.
                </p>
              </>
            )}
          </div>
        </section>
      </div>

      {sub ? (
        <div className="pt-grid-2">
          <Card title="Autopay">
            <dl className="plan-facts">
              <div>
                <dt>Status</dt>
                <dd>{autopay ? (sub.status === "pending" ? "On, last payment failed" : "On") : "Off"}</dd>
              </div>
              <div>
                <dt>{autopay ? "Next payment" : "Paid until"}</dt>
                <dd>{until ?? "Not paid yet"}</dd>
              </div>
              <div>
                <dt>Amount</dt>
                <dd>{inr(sub.price)} a month</dd>
              </div>
            </dl>
            {autopay ? (
              <form action={cancelPlanAction} className="plan-cancel">
                <ConfirmSubmit
                  className="btn btn-ghost"
                  title="Turn off autopay?"
                  confirm={sub.status === "active" && until ? `You will not be charged again. Pro stays on until ${until}.` : "You will not be charged again."}
                  confirmLabel="Turn off autopay"
                  danger
                >
                  Turn off autopay
                </ConfirmSubmit>
              </form>
            ) : null}
          </Card>
          <Card title="Payments" flush={Boolean(invoices?.length)}>
            {invoices === null ? (
              <EmptyInline title="Payments could not be loaded">Refresh in a moment to try again.</EmptyInline>
            ) : invoices.length === 0 ? (
              <EmptyInline title="No payments yet" />
            ) : (
              <ul className="plan-payments">
                {invoices.map((i) => {
                  const [text, tone] = INVOICE[i.status] ?? [i.status, ""];
                  const at = i.paid_at ?? i.date;
                  return (
                    <li key={i.id}>
                      <span>{at ? fmtFullDate(new Date(at * 1000)) : "No date"}</span>
                      <span className={`badge ${tone}`}>{text}</span>
                      <strong>{inr(i.amount / 100)}</strong>
                      {i.short_url?.startsWith("https://") ? (
                        <a href={i.short_url} target="_blank" rel="noreferrer">
                          Invoice<span className="sr-only"> (opens in a new tab)</span>
                        </a>
                      ) : (
                        <span />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      ) : null}
    </>
  );
}
