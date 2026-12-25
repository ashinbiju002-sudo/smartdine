import Link from "next/link";
import { ButtonLink } from "@/components/ButtonLink";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { COURSE_LABELS, DIET_LABELS, fmtDateTime, fmtTime, fullAddress, inr, sp } from "@/lib/format";
import { assessDish } from "@/lib/logic/allergens";
import { COURSE_ORDER } from "@/lib/logic/timePlanner";
import { addMinutes, minutesBetween, toDateInput, toTimeInput } from "@/lib/logic/time";
import { prefsOf, toDish } from "@/lib/services/menu";
import { DEFAULT_FIRST_SERVE_OFFSET_MIN } from "@/lib/services/orders";
import {
  cancelOrderAction,
  cancelReservationAction,
  regeneratePassAction,
  modifyReservationAction,
  preorderAction,
} from "@/app/actions/customer";
import { AllergyCaveat, DietMark, Estimate, Flash, StatusBadge, VerifiedBadge } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { ConfirmButton } from "@/components/ConfirmButton";
import { PrintButton } from "@/components/PrintButton";
import { RunningLateCard } from "@/components/RunningLate";
import { BookingPass } from "@/components/BookingPass";
import { ensurePass } from "@/lib/services/qrPass";
import { PaymentCard } from "@/components/PaymentCard";
import { paymentSummary } from "@/lib/services/payments";
import { canReportLate, expectedArrival } from "@/lib/logic/lateness";
import { bookingRef } from "@/lib/services/reservations";
import { recommendDishesFor } from "@/lib/services/recommendations";
import type { Metadata } from "next";
import { SubmitButton } from "@/components/SubmitButton";

