"use client";

// Interactive 3D floor plan: the restaurant's interior plus its tables. It owns no layout state:
// table moves, table selection and interior edits are reported to the parent, which keeps the single
// source of truth shared with the 2D view.

import { useEffect, useMemo, useRef, useState, type ComponentRef, type MutableRefObject } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { ContactShadows, Environment, Lightformer, OrbitControls, RoundedBox, useCursor } from "@react-three/drei";
import * as THREE from "three";
import type { TableShape } from "@/lib/logic/floor";
import { CELL, chairPositions, tableFootprint, type Footprint } from "@/lib/logic/floor3d";
import { cellCenter, effectiveRoom, pointToCell } from "@/lib/interior/geometry";
import type { InteriorDoc } from "@/lib/interior/schema";
import { Interior3D, type InteriorEditProps } from "./Interior3D";
import { extra, shared, stylePalette, type StylePalette } from "./materials";

export interface Floor3DTable {
  id: string;
  label: string;
  capacity: number;
  x: number;
  y: number;
  shape: TableShape;
  /** Status colour (ring and tag accent). */
  color: string;
  /** Short status text, e.g. "Available". */
  status: string;
  zone?: string;
  /** Seat characteristics shown in the detail card, e.g. ["Window-side", "Booth"]. */
  features?: string[];
  /** Not selectable (customer view: booked, too small, out of service). */
  disabled?: boolean;
}

export interface Floor3DProps extends InteriorEditProps {
  tables: Floor3DTable[];
  cols: number;
  rows: number;
  interior: InteriorDoc;
  /** "edit": drag tables (partner). "view": click to pick (diner, preview). "interior": edit interior objects; tables are fixed. */
  mode: "edit" | "view" | "interior";
  selectedId: string | null;
  selectColor: string;
  onSelect: (id: string | null) => void;
  onMove?: (id: string, x: number, y: number) => void;
  label: string;
}

const TABLE_H = 0.75;
type Controls = ComponentRef<typeof OrbitControls>;
interface CameraApi {
  reset: () => void;
  top: () => void;
  zoom: (factor: number) => void;
}

const geo = {
  chairSeat: new THREE.BoxGeometry(0.42, 0.06, 0.42),
  chairCushion: new THREE.BoxGeometry(0.38, 0.04, 0.38),
  chairLeg: new THREE.CylinderGeometry(0.018, 0.015, 0.45, 8),
  chairBack: new THREE.BoxGeometry(0.42, 0.42, 0.04),
  chairRail: new THREE.CylinderGeometry(0.016, 0.016, 0.42, 8),
  tableLeg: new THREE.CylinderGeometry(0.035, 0.028, TABLE_H - 0.05, 10),
  pedestal: new THREE.CylinderGeometry(0.06, 0.06, TABLE_H - 0.06, 14),
  pedestalFoot: new THREE.CylinderGeometry(0.32, 0.36, 0.03, 32),
};

/* ---------- furniture ---------- */

function Chair({ x, z, rot, scale, p }: { x: number; z: number; rot: number; scale: number; p: StylePalette }) {
  const legs: [number, number][] = [
    [0.18, 0.18],
    [-0.18, 0.18],
    [0.18, -0.18],
    [-0.18, -0.18],
  ];
  return (
    <group position={[x, 0, z]} rotation={[0, rot, 0]} scale={[scale, 1, scale]}>
      {legs.map(([lx, lz], i) => (
        <mesh key={i} geometry={geo.chairLeg} material={p.chair} position={[lx, 0.225, lz]} castShadow />
      ))}
      <mesh geometry={geo.chairSeat} material={p.chair} position={[0, 0.47, 0]} castShadow receiveShadow />
      <mesh geometry={geo.chairCushion} material={p.cushion} position={[0, 0.52, 0.01]} castShadow />
      <mesh geometry={geo.chairRail} material={p.chair} position={[0.19, 0.72, -0.19]} castShadow />
      <mesh geometry={geo.chairRail} material={p.chair} position={[-0.19, 0.72, -0.19]} castShadow />
      <mesh geometry={geo.chairBack} material={p.chair} position={[0, 0.82, -0.2]} castShadow />
    </group>
  );
}

