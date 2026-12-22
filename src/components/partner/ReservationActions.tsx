import Link from "next/link";
import { checkInReservationAction, partnerCancelReservationAction, reservationStatusAction, undoCheckInAction } from "@/app/actions/partner";
import { SEAT_EARLY_MIN, canMarkNoShow, canSeatNow } from "@/lib/logic/seating";
import { fmtTime } from "@/lib/format";
import { toDateInput } from "@/lib/logic/time";
import { Icon } from "../Icon";
import { ConfirmSubmit } from "./ConfirmSubmit";
import { Popover } from "./PartnerFrame";

type Res = { id: string; status: string; startAt: Date; endAt: Date; lateByMin?: number; customer: { name: string } };

function StatusForm({ id, status, back, children, className, confirm, title, confirmLabel, danger, disabled }: {
  id: string;
  status: string;
  back: string;
  children: React.ReactNode;
  className: string;
  confirm?: string;
  title?: string;
  confirmLabel?: string;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <form action={reservationStatusAction}>
      <input type="hidden" name="reservationId" value={id} />
      <input type="hidden" name="status" value={status} />
      <input type="hidden" name="back" value={back} />
      <ConfirmSubmit className={className} confirm={confirm} title={title} confirmLabel={confirmLabel} danger={danger} disabled={disabled}>
        {children}
      </ConfirmSubmit>
    </form>
  );
}

/**
 * The next likely step as a button (Seat / Complete), and everything else, including the
 * destructive cancel, in a row menu behind a confirmation.
 */
export function ReservationActions({ res, back, now = new Date(), showPrimary = true }: { res: Res; back: string; now?: Date; showPrimary?: boolean }) {
  const arriving = res.status === "CONFIRMED" && canSeatNow(res.startAt, res.endAt, now);
  const seatable = arriving || res.status === "CHECKED_IN";
  const noShow = res.status === "CONFIRMED" && canMarkNoShow(res.startAt, now, res.lateByMin ?? 0);
  const detailHref = `/partner/reservations?date=${toDateInput(res.startAt)}&open=${res.id}`;
  return (
    <div className="pt-actions">
      {showPrimary && seatable ? (
        <StatusForm id={res.id} status="SEATED" back={back} className="btn btn-sm">
          Seat
        </StatusForm>
      ) : null}
      {showPrimary && res.status === "SEATED" ? (
        <StatusForm id={res.id} status="COMPLETED" back={back} className="btn btn-ghost btn-sm">
          Complete
        </StatusForm>
      ) : null}
      <Popover
        className="pt-row-menu"
        label={`Actions for ${res.customer.name}`}
        summary={
          <span aria-hidden>
            <Icon name="more" />
          </span>
        }
      >
        <Link className="pt-pop-item" href={detailHref} scroll={false}>
          <Icon name="eye" /> View details
        </Link>
        {arriving ? (
          <form action={checkInReservationAction}>
            <input type="hidden" name="reservationId" value={res.id} />
            <input type="hidden" name="back" value={back} />
            <ConfirmSubmit className="pt-pop-item">
              <Icon name="check" /> Check in, seat later
            </ConfirmSubmit>
          </form>
        ) : null}
        {res.status === "CHECKED_IN" ? (
          <form action={undoCheckInAction}>
            <input type="hidden" name="reservationId" value={res.id} />
            <input type="hidden" name="back" value={back} />
            <ConfirmSubmit className="pt-pop-item">
              <Icon name="refresh" /> Undo check-in
            </ConfirmSubmit>
          </form>
        ) : null}
        {res.status === "CONFIRMED" ? (
          <StatusForm id={res.id} status="SEATED" back={back} className="pt-pop-item" disabled={!seatable}>
            <Icon name="table" /> {seatable ? "Check in & seat" : now >= res.endAt ? "Seating window has passed" : `Check in from ${fmtTime(new Date(res.startAt.getTime() - SEAT_EARLY_MIN * 60_000))}`}
          </StatusForm>
        ) : null}
        {res.status === "SEATED" ? (
          <StatusForm id={res.id} status="COMPLETED" back={back} className="pt-pop-item">
            <Icon name="checkCircle" /> Mark completed
          </StatusForm>
        ) : null}
        {noShow ? (
          <StatusForm
            id={res.id}
            status="NO_SHOW"
            back={back}
            className="pt-pop-item"
            title="Mark as no-show?"
            confirm={`${res.customer.name} will be recorded as a no-show. Pre-orders the kitchen has not started are cancelled.`}
            confirmLabel="Mark no-show"
          >
            <Icon name="clock" /> Mark no-show
          </StatusForm>
        ) : null}
        {res.status === "CONFIRMED" ? (
          <>
            <div className="pt-pop-sep" />
            <form action={partnerCancelReservationAction}>
              <input type="hidden" name="reservationId" value={res.id} />
              <input type="hidden" name="back" value={back} />
              <ConfirmSubmit
                className="pt-pop-item danger"
                title="Cancel this reservation?"
                confirm={`${res.customer.name} will be notified, and the table is offered to the next compatible guest in the queue. This cannot be undone.`}
                confirmLabel="Cancel reservation"
                danger
              >
                <Icon name="xCircle" /> Cancel reservation
              </ConfirmSubmit>
            </form>
          </>
        ) : null}
      </Popover>
    </div>
  );
}
