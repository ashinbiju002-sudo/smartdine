"use client";

import { ButtonLink } from "@/components/ButtonLink";
import { useMemo, useState, type KeyboardEvent } from "react";
import { useFormStatus } from "react-dom";
import { reserveAction } from "@/app/actions/customer";
import { layoutTables, resolveShape, FLOOR_COLS, type FloorTable } from "@/lib/logic/floor";
import type { TableState } from "@/lib/logic/availability";
import { depositRequired } from "@/lib/logic/payments";
import { inr } from "@/lib/format";
import { Icon } from "./Icon";
import { Floor3DView, FloorViewToggle, useFloorView } from "./floor3d/FloorViews";
import type { Floor3DTable } from "./floor3d/Floor3D";
import { RoomUnderlay } from "./interior/RoomPlan2D";
import { SEAT_FEATURE_LABEL, parseFeatures } from "@/lib/interior/catalog";
import type { InteriorDoc } from "@/lib/interior/schema";

/** Diner-facing availability colours, shared by the 2D and 3D floor plans. */
const AVAIL = {
  FREE: { color: "#52734d", text: "Available" },
  BOOKED: { color: "#b93838", text: "Reserved" },
  OCCUPIED: { color: "#b8741a", text: "Occupied" },
  TOO_SMALL: { color: "#a08f82", text: "Too small" },
  INACTIVE: { color: "#a08f82", text: "Not in service" },
} as const satisfies Record<TableState, { color: string; text: string }>;
const SELECTED_COLOR = "#3b5b8c";

export interface WidgetSlot {
  date: string; // YYYY-MM-DD the slot starts on: the next day for times after midnight
  time: string; // HH:MM
  label: string; // "7:30 PM"
  bestTableId: string | null;
  free: number;
  tables: { id: string; state: TableState }[];
}

function SubmitButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button className="btn btn-gold btn-lg btn-block" type="submit" disabled={disabled || pending} aria-busy={pending}>
      {pending ? "Confirming your table…" : (
        <>
          <Icon name="check" /> Confirm reservation
        </>
      )}
    </button>
  );
}

/** Arrow keys move through a radio group and select, as native radio buttons do. Taken options are skipped. */
function moveRadio(e: KeyboardEvent<HTMLElement>) {
  const step = ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, number>)[e.key];
  if (!step || e.altKey || e.ctrlKey || e.metaKey) return;
  const radios = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)')];
  const at = radios.indexOf(e.target as HTMLButtonElement);
  if (at < 0) return;
  e.preventDefault();
  const next = radios[(at + step + radios.length) % radios.length];
  next.focus();
  next.click();
}

/**
 * Slot picker + interactive floor plan. Availability comes from the server (current bookings);
 * the server re-checks the chosen table inside a locked transaction when the form is submitted,
 * and falls back to the best free table if it was taken in the meantime.
 */