function TableTop({ fp, p }: { fp: Footprint; p: StylePalette }) {
  if (fp.shape === "round") {
    return (
      <group>
        <mesh material={p.top} position={[0, TABLE_H - 0.025, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[fp.w / 2, fp.w / 2 - 0.01, 0.05, 48]} />
        </mesh>
        {p.cloth ? (
          <mesh material={p.cloth} position={[0, TABLE_H - 0.12, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[fp.w / 2 + 0.03, fp.w / 2 + 0.1, 0.24, 48, 1, true]} />
          </mesh>
        ) : null}
        <mesh geometry={geo.pedestal} material={p.legs} position={[0, (TABLE_H - 0.06) / 2, 0]} castShadow />
        <mesh geometry={geo.pedestalFoot} material={shared.brass} position={[0, 0.015, 0]} castShadow receiveShadow />
      </group>
    );
  }
  const lx = fp.w / 2 - 0.08;
  const lz = fp.d / 2 - 0.08;
  return (
    <group>
      {p.cloth ? (
        <mesh material={p.cloth} position={[0, TABLE_H - 0.1, 0]} castShadow receiveShadow>
          <boxGeometry args={[fp.w + 0.08, 0.21, fp.d + 0.08]} />
        </mesh>
      ) : (
        <RoundedBox args={[fp.w, 0.05, fp.d]} radius={0.02} smoothness={3} material={p.top} position={[0, TABLE_H - 0.025, 0]} castShadow receiveShadow />
      )}
      {[
        [lx, lz],
        [-lx, lz],
        [lx, -lz],
        [-lx, -lz],
      ].map(([x, z], i) => (
        <mesh key={i} geometry={geo.tableLeg} material={p.legs} position={[x, (TABLE_H - 0.05) / 2, z]} castShadow />
      ))}
    </group>
  );
}

const settingGeo = {
  plate: new THREE.CylinderGeometry(0.12, 0.1, 0.014, 28),
  glass: new THREE.CylinderGeometry(0.034, 0.028, 0.12, 14),
  leaf: new THREE.PlaneGeometry(0.42, 0.24),
  tumbler: new THREE.CylinderGeometry(0.032, 0.027, 0.09, 14),
  bowl: new THREE.SphereGeometry(0.065, 18, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
  stick: new THREE.CylinderGeometry(0.004, 0.004, 0.22, 5),
  saucer: new THREE.CylinderGeometry(0.075, 0.06, 0.01, 24),
  cup: new THREE.CylinderGeometry(0.045, 0.035, 0.07, 18),
};

/** What is laid at one seat, on the table edge in front of the chair. */
function PlaceSetting({ kind }: { kind: StylePalette["setting"] }) {
  const y = TABLE_H + 0.002;
  if (kind === "leaf") {
    return (
      <group position={[0, y, 0]}>
        <mesh geometry={settingGeo.leaf} material={extra.leaf} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.003, 0]} receiveShadow />
        <mesh geometry={settingGeo.tumbler} material={extra.steel} position={[0.2, 0.045, -0.06]} castShadow />
      </group>
    );
  }
  if (kind === "bowl") {
    return (
      <group position={[0, y, 0]}>
        <mesh geometry={settingGeo.plate} material={extra.porcelain} scale={[0.8, 1, 0.8]} position={[0, 0.007, 0]} receiveShadow />
        <mesh geometry={settingGeo.bowl} material={extra.porcelain} position={[0, 0.075, 0]} rotation={[Math.PI, 0, 0]} castShadow />
        {[-0.012, 0.012].map((x) => (
          <mesh key={x} geometry={settingGeo.stick} material={extra.black} position={[0.15 + x, 0.006, 0]} rotation={[Math.PI / 2, 0, 0]} />
        ))}
      </group>
    );
  }
  if (kind === "cup") {
    return (
      <group position={[0, y, 0]}>
        <mesh geometry={settingGeo.saucer} material={extra.porcelain} position={[0, 0.005, 0]} receiveShadow />
        <mesh geometry={settingGeo.cup} material={extra.porcelain} position={[0, 0.045, 0]} castShadow />
      </group>
    );
  }
  return (
    <group position={[0, y, 0]}>
      <mesh geometry={settingGeo.plate} material={extra.porcelain} position={[0, 0.007, 0]} receiveShadow castShadow />
      <mesh geometry={settingGeo.glass} material={extra.glassware} position={[0.17, 0.06, -0.1]} />
    </group>
  );
}

/** Seat position pulled in from the chair to just inside the table edge. */
function settingSpot(fp: Footprint, c: { x: number; z: number }): [number, number] {
  if (fp.shape === "round") {
    const r = Math.hypot(c.x, c.z) || 1;
    const k = (fp.w / 2 - 0.16) / r;
    return [c.x * k, c.z * k];
  }
  const clamp = (v: number, lim: number) => Math.max(-lim, Math.min(lim, v));
  return [clamp(c.x, fp.w / 2 - 0.16), clamp(c.z, fp.d / 2 - 0.16)];
}

function StatusRing({ fp, color, width, y, opacity }: { fp: Footprint; color: string; width: number; y: number; opacity: number }) {
  const material = useMemo(() => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }), [color, opacity]);
  useEffect(() => () => material.dispose(), [material]);
  const round = fp.shape === "round";
  const reach = Math.max(fp.w, fp.d) / 2 + 0.55;
  const w = fp.w + 1.05;
  const d = fp.d + 1.1;
  const shape = useMemo(() => {
    if (round) return null;
    const rr = (s: THREE.Shape | THREE.Path, hw: number, hd: number, r: number) => {
      s.moveTo(-hw + r, -hd);
      s.lineTo(hw - r, -hd);
      s.quadraticCurveTo(hw, -hd, hw, -hd + r);
      s.lineTo(hw, hd - r);
      s.quadraticCurveTo(hw, hd, hw - r, hd);
      s.lineTo(-hw + r, hd);
      s.quadraticCurveTo(-hw, hd, -hw, hd - r);
      s.lineTo(-hw, -hd + r);
      s.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
    };
    const outer = new THREE.Shape();
    rr(outer, w / 2, d / 2, 0.3);
    const hole = new THREE.Path();
    rr(hole, w / 2 - width, d / 2 - width, Math.max(0.05, 0.3 - width));
    outer.holes.push(hole);
    return outer;
  }, [round, w, d, width]);
  if (!shape) {
    return (
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, y, 0]} material={material}>
        <ringGeometry args={[reach - width, reach, 64]} />
      </mesh>
    );
  }
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, y, 0]} material={material}>
      <shapeGeometry args={[shape]} />
    </mesh>
  );
}

