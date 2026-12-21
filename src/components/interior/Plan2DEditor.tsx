"use client";

// Editable top-down plan for the interior designer: drag objects to move them, drag a wall's end
// handles to resize/rotate it, and slide windows/doors along their wall. Tables are shown read-only.

import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CELL } from "@/lib/logic/floor3d";
import { resolveShape, type Placed } from "@/lib/logic/floor";
import { cellCenter, clampOpening, projectOnWall, wallEnds, wallFromEnds } from "@/lib/interior/geometry";
import { catalog, isWallType } from "@/lib/interior/catalog";
import type { InteriorDoc, InteriorObject } from "@/lib/interior/schema";
import { RoomPlanSVG } from "./RoomPlan2D";

const snap = (v: number, step = 0.05) => Math.round(v / step) * step;

type Drag =
  | { kind: "move"; id: string; dx: number; dz: number }
  | { kind: "slide"; id: string; wallId: string; grab: number }
  | { kind: "end"; id: string; which: 0 | 1 };

export function Plan2DEditor({
  doc,
  rows,
  tables,
  selectedId,
  onSelect,
  onChange,
  onCommit,
}: {
  doc: InteriorDoc;
  rows: number;
  tables: Placed[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** Live update while dragging (merged into one undo step). */
  onChange: (id: string, patch: Partial<InteriorObject>, mergeKey: string) => void;
  onCommit: () => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const byId = new Map(doc.objects.map((o) => [o.id, o]));
  const selected = selectedId ? byId.get(selectedId) : undefined;

  function toPlan(e: { clientX: number; clientY: number }): [number, number] | null {
    const el = svg.current;
    const m = el?.getScreenCTM();
    if (!el || !m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return [p.x, p.y];
  }

  function start(o: InteriorObject, e: ReactPointerEvent<SVGElement>) {
    e.stopPropagation();
    onSelect(o.id);
    const p = toPlan(e);
    if (!p) return;
    if (catalog(o.type).opening && o.wallId) {
      const wall = byId.get(o.wallId);
      if (!wall) return;
      setDrag({ kind: "slide", id: o.id, wallId: wall.id, grab: projectOnWall(wall, p[0], p[1]).offset - (o.offset ?? 0) });
    } else {
      setDrag({ kind: "move", id: o.id, dx: p[0] - o.x, dz: p[1] - o.z });
    }
  }

  function move(e: ReactPointerEvent<SVGSVGElement>) {
    if (!drag) return;
    const p = toPlan(e);
    if (!p) return;
    const o = byId.get(drag.id);
    if (!o) return;
    const key = `drag-${drag.kind}-${drag.id}`;
    if (drag.kind === "move") {
      onChange(o.id, { x: snap(p[0] - drag.dx), z: snap(p[1] - drag.dz) }, key);
    } else if (drag.kind === "slide") {
      const wall = byId.get(drag.wallId);
      if (!wall) return;
      const want = projectOnWall(wall, p[0], p[1]).offset - drag.grab;
      onChange(o.id, { offset: snap(clampOpening(wall.w, want, o.w).offset) }, key);
    } else {
      const ends = wallEnds(o);
      const next: [number, number] = [snap(p[0], 0.1), snap(p[1], 0.1)];
      // hold the wall straight when it is within 4° of horizontal/vertical
      const other = ends[drag.which === 0 ? 1 : 0];
      const ang = (Math.atan2(next[1] - other[1], next[0] - other[0]) * 180) / Math.PI;
      const near = Math.round(ang / 90) * 90;
      if (Math.abs(ang - near) < 4) {
        if (near % 180 === 0) next[1] = other[1];
        else next[0] = other[0];
      }
      const w = drag.which === 0 ? wallFromEnds(next, other) : wallFromEnds(other, next);
      onChange(o.id, { x: w.x, z: w.z, w: w.w, rot: Math.round(w.rot * 10) / 10 }, key);
    }
  }

  function end() {
    if (drag) onCommit();
    setDrag(null);
  }

  const handles =
    selected && isWallType(selected.type)
      ? wallEnds(selected).map(([x, z], i) => (
          <circle
            key={i}
            cx={x}
            cy={z}
            r={0.22}
            className="rp-handle"
            onPointerDown={(e) => {
              e.stopPropagation();
              setDrag({ kind: "end", id: selected.id, which: i as 0 | 1 });
            }}
          >
            <title>Drag to resize or rotate the wall</title>
          </circle>
        ))
      : null;

  const tableMarks = tables.map((t) => {
    const [cx, cz] = cellCenter(doc.room, t.x, t.y);
    const shape = resolveShape(t);
    const s = CELL * 0.42;
    return (
      <g key={t.id} className="rp-table" pointerEvents="none">
        {shape === "round" ? <circle cx={cx} cy={cz} r={s * 0.75} /> : <rect x={cx - (shape === "rect" ? s : s * 0.75)} y={cz - s * 0.6} width={(shape === "rect" ? s : s * 0.75) * 2} height={s * 1.2} rx={0.15} />}
        <text x={cx} y={cz + 0.14} textAnchor="middle" fontSize={0.42}>
          {t.label}
        </text>
      </g>
    );
  });

  return (
    <div
      className="plan2d"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget || (e.target as Element).tagName === "svg" || (e.target as Element).tagName === "rect") onSelect(null);
      }}
    >
      <RoomPlanSVG
        svgRef={svg}
        doc={doc}
        rows={rows}
        showGridArea
        selectedId={selectedId}
        onObjectPointerDown={start}
        overlay={
          <>
            {tableMarks}
            {handles}
          </>
        }
        label="Interior plan editor"
      />
      {/* capture moves for the whole drag, even past the edge of an object */}
      {drag ? <div className="plan2d-capture" onPointerMove={(e) => move(e as unknown as ReactPointerEvent<SVGSVGElement>)} onPointerUp={end} onPointerCancel={end} /> : null}
    </div>
  );
}