export function BookingWidget({
  restaurantId,
  date,
  party,
  slots,
  tables,
  canBook,
  loginHref,
  cancelCutoffMin,
  depositPerGuest,
  initialTime,
  interior,
}: {
  restaurantId: string;
  date: string;
  party: number;
  slots: WidgetSlot[];
  tables: FloorTable[];
  canBook: boolean;
  loginHref: string | null;
  cancelCutoffMin: number;
  depositPerGuest: number;
  initialTime?: string;
  interior: InteriorDoc;
}) {
  const firstFree = slots.find((s) => s.bestTableId && s.time === initialTime) ?? slots.find((s) => s.bestTableId && (!initialTime || s.time >= initialTime)) ?? slots.find((s) => s.bestTableId);
  // Just after midnight the same clock time can be listed for tonight and for the next night, so the date is part of the key.
  const keyOf = (s: WidgetSlot) => `${s.date} ${s.time}`;
  const [slotKey, setSlotKey] = useState<string | null>(firstFree ? keyOf(firstFree) : null);
  const slot = slots.find((s) => keyOf(s) === slotKey) ?? null;
  const [picked, setPicked] = useState<string | null>(null);
  const tableId = picked && slot?.tables.find((t) => t.id === picked)?.state === "FREE" ? picked : slot?.bestTableId ?? null;
  const { placed, rows } = useMemo(() => layoutTables(tables), [tables]);
  const chosen = tables.find((t) => t.id === tableId);
  const zones = [...new Set(tables.map((t) => t.zone))];
  const { view, setView, can3D } = useFloorView();
  const deposit = depositRequired(depositPerGuest, party);
  const [fellBack, setFellBack] = useState(false);
  const featuresOf = (t: FloorTable) => parseFeatures(t.features).map((f) => SEAT_FEATURE_LABEL[f]);
  const stateOf = (id: string): TableState => slot?.tables.find((x) => x.id === id)?.state ?? "INACTIVE";
  const tables3D: Floor3DTable[] = placed.map((t) => {
    const st = stateOf(t.id);
    const a = AVAIL[st];
    return { id: t.id, label: t.label, capacity: t.capacity, x: t.x, y: t.y, shape: resolveShape(t), color: a.color, status: t.id === tableId ? "Your table" : a.text, disabled: st !== "FREE", zone: t.zone, features: featuresOf(t) };
  });

  function choose(key: string) {
    setSlotKey(key);
    setPicked(null);
  }

  return (
    <form action={reserveAction} className="stack">
      <input type="hidden" name="restaurantId" value={restaurantId} />
      <input type="hidden" name="date" value={slot?.date ?? date} />
      <input type="hidden" name="partySize" value={party} />
      <input type="hidden" name="time" value={slot?.time ?? ""} />
      <input type="hidden" name="tableId" value={tableId ?? ""} />
      <input type="hidden" name="back" value={`/restaurants/${restaurantId}?date=${date}&party=${party}#book`} />

      <fieldset>
        <legend className="row-between" style={{ width: "100%", marginBottom: 10 }}>
          <strong style={{ fontSize: "0.95rem" }}>1. Choose a time</strong>
          <small>{slots.filter((s) => s.bestTableId).length} of {slots.length} slots open for {party}</small>
        </legend>
        <div className="slots" role="radiogroup" aria-label="Available times" onKeyDown={moveRadio}>
          {slots.map((s) =>
            s.bestTableId ? (
              <button
                key={keyOf(s)}
                type="button"
                role="radio"
                aria-checked={slot === s}
                tabIndex={slot === s ? 0 : -1}
                className="slot free"
                onClick={() => choose(keyOf(s))}
              >
                {s.label}
                <small>{s.free} table{s.free === 1 ? "" : "s"}</small>
              </button>
            ) : (
              <span key={keyOf(s)} className="slot full" aria-label={`${s.label} fully booked`}>
                {s.label}
                <small>full</small>
              </span>
            ),
          )}
        </div>
      </fieldset>

      {slot ? (
        <fieldset>
          <legend className="row-between" style={{ width: "100%", marginBottom: 10 }}>
            <strong style={{ fontSize: "0.95rem" }}>2. Pick your table</strong>
            <span className="row-tight">
              <small>Pre-selected: our best fit for {party}</small>
              <FloorViewToggle
                view={view}
                can3D={can3D}
                onChange={(v) => {
                  setFellBack(false);
                  setView(v);
                }}
              />
            </span>
          </legend>
          {fellBack ? (
            <div className="alert alert-info" role="status" style={{ marginBottom: 10 }}>
              <Icon name="info" />
              <div>The 3D view could not start on this device, so the 2D floor plan is shown.</div>
            </div>
          ) : null}
          {view === "3d" ? (
            <Floor3DView
              tables={tables3D}
              cols={FLOOR_COLS}
              rows={Math.max(rows, 3)}
              mode="view"
              interior={interior}
              selectedId={tableId}
              selectColor={SELECTED_COLOR}
              onSelect={(id) => {
                if (id && stateOf(id) === "FREE") setPicked(id);
              }}
              label={`3D floor plan at ${slot.label}`}
              onFail={() => {
                setFellBack(true);
                setView("2d");
              }}
            />
          ) : (
            <div className="book-floor">
            <RoomUnderlay doc={interior} rows={rows}>
            <div
              className="floor in-room"
              style={{ gridTemplateColumns: `repeat(${FLOOR_COLS}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}
              role="radiogroup"
              aria-label={`Floor plan at ${slot.label}`}
              onKeyDown={moveRadio}
            >
              {placed.map((t) => {
                const st = slot.tables.find((x) => x.id === t.id)?.state ?? "INACTIVE";
                const selected = t.id === tableId;
                const cls = st === "FREE" ? "free" : st === "BOOKED" ? "booked" : st === "OCCUPIED" ? "occupied" : st === "TOO_SMALL" ? "small" : "off";
                const stateText = st === "FREE" ? "available" : st === "BOOKED" ? "reserved" : st === "OCCUPIED" ? "occupied" : st === "TOO_SMALL" ? `seats ${t.capacity}, too small` : "not in service";
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    tabIndex={selected ? 0 : -1}
                    disabled={st !== "FREE"}
                    className={`tbl ${cls} ${resolveShape(t) === "round" ? "round" : ""} ${st === "FREE" && t.id === slot.bestTableId && !selected ? "best" : ""}`}
                    style={{ gridColumn: t.x + 1, gridRow: t.y + 1 }}
                    onClick={() => setPicked(t.id)}
                    aria-label={`Table ${t.label}, ${t.capacity} seats, ${t.zone}${featuresOf(t).length ? `, ${featuresOf(t).join(", ")}` : ""}, ${stateText}`}
                    title={`${t.label} · ${t.capacity} seats · ${t.zone}${featuresOf(t).length ? ` · ${featuresOf(t).join(", ")}` : ""} · ${stateText}`}
                  >
                    <strong>{t.label}</strong>
                    {/* Status in words as well as colour; free tables show their size instead. */}
                    {st === "FREE" ? <small>{t.capacity}<span className="tbl-unit"> seats</span></small> : <small className="tbl-status">{AVAIL[st].text}</small>}
                  </button>
                );
              })}
            </div>
            </RoomUnderlay>
            </div>
          )}
          <div className="row-between" style={{ marginTop: 10 }}>
            <div className="floor-legend">
              <span><i style={{ background: AVAIL.FREE.color, borderColor: AVAIL.FREE.color }} /> Available</span>
              <span><i style={{ background: AVAIL.BOOKED.color, borderColor: AVAIL.BOOKED.color }} /> Reserved</span>
              <span><i style={{ background: AVAIL.OCCUPIED.color, borderColor: AVAIL.OCCUPIED.color }} /> Occupied</span>
              <span><i style={{ background: SELECTED_COLOR, borderColor: SELECTED_COLOR }} /> Selected</span>
              <span><i style={{ background: "var(--surface-2)", borderColor: "var(--line-strong)", borderStyle: "dashed" }} /> Too small / unavailable</span>
            </div>
            {view === "2d" ? <small className="seat-note">The number under each table is its seats.</small> : null}
            {zones.length > 1 ? <small>Areas: {zones.join(", ")}</small> : null}
          </div>
        </fieldset>
      ) : null}

      {slot && chosen ? (
        <div className="card-flat row-between">
          <div className="row">
            <span className="ic" style={{ width: 40, height: 40, borderRadius: 12, background: "var(--ember-soft)", color: "var(--ember-ink)", display: "grid", placeItems: "center" }}>
              <Icon name="table" width={20} height={20} />
            </span>
            <div>
              <strong>
                Table {chosen.label} · {slot.label}
              </strong>
              <small style={{ display: "block" }}>
                {chosen.capacity} seats{chosen.zone ? ` · ${chosen.zone}` : ""} · party of {party}
                {chosen.capacity - party >= 2 ? " · roomy" : ""}
              </small>
              {featuresOf(chosen).length ? (
                <span className="feat-chips">
                  {featuresOf(chosen).map((f) => (
                    <span key={f} className="badge">
                      {f}
                    </span>
                  ))}
                </span>
              ) : null}
            </div>
          </div>
          {picked && picked !== slot.bestTableId ? (
            <button type="button" className="link-btn" onClick={() => setPicked(null)}>
              Use suggested table
            </button>
          ) : (
            <span className="badge badge-green">
              <Icon name="check" /> Best fit
            </span>
          )}
        </div>
      ) : null}

      {slot && deposit > 0 ? (
        <div className="alert alert-info">
          <Icon name="wallet" />
          <div>
            <strong>
              Deposit: {inr(deposit)} ({inr(depositPerGuest)} × {party} {party === 1 ? "guest" : "guests"})
            </strong>
            <br />
            You pay it after booking and it comes off your bill. It is refunded if you cancel at least {cancelCutoffMin} minutes before, and kept if you do not show up.
          </div>
        </div>
      ) : null}

      {canBook ? (
        <>
          <div className="field" style={{ margin: 0 }}>
            <label htmlFor="notes">3. Notes for the restaurant (optional)</label>
            <input id="notes" name="notes" type="text" maxLength={300} placeholder="Birthday, high chair, window seat…" />
          </div>
          <label className="check">
            <input type="checkbox" name="confirm" required /> I confirm this booking. Free cancellation up to {cancelCutoffMin} minutes before.
          </label>
          <SubmitButton disabled={!slot || !tableId} />
          <p className="hint" style={{ margin: 0 }}>You can pre-order food after booking so the kitchen times it to your arrival.</p>
        </>
      ) : loginHref ? (
        <ButtonLink href={loginHref} className="btn btn-gold btn-lg btn-block">
          Sign in to reserve
        </ButtonLink>
      ) : (
        <div className="alert alert-info">
          <Icon name="info" />
          <div>Reservations are made from a diner account.</div>
        </div>
      )}
    </form>
  );
}