function TableSet({
  t,
  pos,
  selected,
  selectColor,
  lifted,
  interactive,
  grab,
  onPointerDown,
  onClick,
  onHover,
  register,
  palette,
}: {
  t: Floor3DTable;
  pos: [number, number];
  selected: boolean;
  selectColor: string;
  lifted: boolean;
  interactive: boolean;
  grab: boolean;
  onPointerDown: (e: ThreeEvent<PointerEvent>) => void;
  onClick: (e: ThreeEvent<MouseEvent>) => void;
  onHover: (id: string | null) => void;
  register: (id: string, g: THREE.Group | null) => void;
  palette: StylePalette;
}) {
  const [hovered, setHoveredState] = useState(false);
  const setHovered = (v: boolean) => {
    setHoveredState(v);
    onHover(v ? t.id : null);
  };
  useCursor(interactive && hovered && !t.disabled, grab ? "grab" : "pointer", "auto");
  const fp = useMemo(() => tableFootprint(t.shape, t.capacity), [t.shape, t.capacity]);
  const chairs = useMemo(() => chairPositions(fp, t.capacity), [fp, t.capacity]);
  const group = useRef<THREE.Group>(null);
  const goal = useRef(new THREE.Vector3(pos[0], 0, pos[1]));
  goal.current.set(pos[0], lifted ? 0.18 : hovered && interactive && !t.disabled ? 0.04 : 0, pos[1]);

  useFrame((_, dt) => {
    const g = group.current;
    if (!g) return;
    g.position.lerp(goal.current, Math.min(1, dt * 14));
  });


  return (
    <group
      ref={(g) => {
        group.current = g;
        register(t.id, g);
      }}
      position={[pos[0], 0, pos[1]]}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={() => setHovered(false)}
      onPointerDown={interactive ? onPointerDown : undefined}
      onClick={interactive ? onClick : undefined}
    >
      <StatusRing fp={fp} color={t.color} width={0.09} y={0.012} opacity={t.disabled ? 0.35 : 0.9} />
      {selected ? <StatusRing fp={fp} color={selectColor} width={0.16} y={0.016} opacity={1} /> : null}
      <TableTop fp={fp} p={palette} />
      {chairs.map((c, i) => (
        <Chair key={i} {...c} p={palette} />
      ))}
      {chairs.map((c, i) => {
        const [sx, sz] = settingSpot(fp, c);
        return (
          <group key={`s${i}`} position={[sx, 0, sz]} rotation={[0, c.rot, 0]}>
            <PlaceSetting kind={palette.setting} />
          </group>
        );
      })}
      {/* generous invisible hit area so small tables are easy to grab on touch screens */}
      <mesh position={[0, 0.5, 0]} visible={false}>
        <boxGeometry args={[Math.max(fp.w, fp.d) + 1, 1, Math.max(fp.w, fp.d) + 1]} />
      </mesh>
    </group>
  );
}