export const metadata: Metadata = { title: "Your reservation" };

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function ReservationPage({ params, searchParams }: Props) {
  const { id } = await params;
  const query = await searchParams;
  const user = await requireUser(["CUSTOMER"]);
  const res = await prisma.reservation.findUnique({
    where: { id },
    include: {
      restaurant: { include: { menuItems: { include: { ingredients: true }, orderBy: { price: "asc" } } } },
      table: true,
      orders: {
        include: { items: { include: { menuItem: true } }, servingTasks: { orderBy: { targetServeAt: "asc" } } },
        orderBy: { createdAt: "desc" },
      },
    },
  });
  if (!res || res.customerId !== user.id) notFound();

  const r = res.restaurant;
  const prefs = prefsOf(user);
  const now = new Date();
  const activeOrder = res.orders.find((o) => o.status !== "CANCELLED");
  const canChange = res.status === "CONFIRMED" && minutesBetween(now, res.startAt) >= r.cancelCutoffMin;
  const canPreorder = res.status === "CONFIRMED" && res.startAt > now && !activeOrder;
  const [payment, pass] = await Promise.all([paymentSummary(res.id), ensurePass(res.id)]);
  const paymentText = !payment || (payment.deposit === 0 && payment.preorders === 0 && payment.paid === 0)
    ? "Nothing to pay in advance"
    : payment.due.total === 0
      ? payment.paid > 0
        ? `Paid ${inr(payment.paid)}`
        : "Nothing due"
      : `${payment.paid > 0 ? `Paid ${inr(payment.paid)}, ` : ""}${inr(payment.due.total)} due${payment.due.deposit > 0 && !payment.configured ? " at restaurant, including deposit" : payment.configured ? "" : " at restaurant"}`;
  const dishCount = activeOrder?.items.reduce((n, i) => n + i.quantity, 0) ?? 0;
  const canLate = canReportLate(res.status, res.startAt, res.lateByMin, now);
  const preorderable = r.menuItems.filter((m) => m.available && m.preorderable);
  const suggestions = canPreorder ? (await recommendDishesFor(r.id, user, 3)).filter((d) => preorderable.some((m) => m.id === d.dish.id)) : [];

  return (
    <div className="stack res-page">
      <Flash ok={sp(query, "ok")} error={sp(query, "error")} />
      <nav aria-label="Breadcrumb" className="row-tight" style={{ fontSize: "0.85rem" }}>
        <Link href="/dashboard/reservations" className="muted">
          My reservations
        </Link>
        <Icon name="chevronRight" width={14} height={14} className="muted" />
        <span aria-current="page">{bookingRef(res.id)}</span>
      </nav>

      <section className="ticket" aria-label="Booking confirmation">
        <div className="t-head">
          {r.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={r.imageUrl} alt="" />
          ) : null}
          <div className="row-between" style={{ alignItems: "flex-start" }}>
            <div>
              <h1 style={{ color: "#fff", margin: "0 0 4px" }}>{r.name}</h1>
              <p className="t-status">
                {res.status === "CONFIRMED" ? (
                  <>
                    <Icon name="checkCircle" width={14} height={14} /> Booking confirmed
                  </>
                ) : (
                  `Booking ${res.status.replaceAll("_", " ").toLowerCase()}`
                )}
              </p>
              <VerifiedBadge r={r} />
              <small style={{ color: "var(--muted)" }}>
                {fullAddress(r)}
              </small>
            </div>
            <div className="t-ref">
              <small style={{ color: "var(--muted)", display: "block", fontSize: "0.8rem" }}>Booking ref</small>
              <span className="ref">{bookingRef(res.id)}</span>
            </div>
          </div>
        </div>
        <div className="t-body">
          <div>
            <small>Date</small>
            <strong>{res.startAt.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</strong>
          </div>
          <div>
            <small>Time</small>
            <strong>
              {fmtTime(res.startAt)} – {fmtTime(res.endAt)}
            </strong>
            {res.lateByMin > 0 && res.status === "CONFIRMED" ? (
              <span className="late-note">Arriving ~{fmtTime(expectedArrival(res.startAt, res.lateByMin))} (+{res.lateByMin} min)</span>
            ) : null}
          </div>
          <div>
            <small>Guests</small>
            <strong>{res.partySize}</strong>
          </div>
          <div>
            <small>Table</small>
            <strong>
              <span className="chit" title={`Table ${res.table.label}`}>{res.table.label}</span> {res.table.capacity} seats
            </strong>
            <span style={{ display: "block", fontSize: "0.8rem", color: "var(--muted)" }}>{res.table.zone}</span>
          </div>
          <div>
            <small>Status</small>
            <StatusBadge status={res.status} />
          </div>
          <div>
            <small>Guest</small>
            <strong>{user.name}</strong>
          </div>
          <div>
            <small>Food</small>
            <strong>{dishCount ? `${dishCount} dish${dishCount === 1 ? "" : "es"} pre-ordered` : "Order at the table"}</strong>
          </div>
          <div>
            <small>Payment</small>
            <strong>{paymentText}</strong>
          </div>
        </div>
        <div className="t-pass" id="pass">
          {pass.state === "READY" && pass.qr ? (
            <>
              <BookingPass
                qr={pass.qr}
                info={{
                  ref: bookingRef(res.id),
                  restaurant: r.name,
                  address: fullAddress(r),
                  guest: user.name,
                  date: res.startAt.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" }),
                  time: fmtTime(res.startAt),
                  party: `${res.partySize} guest${res.partySize === 1 ? "" : "s"}`,
                  table: `${res.table.label}, ${res.table.zone}`,
                  food: dishCount ? `${dishCount} dish${dishCount === 1 ? "" : "es"} pre-ordered` : "Order at the table",
                  payment: paymentText,
                }}
              />
              <form action={regeneratePassAction} className="no-print pass-renew">
                <input type="hidden" name="reservationId" value={res.id} />
                <span>Shared this code by mistake?</span>
                <ConfirmButton className="link-btn" message="Replace this QR code? Any copy you downloaded or shared stops working.">
                  Replace it
                </ConfirmButton>
              </form>
            </>
          ) : pass.state === "ARRIVED" ? (
            <p className="pass-message is-ok">
              <Icon name="checkCircle" />
              <span>
                <strong>{res.checkedInAt ? `Checked in at ${fmtTime(res.checkedInAt)}` : "You have arrived"}</strong>
                {res.status === "SEATED" ? "Enjoy your meal." : `Staff will take you to table ${res.table.label}.`}
              </span>
            </p>
          ) : pass.state === "DEPOSIT_DUE" ? (
            <p className="pass-message">
              <Icon name="wallet" />
              <span>
                <strong>Pay the deposit to get your QR code</strong>
                Your table is booked. The code appears here once {inr(payment?.due.deposit ?? 0)} is paid.
              </span>
            </p>
          ) : pass.state === "UNAVAILABLE" ? (
            <p className="pass-message">
              <Icon name="info" />
              <span>
                <strong>QR code unavailable right now</strong>
                Give staff your booking reference, {bookingRef(res.id)}, when you arrive.
              </span>
            </p>
          ) : (
            <p className="pass-message">
              <Icon name="info" />
              <span>
                <strong>This pass is no longer valid</strong>
                {pass.state === "EXPIRED" ? "The booked time has ended." : `The booking is ${res.status.replaceAll("_", " ").toLowerCase()}.`}
              </span>
            </p>
          )}
        </div>
        <div className="t-foot">
          <small>
            Booked {fmtDateTime(res.createdAt)}
            {res.source !== "DIRECT" ? ` via ${res.source.toLowerCase()}` : ""}
            {res.status === "CONFIRMED" ? ` · free cancellation until ${fmtDateTime(addMinutes(res.startAt, -r.cancelCutoffMin))}` : ""}
          </small>
          <div className="row no-print">
            {res.status === "CONFIRMED" ? (
              <a className="btn btn-ghost btn-sm" href={`/reservations/${res.id}/calendar`} download>
                <Icon name="calendar" /> Add to calendar
              </a>
            ) : null}
            <PrintButton />
            <ButtonLink className="btn btn-ghost btn-sm" href={`/restaurants/${r.id}`}>
              View restaurant
            </ButtonLink>
          </div>
        </div>
      </section>
      {res.notes ? (
        <p className="muted" style={{ margin: 0 }}>
          <Icon name="message" width={14} height={14} /> Your note to the restaurant: “{res.notes}”
        </p>
      ) : null}
      <div className="split">
        <div className="stack">
          {activeOrder ? (
            <section className="card">
              <div className="section-title">
                <h2>Your pre-order</h2>
                <StatusBadge status={activeOrder.status} />
              </div>
              <table className="data">
                <tbody>
                  {activeOrder.items.map((i) => (
                    <tr key={i.id}>
                      <td>
                        {i.quantity} x {i.menuItem.name}
                        {i.memberName ? <small> · {i.memberName}</small> : null}
                        {i.customization ? <><br /><small>{i.customization}</small></> : null}
                      </td>
                      <td className="num">{inr(i.unitPrice * i.quantity)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td>Taxes{activeOrder.service ? " & service" : ""}</td>
                    <td className="num">{inr(activeOrder.tax + activeOrder.service)}</td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Total</strong>
                    </td>
                    <td className="num">
                      <strong>{inr(activeOrder.total)}</strong>
                    </td>
                  </tr>
                </tbody>
              </table>
              <h3 style={{ marginTop: 16 }}>Serving sequence</h3>
              <div className="timeline">
                {activeOrder.servingTasks.map((t) => (
                  <div key={t.id} className="step">
                    <strong>{COURSE_LABELS[t.course] ?? t.course}</strong>
                    <div>
                      {t.label}
                      <br />
                      <Estimate basis="target set from your reservation; kitchen may adjust">serve ~{fmtTime(t.targetServeAt)}</Estimate>
                    </div>
                    <StatusBadge status={t.status} />
                  </div>
                ))}
              </div>
              {activeOrder.status === "CONFIRMED" && activeOrder.servingTasks.every((t) => t.status === "PENDING") ? (
                <form action={cancelOrderAction} style={{ marginTop: 12 }}>
                  <input type="hidden" name="orderId" value={activeOrder.id} />
                  <input type="hidden" name="back" value={`/reservations/${res.id}`} />
                  <ConfirmButton className="btn btn-danger btn-sm" message="Cancel your pre-order?">
                    Cancel pre-order
                  </ConfirmButton>
                </form>
              ) : null}
            </section>
          ) : null}

          {canPreorder ? (
            <section className="card">
              <h2>Pre-order food</h2>
              <p className="muted">
                The kitchen times each course from its preparation estimate so food is ready when you are. Staff can adjust timing.
              </p>
              <AllergyCaveat />
              {suggestions.length > 0 ? (
                <div style={{ marginTop: 14 }}>
                  <h3 className="row-tight">
                    Suggested for you
                  </h3>
                  <div className="grid-3">
                    {suggestions.map((d) => (
                      <div key={d.dish.id} className="rec-dish">
                        <strong className="row-tight">
                          <DietMark diet={d.dish.dietType} /> {d.dish.name} · {inr(d.dish.price)}
                        </strong>
                        {d.reasons.slice(0, 2).map((x) => (
                          <span key={x} className="why">
                            <Icon name="check" width={13} height={13} /> {x}
                          </span>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
              <form action={preorderAction} id="preorder" className="stack-sm" style={{ marginTop: 12 }}>
                <input type="hidden" name="reservationId" value={res.id} />
                {COURSE_ORDER.map((course) => {
                  const items = preorderable.filter((m) => m.course === course);
                  if (items.length === 0) return null;
                  return (
                    <div key={course}>
                      <h3>{COURSE_LABELS[course]}</h3>
                      {items.map((m) => {
                        const s = assessDish(toDish(m), prefs);
                        return (
                          <div key={m.id} className="dish">
                            <div>
                              <div className="name">
                                {m.name} <small>{inr(m.price)}</small>
                              </div>
                              <div className="row" style={{ gap: 6 }}>
                                <span className="badge">{DIET_LABELS[m.dietType]}</span>
                                <span className="badge">~{m.prepMinutes} min prep (est.)</span>
                                {s.status !== "SUITABLE" ? (
                                  <span className={`badge ${s.status === "UNSUITABLE" ? "badge-red" : "badge-amber"}`}>{s.reasons[0]}</span>
                                ) : null}
                              </div>
                              {m.customizations ? (
                                <select name={`cust_${m.id}`} defaultValue="" aria-label={`Customise ${m.name}`} style={{ marginTop: 6, maxWidth: 260 }}>
                                  <option value="">No customisation</option>
                                  {m.customizations.split(",").map((c) => (
                                    <option key={c.trim()} value={c.trim()}>
                                      {c.trim()}
                                    </option>
                                  ))}
                                </select>
                              ) : null}
                            </div>
                            <input className="qty" type="number" name={`qty_${m.id}`} min={0} max={20} defaultValue={0} aria-label={`Quantity of ${m.name}`} />
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
                <div className="field">
                  <label htmlFor="serveTime">Serve first course at</label>
                  <input
                    id="serveTime"
                    name="serveTime"
                    type="time"
                    defaultValue={toTimeInput(addMinutes(res.startAt, DEFAULT_FIRST_SERVE_OFFSET_MIN))}
                    style={{ maxWidth: 160 }}
                  />
                </div>
                <label className="check">
                  <input type="checkbox" name="confirm" required /> I confirm this pre-order. Prices and taxes are those on the menu now.
                </label>
                <SubmitButton className="btn btn-gold">
                  Send pre-order
                </SubmitButton>
              </form>
            </section>
          ) : null}
        </div>

        <aside className="stack">
          {payment ? (
            <PaymentCard reservationId={res.id} summary={payment} perGuest={res.depositPerGuest} partySize={res.partySize} />
          ) : null}
          {canLate ? (
            <RunningLateCard
              reservationId={res.id}
              startAt={res.startAt}
              endAt={res.endAt}
              lateByMin={res.lateByMin}
              reportedAt={res.lateReportedAt}
              hasPreorder={Boolean(activeOrder)}
            />
          ) : null}
          {res.status === "CONFIRMED" ? (
            <section className="card">
              <h2>Change booking</h2>
              {canChange ? (
                <>
                  <form action={modifyReservationAction} className="stack-sm">
                    <input type="hidden" name="reservationId" value={res.id} />
                    <div className="form-grid">
                      <div className="field">
                        <label htmlFor="date">Date</label>
                        <input id="date" name="date" type="date" defaultValue={toDateInput(res.startAt)} min={toDateInput(now)} />
                      </div>
                      <div className="field">
                        <label htmlFor="time">Time</label>
                        <input id="time" name="time" type="time" defaultValue={toTimeInput(res.startAt)} step={r.slotMinutes * 60} />
                      </div>
                      <div className="field full">
                        <label htmlFor="partySize">Guests</label>
                        <input id="partySize" name="partySize" type="number" min={1} max={20} defaultValue={res.partySize} />
                      </div>
                    </div>
                    <SubmitButton className="btn btn-ghost">
                      Update reservation
                    </SubmitButton>
                  </form>
                  <hr />
                  <form action={cancelReservationAction}>
                    <input type="hidden" name="reservationId" value={res.id} />
                    <input type="hidden" name="back" value="/dashboard/reservations" />
                    <ConfirmButton className="btn btn-danger" message="Cancel this reservation? The table will be released.">
                      Cancel reservation
                    </ConfirmButton>
                    <p className="hint">Your table is released and offered to customers waiting in the queue.</p>
                  </form>
                </>
              ) : (
                <p className="muted">
                  Online changes close {r.cancelCutoffMin} minutes before your booking. Please contact the restaurant.
                </p>
              )}
            </section>
          ) : null}
        </aside>
      </div>
      {/* Takes the place of the floating assistant button, which would sit over the booking controls. */}
      <div className="res-assist no-print">
        <ButtonLink href="/assistant" className="btn btn-ghost">
          Ask SmartDine AI
        </ButtonLink>
      </div>
    </div>
  );
}
