"use client";

// Properties of the selected interior object, or the room settings when nothing is selected.

import { useId } from "react";
import { FLOOR_LABEL, FLOOR_MATERIALS, INTERIOR_STYLES, STYLE_LABEL, WINDOW_LABEL, WINDOW_STYLES, catalog, isWallType } from "@/lib/interior/catalog";
import type { InteriorDoc, InteriorObject, RoomSettings } from "@/lib/interior/schema";

const r2 = (v: number) => Math.round(v * 100) / 100;

function Num({
  label,
  value,
  onChange,
  step = 0.1,
  min,
  max,
  unit = "m",
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  unit?: string;
}) {
  const id = useId();
  return (
    <div className="ip-field">
      <label htmlFor={id}>
        {label} <small>{unit}</small>
      </label>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        step={step}
        min={min}
        max={max}
        value={r2(value)}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (e.target.value !== "" && Number.isFinite(v)) onChange(min != null || max != null ? Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v)) : v);
        }}
      />
    </div>
  );
}

function Pick<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  const id = useId();
  return (
    <div className="ip-field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function Colour({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="ip-field">
      <label htmlFor={id}>{label}</label>
      <span className="ip-colour">
        <input id={id} type="color" value={value} onChange={(e) => onChange(e.target.value)} />
        <code>{value}</code>
      </span>
    </div>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function ObjectProperties({
  doc,
  o,
  onChange,
  onDuplicate,
  onDelete,
}: {
  doc: InteriorDoc;
  o: InteriorObject;
  onChange: (patch: Partial<InteriorObject>, key: string) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const c = catalog(o.type);
  const set = (field: keyof InteriorObject) => (v: number | string) => onChange({ [field]: v } as Partial<InteriorObject>, `field-${o.id}-${String(field)}`);
  const walls = doc.objects.filter((w) => isWallType(w.type));
  const wall = o.wallId ? walls.find((w) => w.id === o.wallId) : undefined;
  const isOpening = !!c.opening;

  return (
    <div className="ip-body">
      <div className="ip-title">
        <strong>{o.label || c.label}</strong>
        <small>{c.group === "opening" ? "In a wall" : cap(c.group)}</small>
      </div>
      <div className="ip-field">
        <label htmlFor={`lbl-${o.id}`}>Name (optional)</label>
        <input id={`lbl-${o.id}`} type="text" maxLength={40} value={o.label ?? ""} placeholder={c.label} onChange={(e) => onChange({ label: e.target.value || undefined }, `field-${o.id}-label`)} />
      </div>

      {isOpening ? (
        <>
          <Pick
            label="Wall"
            value={o.wallId ?? ""}
            options={walls.map((w, i) => ({ id: w.id, label: w.label || `${catalog(w.type).label} ${i + 1} (${r2(w.w)} m)` }))}
            onChange={(v) => onChange({ wallId: v, offset: 0 }, `wall-${o.id}`)}
          />
          <div className="ip-grid">
            <Num label="Along wall" value={o.offset ?? 0} onChange={set("offset")} min={wall ? -wall.w / 2 : -40} max={wall ? wall.w / 2 : 40} />
            <Num label="Width" value={o.w} onChange={set("w")} min={0.3} max={wall?.w ?? 20} />
            <Num label="Height" value={o.h} onChange={set("h")} min={0.3} max={wall?.h ?? 6} />
            <Num label={o.type === "door" ? "Threshold" : "Sill height"} value={o.sill ?? 0} onChange={set("sill")} min={0} max={4} />
          </div>
        </>
      ) : (
        <div className="ip-grid">
          <Num label="Position X" value={o.x} onChange={set("x")} min={-5} max={90} />
          <Num label="Position Z" value={o.z} onChange={set("z")} min={-5} max={90} />
          <Num label={isWallType(o.type) ? "Length" : "Width"} value={o.w} onChange={set("w")} min={0.05} max={80} />
          <Num label={isWallType(o.type) ? "Thickness" : "Depth"} value={o.d} onChange={set("d")} min={0.02} max={20} step={0.05} />
          <Num label="Height" value={o.h} onChange={set("h")} min={0.02} max={8} />
          <Num label="Rotation" value={o.rot} onChange={set("rot")} min={-360} max={360} step={15} unit="°" />
        </div>
      )}

      {c.variants ? <Pick label="Style" value={o.variant ?? c.variants[0].id} options={[...c.variants]} onChange={set("variant")} /> : null}
      {c.materials ? <Pick label="Material" value={o.material ?? c.materials[0]} options={c.materials.map((m) => ({ id: m, label: cap(m) }))} onChange={set("material")} /> : null}
      <Colour label={o.type === "window" ? "Frame colour" : "Colour"} value={o.color ?? c.color} onChange={set("color")} />

      <div className="ip-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onDuplicate}>
          Duplicate
        </button>
        <button type="button" className="btn btn-ghost btn-sm ip-danger" onClick={onDelete}>
          Delete
        </button>
      </div>
      <small className="muted">
        {isOpening ? "Drag it along its wall in the 2D plan." : isWallType(o.type) ? "In 2D, drag the round handles to resize or rotate. Arrow keys nudge, R rotates." : "Drag to move. Arrow keys nudge (Shift for 0.5 m), R rotates 15°."}
      </small>
    </div>
  );
}

export function RoomProperties({
  room,
  onChange,
  onApplyWallColour,
  onApplyWindowStyle,
  onFitWalls,
}: {
  room: RoomSettings;
  onFitWalls: () => void;
  onChange: (patch: Partial<RoomSettings>, key: string) => void;
  onApplyWallColour: () => void;
  onApplyWindowStyle: () => void;
}) {
  const set = (field: keyof RoomSettings) => (v: number | string) => onChange({ [field]: v } as Partial<RoomSettings>, `room-${String(field)}`);
  return (
    <div className="ip-body">
      <div className="ip-title">
        <strong>Room settings</strong>
        <small>Size, finishes and where the table area sits</small>
      </div>
      <div className="ip-grid">
        <Num label="Room width" value={room.width} onChange={set("width")} min={6} max={80} step={0.5} />
        <Num label="Room depth" value={room.depth} onChange={set("depth")} min={6} max={80} step={0.5} />
        <Num label="Wall height" value={room.wallHeight} onChange={set("wallHeight")} min={2.4} max={6} />
        <Num label="Table area X" value={room.gridX} onChange={set("gridX")} min={0} max={60} step={0.5} />
        <Num label="Table area Z" value={room.gridZ} onChange={set("gridZ")} min={0} max={60} step={0.5} />
      </div>
      <Pick label="Theme" value={room.style ?? "classic"} options={INTERIOR_STYLES.map((t) => ({ id: t, label: STYLE_LABEL[t] }))} onChange={set("style")} />
      <Pick label="Floor" value={room.floor} options={FLOOR_MATERIALS.map((f) => ({ id: f, label: FLOOR_LABEL[f] }))} onChange={set("floor")} />
      <Colour label="Wall colour" value={room.wallColor} onChange={set("wallColor")} />
      <button type="button" className="btn btn-ghost btn-sm" onClick={onApplyWallColour}>
        Apply wall colour to all walls
      </button>
      <Pick label="Window style" value={room.windowStyle} options={WINDOW_STYLES.map((w) => ({ id: w, label: WINDOW_LABEL[w] }))} onChange={set("windowStyle")} />
      <button type="button" className="btn btn-ghost btn-sm" onClick={onApplyWindowStyle}>
        Apply style to all windows
      </button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={onFitWalls}>
        Fit outer walls to room size
      </button>
      <small className="muted">The room never shrinks smaller than your table area. After changing the size, fit the outer walls (windows and doors stay on them).</small>
    </div>
  );
}