export interface LabelBridge {
  groups: Map<string, THREE.Group>;
  els: Map<string, HTMLDivElement>;
}

/**
 * Positions the table labels (plain DOM in one overlay next to the canvas) over each table's live
 * 3D position every frame. One React tree for all labels: no per-label React roots, which raced
 * with React's development double-mount and left labels blank.
 */
function LabelSync({ bridge }: { bridge: LabelBridge }) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const v = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    for (const [id, el] of bridge.els) {
      const g = bridge.groups.get(id);
      if (!g) {
        el.style.visibility = "hidden";
        continue;
      }
      g.getWorldPosition(v);
      v.y += TABLE_H + 0.25;
      v.project(camera);
      if (v.z > 1 || v.z < -1) {
        el.style.visibility = "hidden";
        continue;
      }
      el.style.visibility = "visible";
      el.style.transform = `translate3d(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px, 0) translate(-50%, -50%)`;
    }
  });
  return null;
}

/** Table grid guide (partner editing only; diners never see it). */
function GridLines({ x0, z0, cols, rows }: { x0: number; z0: number; cols: number; rows: number }) {
  const geom = useMemo(() => {
    const pts: number[] = [];
    for (let i = 0; i <= cols; i++) pts.push(x0 + i * CELL, 0, z0, x0 + i * CELL, 0, z0 + rows * CELL);
    for (let j = 0; j <= rows; j++) pts.push(x0, 0, z0 + j * CELL, x0 + cols * CELL, 0, z0 + j * CELL);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, [x0, z0, cols, rows]);
  useEffect(() => () => geom.dispose(), [geom]);
  return (
    <lineSegments geometry={geom} position={[0, 0.005, 0]}>
      <lineBasicMaterial color="#c9a27a" transparent opacity={0.35} />
    </lineSegments>
  );
}

function DropGhost({ at, color }: { at: [number, number]; color: string }) {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[at[0], 0.008, at[1]]}>
      <planeGeometry args={[CELL * 0.94, CELL * 0.94]} />
      <meshBasicMaterial color={color} transparent opacity={0.18} depthWrite={false} />
    </mesh>
  );
}

/* ---------- camera ---------- */

const SIGNATURE = new Set(["counter", "oven", "aquarium", "fishingNet", "oilLamp", "shelf"]);

// Home shot: from above the entrance, turned a little to one side, so the room reads in depth.
const HOME_ELEVATION = THREE.MathUtils.degToRad(50);
const HOME_YAW = THREE.MathUtils.degToRad(16);

