"use client";

import { useMemo, useState } from "react";
import { useFormStatus } from "react-dom";
import { saveFloorLayoutAction } from "@/app/actions/partner";
import { FLOOR_COLS, MAX_FLOOR_ROWS, SHAPE_LABEL, TABLE_SHAPES, isShapeSetting, layoutTables, resolveShape, type FloorTable } from "@/lib/logic/floor";
import { Icon } from "./Icon";
import { Floor3DView, FloorViewToggle, useFloorView } from "./floor3d/FloorViews";
import type { Floor3DTable } from "./floor3d/Floor3D";
import { RoomUnderlay } from "./interior/RoomPlan2D";
import { SEAT_FEATURES, SEAT_FEATURE_LABEL, parseFeatures, type SeatFeature } from "@/lib/interior/catalog";
import type { InteriorDoc } from "@/lib/interior/schema";

/** Live-status colours of the partner portal (same tokens as the 2D legend and KPI badges). */
const LIVE_3D = {
  free: { color: "#52734d", text: "Available" },
  soon: { color: "#3b5b8c", text: "Reserved" },
  occupied: { color: "#b8741a", text: "Occupied" },
  off: { color: "#a08f82", text: "Out of service" },
} as const;
const SELECT_3D = "#c85a32";

type Live = Record<string, "occupied" | "soon" | "free">;

function SaveButton({ dirty }: { dirty: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button className="btn btn-gold" type="submit" disabled={!dirty || pending} aria-busy={pending}>
      <Icon name="check" /> {pending ? "Saving…" : "Save floor plan"}
    </button>
  );
}

/**
 * Floor plan editor with 2D and 3D views over one shared layout state. Move a table by dragging it
 * (either view), or in 2D by selecting it and clicking an empty cell or using the arrow keys.
 * Areas ("zones") and table shapes are edited per table; one Save writes everything.
 */
