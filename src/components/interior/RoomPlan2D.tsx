"use client";

// Top-down SVG of a restaurant interior, drawn to scale in metres (1 SVG unit = 1 m). Used as the
// underlay behind the existing 2D table grids, and as the canvas of the designer's 2D editor.

import type { PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { CELL } from "@/lib/logic/floor3d";
import { FLOOR_COLS } from "@/lib/logic/floor";
import { effectiveRoom } from "@/lib/interior/geometry";
import { catalog, isWallType, type FloorMaterial } from "@/lib/interior/catalog";
import type { InteriorDoc, InteriorObject } from "@/lib/interior/schema";

const FLOOR_FILL: Record<FloorMaterial, string> = {
  oak: "#5c3f27",
  walnut: "#3b2617",
  herringbone: "#553722",
  marble: "#cfc9bf",
  terrazzo: "#c4bcae",
  concrete: "#6f6c67",
  carpet: "#4e241a",
  redoxide: "#7a2a1e",
  cement: "#c9b79a",
  checker: "#d8d2c6",
};
const LIGHT_FLOORS = new Set<FloorMaterial>(["marble", "terrazzo", "cement", "checker"]);

function FloorPattern({ id, kind }: { id: string; kind: FloorMaterial }) {
  const line = LIGHT_FLOORS.has(kind) ? "rgba(0,0,0,0.12)" : "rgba(0,0,0,0.28)";
  if (kind === "oak" || kind === "walnut")
    return (
      <pattern id={id} width="2.4" height="0.3" patternUnits="userSpaceOnUse">
        <rect width="2.4" height="0.3" fill={FLOOR_FILL[kind]} />
        <path d="M0 0.3H2.4M1.2 0V0.3" stroke={line} strokeWidth="0.02" />
      </pattern>
    );
  if (kind === "herringbone")
    return (
      <pattern id={id} width="0.6" height="0.6" patternUnits="userSpaceOnUse">
        <rect width="0.6" height="0.6" fill={FLOOR_FILL[kind]} />
        <path d="M0 0.6L0.6 0M0 0.3L0.3 0M0.3 0.6L0.6 0.3" stroke={line} strokeWidth="0.02" />
      </pattern>
    );
  if (kind === "checker")
    return (
      <pattern id={id} width="0.8" height="0.8" patternUnits="userSpaceOnUse">
        <rect width="0.8" height="0.8" fill={FLOOR_FILL[kind]} />
        <path d="M0 0H0.4V0.4H0ZM0.4 0.4H0.8V0.8H0.4Z" fill="#2b2622" />
      </pattern>
    );
  if (kind === "marble" || kind === "terrazzo" || kind === "cement" || kind === "redoxide")
    return (
      <pattern id={id} width="0.8" height="0.8" patternUnits="userSpaceOnUse">
        <rect width="0.8" height="0.8" fill={FLOOR_FILL[kind]} />
        <path d="M0 0H0.8V0.8" fill="none" stroke={line} strokeWidth="0.015" />
      </pattern>
    );
  return (
    <pattern id={id} width="1" height="1" patternUnits="userSpaceOnUse">
      <rect width="1" height="1" fill={FLOOR_FILL[kind]} />
    </pattern>
  );
}

const tf = (o: Pick<InteriorObject, "x" | "z" | "rot">) => `translate(${o.x} ${o.z}) rotate(${o.rot})`;

function Opening({ o, wall }: { o: InteriorObject; wall: InteriorObject }) {
  const off = o.offset ?? 0;
  const t = wall.d;
  if (o.type === "window") {
    return (
      <g transform={`${tf(wall)} translate(${off} 0)`} className="rp-window">
        <rect x={-o.w / 2} y={-t / 2 - 0.02} width={o.w} height={t + 0.04} fill="#141210" />
        <rect x={-o.w / 2} y={-t / 2} width={o.w} height={t} fill="rgba(160, 210, 230, 0.35)" stroke="#9fd3e6" strokeWidth="0.03" />
        <line x1={-o.w / 2} x2={o.w / 2} y1={0} y2={0} stroke="#d6f1fb" strokeWidth="0.025" />
        {o.variant === "arched" ? <path d={`M${-o.w / 2} ${t / 2} A ${o.w / 2} ${o.w / 4} 0 0 0 ${o.w / 2} ${t / 2}`} fill="none" stroke="#9fd3e6" strokeWidth="0.02" /> : null}
      </g>
    );
  }
  const leaves = o.variant === "double" ? 2 : 1;
  const lw = o.w / leaves;
  const exit = o.variant === "exit";
  const swing = exit ? -1 : 1; // exits swing outward
  return (
    <g transform={`${tf(wall)} translate(${off} 0)`} className="rp-door">
      <rect x={-o.w / 2} y={-t / 2 - 0.02} width={o.w} height={t + 0.04} fill="#141210" />
      {Array.from({ length: leaves }, (_, i) => {
        const hinge = leaves === 2 ? (i === 0 ? -o.w / 2 : o.w / 2) : -o.w / 2;
        const dir = leaves === 2 && i === 1 ? -1 : 1;
        const tipX = hinge + dir * lw;
        return (
          <g key={i}>
            <line x1={hinge} y1={0} x2={hinge} y2={swing * lw} stroke={exit ? "#5cc792" : "#e5814f"} strokeWidth="0.05" />
            <path d={`M${hinge} ${swing * lw} A ${lw} ${lw} 0 0 ${dir * swing > 0 ? 0 : 1} ${tipX} 0`} fill="none" stroke={exit ? "#5cc792" : "#e5814f"} strokeWidth="0.02" strokeDasharray="0.08 0.06" />
          </g>
        );
      })}
    </g>
  );
}

/** Plan symbol for a free-standing object (local coordinates, centred, unrotated). */
function Symbol({ o }: { o: InteriorObject }) {
  const c = o.color ?? catalog(o.type).color;
  const w = o.w;
  const d = o.d;
  switch (o.type) {
    case "plant":
      return (
        <g>
          <circle r={Math.max(w, d) / 2} fill="#2f5e36" stroke="#5aa265" strokeWidth="0.03" />
          <circle r={Math.max(w, d) / 4} fill="#4a8a54" />
        </g>
      );
    case "vase":
      return <circle r={Math.max(w, d) / 2} fill={c} stroke="rgba(0,0,0,0.4)" strokeWidth="0.02" />;
    case "column":
      return <circle r={Math.max(w, d) / 2} fill={c} stroke="rgba(0,0,0,0.45)" strokeWidth="0.03" />;
    case "pendant":
    case "chandelier":
    case "floorLamp":
    case "wallSconce": {
      const r = Math.max(0.18, Math.max(w, d) / 2);
      return (
        <g>
          <circle r={r} fill="rgba(255, 201, 143, 0.18)" stroke="#ffc98f" strokeWidth="0.03" strokeDasharray={o.type === "pendant" || o.type === "chandelier" ? "0.06 0.05" : undefined} />
          <circle r={0.06} fill="#ffc98f" />
        </g>
      );
    }
    case "art":
      return <rect x={-w / 2} y={-0.04} width={w} height={0.08} fill={c} />;
    case "lantern":
    case "oilLamp": {
      const r = Math.max(0.18, Math.max(w, d) / 2);
      return (
        <g>
          <circle r={r} fill="rgba(255, 201, 143, 0.18)" stroke="#ffc98f" strokeWidth="0.03" />
          <circle r={r * 0.45} fill={c} />
        </g>
      );
    }
    case "aquarium":
      return (
        <g>
          <rect x={-w / 2} y={-d / 2} width={w} height={d} rx={0.04} fill="#1d3644" stroke="#7fc4d8" strokeWidth="0.03" />
          <rect x={-w / 2 + 0.06} y={-d / 2 + 0.06} width={w - 0.12} height={d - 0.12} fill="rgba(127, 196, 216, 0.35)" />
        </g>
      );
    case "oven":
      return (
        <g>
          <path d={`M${-w / 2} ${d / 2} L${-w / 2} 0 A ${w / 2} ${d / 2} 0 0 1 ${w / 2} 0 L${w / 2} ${d / 2} Z`} fill={c} stroke="rgba(0,0,0,0.45)" strokeWidth="0.03" />
          <rect x={-w * 0.2} y={d / 2 - 0.12} width={w * 0.4} height={0.12} fill="#f08a3c" />
        </g>
      );
    case "fishingNet":
      return (
        <g stroke="#a88a5e" strokeWidth="0.04" fill="none">
          <path d={`M${-w / 2} ${-d / 2} L${w / 2} ${d / 2} M${w / 2} ${-d / 2} L${-w / 2} ${d / 2}`} />
          <rect x={-w / 2} y={-d / 2} width={w} height={d} strokeDasharray="0.1 0.08" />
        </g>
      );
    case "counter":
    case "shelf":
      return (
        <g>
          <rect x={-w / 2} y={-d / 2} width={w} height={d} rx={0.04} fill={c} stroke="rgba(0,0,0,0.45)" strokeWidth="0.02" />
          <rect x={-w / 2} y={-d / 2} width={w} height={Math.min(0.08, d * 0.2)} fill="rgba(255,255,255,0.15)" />
        </g>
      );
    case "divider":
      return (
        <g>
          <rect x={-w / 2} y={-d / 2} width={w} height={d} rx={0.05} fill="#3b2617" />
          <rect x={-w / 2 + 0.05} y={-d / 2 + 0.05} width={w - 0.1} height={d - 0.1} rx={0.08} fill="#3f7a46" />
        </g>
      );
    case "sofa":
    case "booth":
      return (
        <g>
          <rect x={-w / 2} y={-d / 2} width={w} height={d} rx={0.1} fill={c} stroke="rgba(0,0,0,0.4)" strokeWidth="0.02" />
          <rect x={-w / 2} y={-d / 2} width={w} height={Math.min(0.22, d * 0.3)} rx={0.06} fill="rgba(0,0,0,0.25)" />
        </g>
      );
    case "reception":
      return (
        <g>
          <rect x={-w / 2} y={-d / 2} width={w} height={d} rx={0.05} fill={c} stroke="#c6a15b" strokeWidth="0.03" />
          <text x={0} y={0.06} textAnchor="middle" fontSize={Math.min(0.24, d * 0.4)} fill="#f3e6cf" style={{ fontWeight: 600 }}>
            Reception
          </text>
        </g>
      );
    default:
      return <rect x={-w / 2} y={-d / 2} width={w} height={d} fill={c} />;
  }
}

export interface RoomPlanProps {
  doc: InteriorDoc;
  rows: number;
  cols?: number;
  /** Draw the table grid area outline (partner views). */
  showGridArea?: boolean;
  selectedId?: string | null;
  onObjectPointerDown?: (o: InteriorObject, e: ReactPointerEvent<SVGGElement>) => void;
  /** Extra SVG drawn on top (tables, handles). */
  overlay?: ReactNode;
  svgRef?: React.Ref<SVGSVGElement>;
  className?: string;
  label?: string;
}

export function RoomPlanSVG({ doc, rows, cols = FLOOR_COLS, showGridArea, selectedId, onObjectPointerDown, overlay, svgRef, className, label }: RoomPlanProps) {
  const { width, depth } = effectiveRoom(doc.room, rows, cols);
  const walls = doc.objects.filter((o) => isWallType(o.type));
  const wallById = new Map(walls.map((w) => [w.id, w]));
  const openings = doc.objects.filter((o) => catalog(o.type).opening);
  const pieces = doc.objects.filter((o) => !isWallType(o.type) && !catalog(o.type).opening);
  const lights = pieces.filter((o) => catalog(o.type).group === "lighting");
  const furniture = pieces.filter((o) => catalog(o.type).group !== "lighting");
  const pid = `floor-${doc.room.floor}`;
  const editable = !!onObjectPointerDown;
  const sel = (o: InteriorObject) => (selectedId === o.id ? " is-selected" : "");
  const down = (o: InteriorObject) => (editable ? (e: ReactPointerEvent<SVGGElement>) => onObjectPointerDown!(o, e) : undefined);

  return (
    <svg
      ref={svgRef}
      className={`room-plan${editable ? " is-editable" : ""}${className ? ` ${className}` : ""}`}
      viewBox={`0 0 ${width} ${depth}`}
      preserveAspectRatio="xMidYMid meet"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <defs>
        <FloorPattern id={pid} kind={doc.room.floor} />
      </defs>
      <rect x={0} y={0} width={width} height={depth} fill={`url(#${pid})`} />
      {showGridArea ? (
        <rect x={doc.room.gridX} y={doc.room.gridZ} width={cols * CELL} height={rows * CELL} fill="none" stroke="rgba(229, 129, 79, 0.45)" strokeWidth="0.04" strokeDasharray="0.25 0.18" />
      ) : null}
      {furniture.map((o) => (
        <g key={o.id} transform={tf(o)} className={`rp-obj${sel(o)}`} onPointerDown={down(o)}>
          <Symbol o={o} />
          {selectedId === o.id ? <rect x={-o.w / 2 - 0.08} y={-o.d / 2 - 0.08} width={o.w + 0.16} height={o.d + 0.16} className="rp-sel" /> : null}
        </g>
      ))}
      {walls.map((w) => (
        <g key={w.id} transform={tf(w)} className={`rp-obj rp-wall${sel(w)}`} onPointerDown={down(w)}>
          <rect x={-w.w / 2} y={-w.d / 2} width={w.w} height={Math.max(w.d, 0.06)} fill={w.material === "glass" ? "rgba(160,210,230,0.4)" : w.color ?? doc.room.wallColor} stroke="rgba(0,0,0,0.55)" strokeWidth="0.03" />
          {selectedId === w.id ? <rect x={-w.w / 2 - 0.08} y={-w.d / 2 - 0.08} width={w.w + 0.16} height={w.d + 0.16} className="rp-sel" /> : null}
        </g>
      ))}
      {openings.map((o) => {
        const wall = o.wallId ? wallById.get(o.wallId) : undefined;
        if (!wall) return null;
        return (
          <g key={o.id} className={`rp-obj${sel(o)}`} onPointerDown={down(o)}>
            <Opening o={o} wall={wall} />
            {selectedId === o.id ? (
              <rect transform={`${tf(wall)} translate(${o.offset ?? 0} 0)`} x={-o.w / 2 - 0.08} y={-wall.d / 2 - 0.12} width={o.w + 0.16} height={wall.d + 0.24} className="rp-sel" />
            ) : null}
          </g>
        );
      })}
      {lights.map((o) => (
        <g key={o.id} transform={tf(o)} className={`rp-obj${sel(o)}`} onPointerDown={down(o)}>
          <Symbol o={o} />
          {selectedId === o.id ? <circle r={Math.max(0.3, o.w / 2 + 0.1)} className="rp-sel" /> : null}
        </g>
      ))}
      {overlay}
    </svg>
  );
}

/**
 * The room drawn under an existing 2D table grid. The grid (children) is positioned to scale over the
 * table area, so the 2D editor/picker keeps all of its own markup and interactions.
 */
export function RoomUnderlay({ doc, rows, cols = FLOOR_COLS, showGridArea, children }: { doc: InteriorDoc; rows: number; cols?: number; showGridArea?: boolean; children: ReactNode }) {
  const { width, depth } = effectiveRoom(doc.room, rows, cols);
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  return (
    <div className="room-underlay" style={{ aspectRatio: `${width} / ${depth}` }}>
      <RoomPlanSVG doc={doc} rows={rows} cols={cols} showGridArea={showGridArea} />
      <div
        className="room-grid"
        style={{ left: pct(doc.room.gridX, width), top: pct(doc.room.gridZ, depth), width: pct(cols * CELL, width), height: pct(rows * CELL, depth) }}
      >
        {children}
      </div>
    </div>
  );
}