/** Closest camera distance along `dir` at which every corner of the room (walls included) is in frame. */
function fitDistance(fov: number, aspect: number, centre: THREE.Vector3, dir: THREE.Vector3, corners: THREE.Vector3[]): number {
  const cam = new THREE.PerspectiveCamera(fov, aspect, 0.1, 1000);
  const v = new THREE.Vector3();
  const fits = (d: number) => {
    cam.position.copy(centre).addScaledVector(dir, d);
    cam.lookAt(centre);
    cam.updateMatrixWorld();
    return corners.every((c) => {
      v.copy(c).project(cam);
      return Math.abs(v.x) <= 0.94 && Math.abs(v.y) <= 0.9 && v.z < 1;
    });
  };
  let lo = 1;
  let hi = 400;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

/** Part of the room the home shot frames, in room metres. */
export interface FocusBox {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

function CameraRig({ width, depth, height, focus, controls, apiRef }: { width: number; depth: number; height: number; focus: FocusBox; controls: MutableRefObject<Controls | null>; apiRef: MutableRefObject<CameraApi | null> }) {
  const { camera } = useThree();
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height));
  const span = Math.max(width, depth * 0.8);
  const { x0, x1, z0, z1 } = focus;
  // aim a little above the floor so the tables, not the ceiling line, fill the frame
  const centre = useMemo(() => new THREE.Vector3((x0 + x1) / 2, height * 0.1, (z0 + z1) / 2), [x0, x1, z0, z1, height]);
  const home = useMemo(() => {
    const dir = new THREE.Vector3(Math.sin(HOME_YAW) * Math.cos(HOME_ELEVATION), Math.sin(HOME_ELEVATION), Math.cos(HOME_YAW) * Math.cos(HOME_ELEVATION));
    // the back wall stands full height behind the tables; the near side only needs the furniture
    const corners: THREE.Vector3[] = [];
    for (const x of [x0, x1]) {
      corners.push(new THREE.Vector3(x, height * 0.85, z0), new THREE.Vector3(x, 0, z0), new THREE.Vector3(x, 0, z1), new THREE.Vector3(x, 1, z1));
    }
    const fov = (camera as THREE.PerspectiveCamera).fov ?? 40;
    return centre.clone().addScaledVector(dir, fitDistance(fov, aspect, centre, dir, corners));
  }, [x0, x1, z0, z1, height, aspect, camera, centre]);
  const goal = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const placed = useRef(false);

  useEffect(() => {
    // Only place the camera on first mount; later room resizes keep the user's view.
    if (placed.current) return;
    placed.current = true;
    camera.position.copy(home);
    controls.current?.target.copy(centre);
    controls.current?.update();
  }, [camera, controls, home, centre]);

  useEffect(() => {
    apiRef.current = {
      reset: () => (goal.current = { pos: home.clone(), target: centre.clone() }),
      top: () => (goal.current = { pos: new THREE.Vector3(centre.x, span * 1.35, centre.z + 0.001), target: centre.clone() }),
      zoom: (f) => {
        const c = controls.current;
        const target = c ? c.target.clone() : centre.clone();
        const dir = camera.position.clone().sub(target).multiplyScalar(f);
        const len = THREE.MathUtils.clamp(dir.length(), 3, span * 3);
        goal.current = { pos: target.clone().add(dir.setLength(len)), target };
      },
    };
  }, [apiRef, camera, controls, home, centre, span]);

  useFrame((_, dt) => {
    const g = goal.current;
    const c = controls.current;
    if (!g) return;
    const k = Math.min(1, dt * 6);
    camera.position.lerp(g.pos, k);
    c?.target.lerp(g.target, k);
    c?.update();
    if (camera.position.distanceTo(g.pos) < 0.02) goal.current = null;
  });
  return null;
}

/* ---------- scene ---------- */

