"use client";

// Interior designer: one interior document edited through a 2D plan or the 3D view (same state, so
// both always agree), with undo/redo, a properties panel, draft saving and publishing to diners.

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { discardInteriorDraft, publishInterior, saveInteriorDraft } from "@/app/actions/interior";
import { FLOOR_COLS, layoutTables, resolveShape, type FloorTable } from "@/lib/logic/floor";
import { effectiveRoom, freeSpotOn, nearestWallTo, normalizeOpenings } from "@/lib/interior/geometry";
import { INTERIOR_CATALOG, OBJECT_TYPES, SEAT_FEATURE_LABEL, catalog, isWallType, parseFeatures, type ObjectType } from "@/lib/interior/catalog";
import type { InteriorDoc, InteriorObject, RoomSettings } from "@/lib/interior/schema";
import { Icon } from "../Icon";
import { Floor3DView, FloorViewToggle, useFloorView } from "../floor3d/FloorViews";
import type { Floor3DTable } from "../floor3d/Floor3D";
import { Plan2DEditor } from "./Plan2DEditor";
import { ObjectProperties, RoomProperties } from "./PropertiesPanel";

const HISTORY_LIMIT = 100;
const MERGE_MS = 900;

interface History {
  past: InteriorDoc[];
  present: InteriorDoc;
  future: InteriorDoc[];
  mergeKey: string | null;
  mergeAt: number;
}

const newId = (type: string) => `${type}-${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-3)}`;
const FURNITURE: ObjectType[] = OBJECT_TYPES.filter((t) => catalog(t).group === "furniture");
const DECOR: ObjectType[] = OBJECT_TYPES.filter((t) => catalog(t).group === "decor" || catalog(t).group === "lighting");

function AddMenu({ label, icon, types, onAdd }: { label: string; icon: string; types: ObjectType[]; onAdd: (t: ObjectType) => void }) {
  const ref = useRef<HTMLDetailsElement>(null);
  return (
    <details className="id-menu" ref={ref}>
      <summary className="id-btn">
        <Icon name={icon} /> {label} <span aria-hidden>▾</span>
      </summary>
      <div className="id-menu-list" role="menu">
        {types.map((t) => (
          <button
            key={t}
            type="button"
            role="menuitem"
            onClick={() => {
              onAdd(t);
              if (ref.current) ref.current.open = false;
            }}
          >
            {catalog(t).label}
            <small>{catalog(t).group === "lighting" ? "Lighting" : ""}</small>
          </button>
        ))}
      </div>
    </details>
  );
}

