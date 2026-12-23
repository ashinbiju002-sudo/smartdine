import { runningLateAction } from "@/app/actions/customer";
import { fmtTime } from "@/lib/format";
import { LATE_MAX_MIN, LATE_OPTIONS, expectedArrival } from "@/lib/logic/lateness";
import { addMinutes } from "@/lib/logic/time";
import { SubmitButton } from "@/components/SubmitButton";

/** Strip of the booked slot (first hour) with a tick at the expected arrival. */
export function LateStrip({ startAt, lateByMin }: { startAt: Date; lateByMin: number }) {
  const span = 60;
  const pct = Math.min(100, (Math.max(0, lateByMin) / span) * 100);
  return (
    <div aria-hidden>
      <div className="late-strip">
        <span className="slot" style={{ width: `${(LATE_MAX_MIN / span) * 100}%` }} />
        <span className="tick" style={{ left: `${pct}%` }} />
      </div>
      <div className="late-strip-legend">
        <span>Booked {fmtTime(startAt)}</span>
        <span>{fmtTime(addMinutes(startAt, span))}</span>
      </div>
    </div>
  );
}

/** Diner card: report a delay so the table is held and the kitchen retimes the pre-order. */
export function RunningLateCard({
  reservationId,
  startAt,
  lateByMin,
  reportedAt,
  hasPreorder,
}: {
  reservationId: string;
  startAt: Date;
  lateByMin: number;
  reportedAt: Date | null;
  hasPreorder: boolean;
}) {
  const arrival = expectedArrival(startAt, lateByMin);
  return (
    <section className="card">
      <h2>Running late</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        {lateByMin > 0
          ? `The restaurant expects you at ${fmtTime(arrival)}.`
          : "Tell the restaurant and your table is held for the extra time."}
        {hasPreorder ? " Courses the kitchen has not started move with you." : ""}
      </p>
      <LateStrip startAt={startAt} lateByMin={lateByMin} />
      <form action={runningLateAction} className="stack-sm" style={{ marginTop: 12 }}>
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