export function FloorEditor({ tables, live, zones: zoneSuggestions, interior }: { tables: FloorTable[]; live: Live; zones: string[]; interior: InteriorDoc }) {
  const initial = useMemo(() => layoutTables(tables).placed.map((p) => ({ id: p.id, x: p.x, y: p.y, zone: p.zone, shape: isShapeSetting(p.shape) ? p.shape : "auto", features: parseFeatures(p.features) as SeatFeature[] })), [tables]);
  const [pos, setPos] = useState(initial);
  const [selected, setSelected] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [rows, setRows] = useState(() => Math.min(MAX_FLOOR_ROWS, Math.max(4, ...initial.map((p) => p.y + 2))));
  const dirty = JSON.stringify(pos) !== JSON.stringify(initial);
  const byCell = new Map(pos.map((p) => [`${p.x},${p.y}`, p.id]));
  const info = new Map(tables.map((t) => [t.id, t]));
  const sel = pos.find((p) => p.id === selected);
  const zones = [...new Set([...zoneSuggestions, ...pos.map((p) => p.zone)])].filter(Boolean);
  const { view, setView, can3D } = useFloorView();
  const [fellBack, setFellBack] = useState(false);
  const liveOf = (id: string) => {
    const t = info.get(id)!;
    return !t.active ? LIVE_3D.off : live[id] === "occupied" ? LIVE_3D.occupied : live[id] === "soon" ? LIVE_3D.soon : LIVE_3D.free;
  };
  const tables3D: Floor3DTable[] = pos.map((p) => {
    const t = info.get(p.id)!;
    const l = liveOf(p.id);
    return { id: p.id, label: t.label, capacity: t.capacity, x: p.x, y: p.y, shape: resolveShape({ capacity: t.capacity, shape: p.shape }), color: l.color, status: l.text, zone: p.zone, features: p.features.map((f) => SEAT_FEATURE_LABEL[f]) };
  });

  function moveTo(id: string, x: number, y: number) {
    if (x < 0 || y < 0 || x >= FLOOR_COLS || y >= rows) return;
    const other = byCell.get(`${x},${y}`);
    setPos((cur) => {
      const me = cur.find((p) => p.id === id)!;
      return cur.map((p) => (p.id === id ? { ...p, x, y } : p.id === other ? { ...p, x: me.x, y: me.y } : p)); // swap if occupied
    });
  }

  function onKey(e: React.KeyboardEvent, id: string) {
    const p = pos.find((q) => q.id === id);
    if (!p) return;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (d) {
      e.preventDefault();
      setSelected(id);
      moveTo(id, p.x + d[0], p.y + d[1]);
    } else if (e.key === "Escape") setSelected(null);
  }

  return (
    <div className="stack">
      <div className="row-between">
        <p className="muted" style={{ margin: 0, maxWidth: 640 }}>
          Drag tables to match your room in either view, or in 2D select one and click an empty spot (arrow keys work too). Dropping on another table swaps them.
          Diners see this layout when they choose a table.
        </p>
        <div className="row-tight">
          <FloorViewToggle
            view={view}
            can3D={can3D}
            onChange={(v) => {
              setFellBack(false);
              setView(v);
            }}
          />
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRows((r) => Math.max(Math.max(...pos.map((p) => p.y + 1), 1), r - 1))}>
            <Icon name="minus" /> Row
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRows((r) => Math.min(MAX_FLOOR_ROWS, r + 1))} disabled={rows >= MAX_FLOOR_ROWS}>
            <Icon name="plus" /> Row
          </button>
        </div>
      </div>

      {fellBack ? (
        <div className="alert alert-info" role="status">
          <Icon name="info" />
          <div>The 3D view could not start on this device, so the 2D editor is shown. Your layout is unchanged.</div>
        </div>
      ) : null}

      {view === "3d" ? (
        <Floor3DView
          tables={tables3D}
          cols={FLOOR_COLS}
          rows={rows}
          mode="edit"
          interior={interior}
          selectedId={selected}
          selectColor={SELECT_3D}
          onSelect={setSelected}
          onMove={moveTo}
          label="3D floor plan editor"
          onFail={() => {
            setFellBack(true);
            setView("2d");
          }}
        />
      ) : (
        <RoomUnderlay doc={interior} rows={rows} showGridArea>
        <div
          className="floor editing in-room"
          style={{ gridTemplateColumns: `repeat(${FLOOR_COLS}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}
          aria-label="Floor plan editor"
        >
          {Array.from({ length: rows * FLOOR_COLS }, (_, i) => {
            const x = i % FLOOR_COLS;
            const y = Math.floor(i / FLOOR_COLS);
            const id = byCell.get(`${x},${y}`);
            if (id) {
              const t = info.get(id)!;
              const p = pos.find((q) => q.id === id)!;
              const state = !t.active ? "off" : live[id] === "occupied" ? "booked" : live[id] === "soon" ? "soon" : "free";
              return (
                <button
                  key={id}
                  type="button"
                  className={`tbl ${state} ${resolveShape({ capacity: t.capacity, shape: p.shape }) === "round" ? "round" : ""}`}
                  style={{ gridColumn: x + 1, gridRow: y + 1, cursor: "grab", outline: selected === id ? "3px solid var(--ember)" : undefined, outlineOffset: 2 }}
                  aria-pressed={selected === id}
                  aria-label={`Table ${t.label}, ${t.capacity} seats, ${p.zone}, column ${x + 1} row ${y + 1}${!t.active ? ", out of service" : live[id] === "occupied" ? ", occupied now" : live[id] === "soon" ? ", reserved within 2 hours" : ", available"}. Use arrow keys to move.`}
                  draggable
                  onDragStart={(e) => {
                    setDragging(id);
                    e.dataTransfer.setData("text/plain", id);
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onDragEnd={() => setDragging(null)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const from = e.dataTransfer.getData("text/plain");
                    if (from && from !== id) moveTo(from, x, y);
                    setDragging(null);
                  }}
                  onClick={() => setSelected(selected === id ? null : id)}
                  onKeyDown={(e) => onKey(e, id)}
                >
                  <strong>{t.label}</strong>
                  <small>
                    {t.capacity} seats{!t.active ? " · off" : live[id] === "soon" ? " · reserved" : live[id] === "occupied" ? " · seated" : ""}
                  </small>
                </button>
              );
            }
            return (
              <div
                key={`c${i}`}
                className="floor-cell"
                style={{ gridColumn: x + 1, gridRow: y + 1, outline: dragging ? "1px dashed var(--line-strong)" : undefined, cursor: selected ? "pointer" : "default" }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const from = e.dataTransfer.getData("text/plain");
                  if (from) moveTo(from, x, y);
                  setDragging(null);
                }}
                onClick={() => {
                  if (selected) moveTo(selected, x, y);
                }}
                aria-hidden
              />
            );
          })}
        </div>
        </RoomUnderlay>
      )}

      <div className="row-between">
        <div className="floor-legend">
          <span>
            <i style={{ background: "var(--st-available, #52734d)" }} /> Available
          </span>
          <span>
            <i style={{ background: "var(--st-reserved, #3b5b8c)" }} /> Reserved (next 2 h)
          </span>
          <span>
            <i style={{ background: "var(--st-occupied, #b8741a)" }} /> Occupied
          </span>
          <span>
            <i style={{ background: "var(--st-inactive, #a08f82)" }} /> Out of service
          </span>
        </div>
        <form action={saveFloorLayoutAction} className="row">
          <input type="hidden" name="layout" value={JSON.stringify(pos)} />
          {dirty ? (
            <button type="button" className="btn btn-ghost" onClick={() => setPos(initial)}>
              Reset
            </button>
          ) : null}
          <SaveButton dirty={dirty} />
        </form>
      </div>

      {sel ? (
        <div className="card-flat row">
          <strong>Table {info.get(sel.id)?.label}</strong>
          <label htmlFor="zone-edit" className="muted" style={{ margin: 0 }}>
            Area
          </label>
          <input
            id="zone-edit"
            list="zone-options"
            value={sel.zone}
            maxLength={30}
            onChange={(e) => setPos((cur) => cur.map((p) => (p.id === sel.id ? { ...p, zone: e.target.value } : p)))}
            style={{ width: 200 }}
          />
          <label htmlFor="shape-edit" className="muted" style={{ margin: 0 }}>
            Shape
          </label>
          <select
            id="shape-edit"
            value={sel.shape}
            onChange={(e) => {
              const v = e.target.value;
              if (isShapeSetting(v)) setPos((cur) => cur.map((p) => (p.id === sel.id ? { ...p, shape: v } : p)));
            }}
            style={{ width: 170 }}
          >
            {TABLE_SHAPES.map((sh) => (
              <option key={sh} value={sh}>
                {sh === "auto" ? `${SHAPE_LABEL.auto} (${SHAPE_LABEL[resolveShape({ capacity: info.get(sel.id)?.capacity ?? 4 })].toLowerCase()})` : SHAPE_LABEL[sh]}
              </option>
            ))}
          </select>
          <fieldset className="feat-picks">
            <legend className="muted">Seating</legend>
            {SEAT_FEATURES.map((f) => (
              <label key={f} className="check">
                <input
                  type="checkbox"
                  checked={sel.features.includes(f)}
                  onChange={(e) =>
                    setPos((cur) => cur.map((p) => (p.id === sel.id ? { ...p, features: e.target.checked ? [...p.features, f] : p.features.filter((x) => x !== f) } : p)))
                  }
                />{" "}
                {SEAT_FEATURE_LABEL[f]}
              </label>
            ))}
          </fieldset>
          <datalist id="zone-options">
            {zones.map((z) => (
              <option key={z} value={z} />
            ))}
          </datalist>
          <small>
            Column {sel.x + 1}, row {sel.y + 1}. Changes are saved with the floor plan.
          </small>
        </div>
      ) : null}
    </div>
  );
}