function Scene(props: Floor3DProps & { apiRef: MutableRefObject<CameraApi | null>; bridge: LabelBridge; onHover: (id: string | null) => void; onDragChange: (id: string | null) => void }) {
  const { tables, cols, rows, interior, mode, selectedId, selectColor, onSelect, onMove, apiRef, bridge, onHover, onDragChange } = props;
  const controls = useRef<Controls | null>(null);
  const [drag, setDrag] = useState<{ id: string; cell: { x: number; y: number } } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  useEffect(() => onDragChange(drag?.id ?? null), [drag?.id, onDragChange]);
  const room = interior.room;
  const { width, depth } = effectiveRoom(room, rows, cols);
  const span = Math.max(width, depth);
  const at = (x: number, y: number) => cellCenter(room, x, y);
  const [sunTarget] = useState(() => new THREE.Object3D());
  const palette = stylePalette(room.style);
  // Diners get a shot framed on the tables and the back wall's signature piece; editors see the whole room.
  const focusKey = mode === "view" ? tables.map((t) => `${t.x},${t.y}`).join(";") : "";
  const focus = useMemo<FocusBox>(() => {
    if (!focusKey || tables.length === 0) return { x0: 0, x1: width, z0: 0, z1: depth };
    const xs = tables.map((t) => cellCenter(room, t.x, t.y)[0]);
    const zs = tables.map((t) => cellCenter(room, t.x, t.y)[1]);
    const pad = CELL * 0.6;
    // signature pieces belong in the shot too, wherever the partner placed them
    const features = interior.objects.filter((o) => SIGNATURE.has(o.type));
    const fx = features.map((o) => o.x);
    const fz = features.map((o) => o.z);
    return {
      x0: Math.max(0, Math.min(...xs, ...fx.map((x) => x + pad * 0.5)) - pad),
      x1: Math.min(width, Math.max(...xs, ...fx.map((x) => x - pad * 0.5)) + pad),
      z0: 0,
      z1: Math.min(depth, Math.max(...zs, ...fz) + pad),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, width, depth, room.gridX, room.gridZ, interior.objects]);

  // Finish a table drag wherever the pointer is released (even off the canvas).
  useEffect(() => {
    if (!drag) return;
    const end = () => {
      const d = dragRef.current;
      if (controls.current) controls.current.enabled = true;
      setDrag(null);
      if (!d) return;
      const t = tables.find((q) => q.id === d.id);
      if (t && (t.x !== d.cell.x || t.y !== d.cell.y)) onMove?.(d.id, d.cell.x, d.cell.y);
    };
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }, [drag?.id, tables, onMove]);

  const layoutKey = `${tables.map((t) => `${t.id}${t.x}${t.y}${t.shape}`).join()}|${interior.objects.length}|${width}x${depth}|${drag ? "d" : ""}`;

  return (
    <>
      <color attach="background" args={["#2a1c17"]} />
      <fog attach="fog" args={["#2a1c17", span * 1.8, span * 3.6]} />
      {/* Environment from light panels only (no HDR download): gives glass, brass and marble real reflections. */}
      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={2.2} color="#fff1de" position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[12, 12, 1]} />
        <Lightformer form="rect" intensity={1.2} color="#ffd9b0" position={[-8, 3, 0]} rotation-y={Math.PI / 2} scale={[10, 3, 1]} />
        <Lightformer form="rect" intensity={0.9} color="#cfe3ff" position={[8, 3, 0]} rotation-y={-Math.PI / 2} scale={[10, 3, 1]} />
      </Environment>
      <ambientLight intensity={0.24} color="#ffe9d2" />
      <hemisphereLight args={["#fff1de", "#2a1c12", 0.4]} />
      <primitive object={sunTarget} position={[width / 2, 0, depth / 2]} />
      <directionalLight
        target={sunTarget}
        position={[width * 0.2 - span * 0.3, span * 0.9, depth * 0.5 - span * 0.45]}
        intensity={1.7}
        color="#ffe2c2"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0003}
        shadow-normalBias={0.02}
        shadow-radius={4}
        shadow-camera-left={-span * 0.8}
        shadow-camera-right={span * 0.8}
        shadow-camera-top={span * 0.8}
        shadow-camera-bottom={-span * 0.8}
        shadow-camera-far={span * 3}
      />

      <Interior3D
        doc={interior}
        width={width}
        depth={depth}
        editable={mode === "interior"}
        selectedObjectId={props.selectedObjectId}
        onSelectObject={props.onSelectObject}
        onChangeObject={props.onChangeObject}
        transformMode={props.transformMode}
      />

      {mode === "edit" ? <GridLines x0={room.gridX} z0={room.gridZ} cols={cols} rows={rows} /> : null}

      {/* floor hit plane: table drag target + click-to-move (partner edit mode only) */}
      {mode === "edit" ? (
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[width / 2, 0.001, depth / 2]}
          visible={false}
          onPointerMove={(e) => {
            const d = dragRef.current;
            if (!d) return;
            const cell = pointToCell(room, e.point.x, e.point.z, cols, rows);
            if (cell && (cell.x !== d.cell.x || cell.y !== d.cell.y)) setDrag({ id: d.id, cell });
          }}
          onClick={(e) => {
            if (e.delta > 6) return;
            const cell = pointToCell(room, e.point.x, e.point.z, cols, rows);
            if (selectedId && cell) onMove?.(selectedId, cell.x, cell.y);
          }}
        >
          <planeGeometry args={[width, depth]} />
        </mesh>
      ) : null}

      {drag ? <DropGhost at={at(drag.cell.x, drag.cell.y)} color={selectColor} /> : null}

      {tables.map((t) => {
        const isDragged = drag?.id === t.id;
        const cell = isDragged ? drag.cell : { x: t.x, y: t.y };
        // the table displaced by a swap previews at the dragged table's origin
        const displaced = drag && !isDragged && drag.cell.x === t.x && drag.cell.y === t.y ? tables.find((q) => q.id === drag.id) : null;
        const c = displaced ? { x: displaced.x, y: displaced.y } : cell;
        return (
          <TableSet
            key={t.id}
            t={t}
            pos={at(c.x, c.y)}
            selected={t.id === selectedId}
            selectColor={selectColor}
            lifted={isDragged}
            interactive={mode !== "interior"}
            onHover={onHover}
            register={(id, g) => {
              if (g) bridge.groups.set(id, g);
              else bridge.groups.delete(id);
            }}
            grab={mode === "edit"}
            palette={palette}
            onPointerDown={(e) => {
              e.stopPropagation();
              if (mode !== "edit") return;
              onSelect(t.id);
              if (controls.current) controls.current.enabled = false;
              setDrag({ id: t.id, cell: { x: t.x, y: t.y } });
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (mode === "view" && !t.disabled) onSelect(t.id);
            }}
          />
        );
      })}

      <ContactShadows position={[width / 2, 0.003, depth / 2]} scale={span * 1.2} far={1.6} blur={2.8} opacity={0.45} resolution={1024} frames={1} key={layoutKey} />

      <OrbitControls
        ref={controls}
        makeDefault
        enableDamping
        dampingFactor={0.1}
        rotateSpeed={0.7}
        zoomSpeed={0.9}
        minDistance={3}
        maxDistance={span * 3}
        maxPolarAngle={Math.PI / 2.1}
        screenSpacePanning={false}
      />
      <CameraRig width={width} depth={depth} height={room.wallHeight} focus={focus} controls={controls} apiRef={apiRef} />
      <LabelSync bridge={bridge} />
    </>
  );
}