export function InteriorDesigner({
  initial,
  publishedJson,
  savedJson,
  tables,
}: {
  initial: InteriorDoc;
  /** Normalised JSON of the published interior (null if never published). */
  publishedJson: string | null;
  /** Normalised JSON of the saved draft (null if nothing saved yet). */
  savedJson: string | null;
  tables: FloorTable[];
}) {
  const [hist, setHist] = useState<History>({ past: [], present: initial, future: [], mergeKey: null, mergeAt: 0 });
  const doc = hist.present;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panel, setPanel] = useState<"object" | "room">("room");
  const [preview, setPreview] = useState(false);
  const [mode3D, setMode3D] = useState<"translate" | "rotate">("translate");
  const { view, setView, can3D } = useFloorView();
  const [fellBack, setFellBack] = useState(false);
  const [saved, setSaved] = useState(savedJson);
  const [published, setPublished] = useState(publishedJson);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const [action, setAction] = useState<"save" | "publish" | null>(null); // which button shows the spinner while pending

  const { placed, rows: usedRows } = useMemo(() => layoutTables(tables), [tables]);
  const rows = Math.max(4, usedRows + 1);
  const json = useMemo(() => JSON.stringify(doc), [doc]);
  // A never-saved starter room only counts as changed once it has been edited.
  const dirty = saved === null ? hist.past.length > 0 : json !== saved;
  const unpublished = (saved ?? json) !== published;
  const selected = selectedId ? doc.objects.find((o) => o.id === selectedId) ?? null : null;
  const { width, depth } = effectiveRoom(doc.room, rows);

  /** Applies an edit; consecutive edits with the same merge key (typing, dragging) form one undo step. */
  const apply = useCallback((fn: (d: InteriorDoc) => InteriorDoc, mergeKey: string | null = null) => {
    setHist((h) => {
      const next = normalizeOpenings(fn(h.present));
      const now = Date.now();
      const merge = mergeKey !== null && mergeKey === h.mergeKey && now - h.mergeAt < MERGE_MS;
      return {
        past: merge ? h.past : [...h.past, h.present].slice(-HISTORY_LIMIT),
        present: next,
        future: [],
        mergeKey,
        mergeAt: now,
      };
    });
  }, []);
  const undo = useCallback(() => setHist((h) => (h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future], mergeKey: null, mergeAt: 0 } : h)), []);
  const redo = useCallback(() => setHist((h) => (h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1), mergeKey: null, mergeAt: 0 } : h)), []);
  const endMerge = useCallback(() => setHist((h) => ({ ...h, mergeKey: null })), []);

  const patchObject = useCallback(
    (id: string, patch: Partial<InteriorObject>, key: string | null = null) => apply((d) => ({ ...d, objects: d.objects.map((o) => (o.id === id ? { ...o, ...patch } : o)) }), key),
    [apply],
  );
  const select = useCallback((id: string | null) => {
    setSelectedId(id);
    setPanel(id ? "object" : "room");
  }, []);

  function add(type: ObjectType) {
    const c = INTERIOR_CATALOG[type];
    const base: InteriorObject = { id: newId(type), type, x: width / 2, z: depth / 2, rot: 0, w: c.size.w, d: c.size.d, h: c.size.h, color: c.color };
    if ("material" in c && c.material) base.material = c.material;
    if ("variants" in c && c.variants) base.variant = type === "window" ? doc.room.windowStyle : c.variants[0].id;
    if (c.group === "opening") {
      // Prefer the selected wall, then the wall nearest the middle of the room with room to spare.
      const walls = doc.objects.filter((o) => isWallType(o.type));
      const candidates = [selected && isWallType(selected.type) ? selected : null, nearestWallTo(doc.objects, width / 2, depth / 2)?.wall, ...walls].filter(Boolean) as InteriorObject[];
      let host: InteriorObject | null = null;
      let offset = 0;
      for (const w of candidates) {
        const spot = freeSpotOn(doc.objects, w, base.w);
        if (spot != null) {
          host = w;
          offset = spot;
          break;
        }
      }
      if (!host) {
        setMsg({ ok: false, text: walls.length ? "No wall has free space for that. Lengthen a wall or move an opening." : "Add a wall first: windows and doors sit in walls." });
        return;
      }
      base.wallId = host.id;
      base.offset = offset;
      if (type === "window") {
        base.sill = doc.room.windowStyle === "floor" ? 0.1 : 0.9;
        base.h = doc.room.windowStyle === "floor" ? Math.min(host.h - 0.3, 2.8) : c.size.h;
      } else base.sill = 0;
    } else {
      // stagger new objects so repeated adds do not stack exactly
      const n = doc.objects.filter((o) => o.type === type).length % 6;
      base.x = Math.min(width - 0.5, width / 2 + n * 0.6);
      base.z = Math.min(depth - 0.5, depth / 2 + n * 0.6);
      if (type === "wall") base.h = doc.room.wallHeight;
      if (type === "wall") base.color = doc.room.wallColor;
    }
    apply((d) => ({ ...d, objects: [...d.objects, base] }));
    select(base.id);
    setMsg(null);
  }

  function remove(id: string) {
    apply((d) => ({ ...d, objects: d.objects.filter((o) => o.id !== id && o.wallId !== id) }));
    select(null);
  }

  function duplicate(o: InteriorObject) {
    const copy: InteriorObject = catalog(o.type).opening ? { ...o, id: newId(o.type), offset: (o.offset ?? 0) + o.w + 0.3 } : { ...o, id: newId(o.type), x: o.x + 0.5, z: o.z + 0.5 };
    apply((d) => ({ ...d, objects: [...d.objects, copy] }));
    select(copy.id);
  }

  function fitWalls() {
    const W = width;
    const D = depth;
    const spec: Record<string, Pick<InteriorObject, "x" | "z" | "w" | "rot">> = {
      "wall-back": { x: W / 2, z: 0, w: W, rot: 0 },
      "wall-front": { x: W / 2, z: D, w: W, rot: 0 },
      "wall-left": { x: 0, z: D / 2, w: D, rot: 90 },
      "wall-right": { x: W, z: D / 2, w: D, rot: 90 },
    };
    apply((d) => {
      const have = new Set(d.objects.map((o) => o.id));
      const objects = d.objects.map((o) => (spec[o.id] ? { ...o, ...spec[o.id], h: d.room.wallHeight } : o));
      for (const [id, s] of Object.entries(spec))
        if (!have.has(id)) objects.push({ id, type: "wall", ...s, d: 0.2, h: d.room.wallHeight, color: d.room.wallColor, material: "plaster" });
      return { ...d, room: { ...d.room, width: W, depth: D }, objects };
    });
  }

  // keyboard: undo/redo always; nudge/rotate/delete for the selection (not while typing in a field)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el.closest("input, select, textarea, [contenteditable]");
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") {
        if (typing) return;
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && e.key.toLowerCase() === "y") {
        if (typing) return;
        e.preventDefault();
        redo();
        return;
      }
      if (typing || !selected || preview) return;
      const step = e.shiftKey ? 0.5 : 0.1;
      const opening = catalog(selected.type).opening;
      const nudge: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (nudge[e.key]) {
        e.preventDefault();
        if (opening) patchObject(selected.id, { offset: (selected.offset ?? 0) + (nudge[e.key][0] || nudge[e.key][1]) }, `nudge-${selected.id}`);
        else patchObject(selected.id, { x: selected.x + nudge[e.key][0], z: selected.z + nudge[e.key][1] }, `nudge-${selected.id}`);
      } else if ((e.key === "r" || e.key === "R") && !opening) {
        e.preventDefault();
        patchObject(selected.id, { rot: ((selected.rot + (e.shiftKey ? -15 : 15) + 540) % 360) - 180 }, `rot-${selected.id}`);
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        remove(selected.id);
      } else if (e.key === "Escape") select(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // warn before leaving with unsaved changes
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  function save() {
    setAction("save");
    startTransition(async () => {
      const r = await saveInteriorDraft(doc);
      if (r.ok) {
        setSaved(json);
        setMsg({ ok: true, text: r.message });
      } else setMsg({ ok: false, text: r.error });
    });
  }
  function publish() {
    setAction("publish");
    startTransition(async () => {
      const r = await publishInterior(doc);
      if (r.ok) {
        setSaved(json);
        setPublished(json);
        setMsg({ ok: true, text: r.message });
      } else setMsg({ ok: false, text: r.error });
    });
  }
  function discard() {
    if (!confirm(published ? "Discard all unpublished changes and go back to the published interior?" : "Discard the saved draft and start again from the starter room?")) return;
    setAction(null);
    startTransition(async () => {
      const r = await discardInteriorDraft();
      if (r.ok) window.location.reload();
      else setMsg({ ok: false, text: r.error });
    });
  }

  const tables3D: Floor3DTable[] = placed.map((t) => ({
    id: t.id,
    label: t.label,
    capacity: t.capacity,
    x: t.x,
    y: t.y,
    shape: resolveShape(t),
    color: t.active ? "#4cc38a" : "#8f897f",
    status: t.active ? "Available" : "Out of service",
    zone: t.zone,
    features: parseFeatures(t.features).map((f) => SEAT_FEATURE_LABEL[f]),
    disabled: !t.active,
  }));

  const status = dirty ? { cls: "is-dirty", text: "Unsaved changes" } : !saved ? { cls: "", text: "Starter room · not saved" } : unpublished ? { cls: "is-draft", text: "Draft saved · not published" } : { cls: "is-live", text: "Published" };

  return (
    <div className="idz">
      <div className="id-toolbar" role="toolbar" aria-label="Interior tools">
        <div className="id-group">
          <button type="button" className="id-btn" onClick={() => add("wall")} disabled={preview}>
            <Icon name="plus" /> Add Wall
          </button>
          <button type="button" className="id-btn" onClick={() => add("window")} disabled={preview}>
            <Icon name="plus" /> Add Window
          </button>
          <button type="button" className="id-btn" onClick={() => add("door")} disabled={preview}>
            <Icon name="plus" /> Add Door
          </button>
          <AddMenu label="Add Furniture" icon="table" types={FURNITURE} onAdd={add} />
          <AddMenu label="Add Decoration" icon="star" types={DECOR} onAdd={add} />
          <button type="button" className="id-btn" aria-pressed={panel === "room" && !selected} onClick={() => select(null)} disabled={preview}>
            Room Settings
          </button>
        </div>
        <div className="id-group">
          <button type="button" className="id-btn" onClick={undo} disabled={!hist.past.length || preview} title="Undo (Ctrl+Z)" aria-label="Undo">
            ↶ Undo
          </button>
          <button type="button" className="id-btn" onClick={redo} disabled={!hist.future.length || preview} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">
            ↷ Redo
          </button>
          <button type="button" className="id-btn" aria-pressed={preview} onClick={() => setPreview((p) => !p)}>
            {preview ? "Exit preview" : "Preview"}
          </button>
          <button type="button" className="id-btn id-primary" onClick={save} disabled={pending || (!dirty && saved !== null)} aria-busy={(pending && action === "save") || undefined}>
            <Icon name="check" /> {pending && action === "save" ? "Saving…" : "Save Layout"}
          </button>
          <button type="button" className="id-btn id-accent" onClick={publish} disabled={pending || (!dirty && !unpublished)} aria-busy={(pending && action === "publish") || undefined} title="Save and show this interior to diners">
            {pending && action === "publish" ? "Publishing…" : "Publish"}
          </button>
        </div>
      </div>

      <div className="id-statusbar">
        <span className={`id-status ${status.cls}`} role="status">
          <span className="status-dot" aria-hidden /> {status.text}
        </span>
        {msg ? <span className={msg.ok ? "id-msg ok" : "id-msg err"}>{msg.text}</span> : null}
        <span className="grow" />
        {saved && unpublished && !dirty ? (
          <button type="button" className="link-btn" onClick={discard} disabled={pending}>
            Discard draft
          </button>
        ) : null}
        <FloorViewToggle
          view={view}
          can3D={can3D}
          onChange={(v) => {
            setFellBack(false);
            setView(v);
          }}
        />
      </div>

      {fellBack ? (
        <div className="alert alert-info" role="status">
          <Icon name="info" />
          <div>The 3D view could not start on this device, so the 2D plan is shown. Your design is unchanged.</div>
        </div>
      ) : null}

      <div className={`id-work${preview ? " is-preview" : ""}`}>
        <div className="id-canvas">
          {preview ? (
            <div className="id-preview-note">
              <Icon name="info" /> Preview: this is how diners will see your restaurant after you publish. Editing is paused.
            </div>
          ) : null}
          {view === "3d" ? (
            <>
              {!preview ? (
                <div className="id-gizmo" role="radiogroup" aria-label="3D tool">
                  <button type="button" role="radio" aria-checked={mode3D === "translate"} onClick={() => setMode3D("translate")}>
                    Move
                  </button>
                  <button type="button" role="radio" aria-checked={mode3D === "rotate"} onClick={() => setMode3D("rotate")}>
                    Rotate
                  </button>
                </div>
              ) : null}
              <Floor3DView
                tables={tables3D}
                cols={FLOOR_COLS}
                rows={rows}
                interior={doc}
                mode={preview ? "view" : "interior"}
                selectedId={null}
                selectColor="#4a7fe8"
                onSelect={() => {}}
                selectedObjectId={preview ? null : selectedId}
                onSelectObject={select}
                onChangeObject={(id, patch) => patchObject(id, patch)}
                transformMode={mode3D}
                label={preview ? "Diner preview of the restaurant interior" : "3D interior editor"}
                onFail={() => {
                  setFellBack(true);
                  setView("2d");
                }}
              />
            </>
          ) : (
            <Plan2DEditor
              doc={doc}
              rows={rows}
              tables={placed}
              selectedId={preview ? null : selectedId}
              onSelect={preview ? () => {} : select}
              onChange={(id, patch, key) => !preview && patchObject(id, patch, key)}
              onCommit={endMerge}
            />
          )}
        </div>

        {!preview ? (
          <aside className="id-panel" aria-label={selected ? "Object properties" : "Room settings"}>
            {selected && panel === "object" ? (
              <ObjectProperties doc={doc} o={selected} onChange={(patch, key) => patchObject(selected.id, patch, key)} onDuplicate={() => duplicate(selected)} onDelete={() => remove(selected.id)} />
            ) : (
              <RoomProperties
                room={doc.room}
                onChange={(patch: Partial<RoomSettings>, key) => apply((d) => ({ ...d, room: { ...d.room, ...patch } }), key)}
                onApplyWallColour={() => apply((d) => ({ ...d, objects: d.objects.map((o) => (o.type === "wall" ? { ...o, color: d.room.wallColor } : o)) }))}
                onApplyWindowStyle={() => apply((d) => ({ ...d, objects: d.objects.map((o) => (o.type === "window" ? { ...o, variant: d.room.windowStyle } : o)) }))}
                onFitWalls={fitWalls}
              />
            )}
            <p className="id-foot muted">
              Tables are arranged on <Link href="/partner/tables">Floor &amp; Tables</Link>, where you can also mark window, booth or garden seats. {doc.objects.length} objects.
            </p>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
