import { runningLateAction } from "@/app/actions/customer";
import { fmtTime } from "@/lib/format";
import { LATE_MAX_MIN, LATE_OPTIONS, expectedArrival } from "@/lib/logic/lateness";
import { minutesBetween } from "@/lib/logic/time";
import { SubmitButton } from "@/components/SubmitButton";

/** The booking from its start to its end, filled up to a tick at the expected arrival. */
export function LateStrip({ startAt, endAt, lateByMin }: { startAt: Date; endAt: Date; lateByMin: number }) {
  const span = Math.max(1, minutesBetween(startAt, endAt));
  const pct = Math.min(100, (Math.max(0, lateByMin) / span) * 100);
  return (
    <div className="late-timeline" aria-hidden>
      <div className="late-strip">
        <span className="late-strip-fill" style={{ width: `${pct}%` }} />
        <span className="late-strip-tick" style={{ left: `${pct}%` }} />
      </div>
      <div className="late-strip-legend">
        <span>Booked {fmtTime(startAt)}</span>
        <span>{lateByMin > 0 ? "Held until" : "Ends"} {fmtTime(endAt)}</span>
      </div>
    </div>
  );
}

/** Diner card: report a delay so the table is held and the kitchen retimes the pre-order. */
export function RunningLateCard({
  reservationId,
  startAt,
  endAt,
  lateByMin,
  reportedAt,
  hasPreorder,
}: {
  reservationId: string;
  startAt: Date;
  /** End of the table hold; already includes a reported delay. */
  endAt: Date;
  lateByMin: number;
  reportedAt: Date | null;
  hasPreorder: boolean;
}) {
  const arrival = expectedArrival(startAt, lateByMin);
  return (
    <section className="card late-card">
      <h2>Running late</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        {lateByMin > 0
          ? `The restaurant expects you at ${fmtTime(arrival)}.`
          : "Tell the restaurant and your table is held for the extra time."}
        {hasPreorder ? " Courses the kitchen has not started move with you." : ""}
      </p>
      <LateStrip startAt={startAt} endAt={endAt} lateByMin={lateByMin} />
      <form action={runningLateAction} className="late-form">
        <input type="hidden" name="reservationId" value={reservationId} />
        <div className="late-options" role="group" aria-label="How late will you be">
          {LATE_OPTIONS.map((m) => (
            <SubmitButton key={m} className="btn btn-ghost btn-sm" name="lateByMin" value={m} aria-pressed={lateByMin === m}>
              +{m} min
            </SubmitButton>
          ))}
        </div>
        {lateByMin > 0 ? (
          <SubmitButton className="btn btn-ghost btn-sm" name="lateByMin" value={0}>
            I&apos;m on time after all
          </SubmitButton>
        ) : null}
      </form>
      <p className="hint">
        {reportedAt ? `Reported ${fmtTime(reportedAt)}. ` : ""}
        The table is held only if it is free for the longer time. Delays over {LATE_MAX_MIN} min: please call the restaurant.
      </p>
    </section>
  );
}