export default function Floor3D(props: Floor3DProps) {
  const apiRef = useRef<CameraApi | null>(null);
  const bridge = useRef<LabelBridge>({ groups: new Map(), els: new Map() }).current;
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const cam = (fn: keyof CameraApi, arg?: number) => () => {
    const api = apiRef.current;
    if (!api) return;
    if (fn === "zoom") api.zoom(arg ?? 1);
    else api[fn]();
  };
  const hint =
    props.mode === "edit"
      ? "Drag a table to move it · drag empty space to rotate · right-drag or two fingers to pan · scroll or pinch to zoom"
      : props.mode === "interior"
        ? "Click an object to select it, then drag the arrows to move or the ring to rotate · drag empty space to orbit"
        : "Tap a green table to choose it · drag to look around · pinch or scroll to zoom";
  return (
    <div className="floor3d" role="application" aria-label={props.label}>
      <Canvas
        shadows="soft"
        dpr={[1, 1.75]}
        camera={{ fov: 40, near: 0.1, far: 400, position: [10, 18, 30] }}
        gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05, powerPreference: "high-performance" }}
        onPointerMissed={() => {
          if (props.mode === "edit") props.onSelect(null);
          if (props.mode === "interior") props.onSelectObject?.(null);
        }}
      >
        <Scene {...props} apiRef={apiRef} bridge={bridge} onHover={setHoverId} onDragChange={setDragId} />
      </Canvas>
      <div className="f3d-labels" aria-hidden>
        {props.tables.map((t) => {
          const selected = t.id === props.selectedId;
          const card = (t.id === hoverId || selected) && t.id !== dragId;
          const accent = selected ? props.selectColor : t.color;
          return (
            <div
              key={t.id}
              className={`f3d-anchor${card ? " is-card" : ""}`}
              ref={(el) => {
                if (el) bridge.els.set(t.id, el);
                else bridge.els.delete(t.id);
              }}
              style={{ visibility: "hidden", ["--tag" as string]: accent }}
            >
              {card ? (
                <div className="f3d-card">
                  <strong>Table {t.label}</strong>
                  <span>
                    {t.capacity} seats · {t.status}
                  </span>
                  {t.zone ? <span>{t.zone}</span> : null}
                  {t.features?.length ? (
                    <span className="f3d-feats">
                      {t.features.map((f) => (
                        <em key={f}>{f}</em>
                      ))}
                    </span>
                  ) : null}
                </div>
              ) : (
                <div className={`f3d-pill${t.disabled ? " is-disabled" : ""}`}>{t.label}</div>
              )}
            </div>
          );
        })}
      </div>
      <div className="floor3d-controls" role="toolbar" aria-label="3D camera">
        <button type="button" onClick={cam("zoom", 0.75)} aria-label="Zoom in" title="Zoom in">+</button>
        <button type="button" onClick={cam("zoom", 1.33)} aria-label="Zoom out" title="Zoom out">−</button>
        <button type="button" onClick={cam("top")} title="Top-down view">Top</button>
        <button type="button" onClick={cam("reset")} title="Reset camera">Reset</button>
      </div>
      <p className="floor3d-hint">{hint}</p>
    </div>
  );
}
