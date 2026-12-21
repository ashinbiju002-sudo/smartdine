"use client";

// Renders a restaurant's interior document in 3D: floor, walls with real openings, windows, doors,
// furniture, decor and light fixtures. In the designer it also handles selection and the move/rotate gizmo.

import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { RoundedBox, TransformControls, useCursor } from "@react-three/drei";
import * as THREE from "three";
import { catalog, isWallType } from "@/lib/interior/catalog";
import type { InteriorDoc, InteriorObject } from "@/lib/interior/schema";
import { threeRotY, wallBlocksView } from "@/lib/interior/geometry";
import { artTexture, extra, floorSurface, glass, shared, stylePalette, surface, wallSurface } from "./materials";

export interface InteriorEditProps {
  selectedObjectId?: string | null;
  onSelectObject?: (id: string | null) => void;
  onChangeObject?: (id: string, patch: Partial<InteriorObject>) => void;
  transformMode?: "translate" | "rotate";
}

const SELECT = "#f0a07e";
const MAX_LIGHTS = 8;

/* ---------------- floor ---------------- */

function Floor({ doc, width, depth }: { doc: InteriorDoc; width: number; depth: number }) {
  const s = floorSurface(doc.room.floor);
  const tex = useMemo(() => {
    const t = s.map.clone();
    t.needsUpdate = true;
    return t;
  }, [s]);
  useEffect(() => {
    tex.repeat.set((width + 0.4) / s.tile, (depth + 0.4) / s.tile);
  }, [tex, width, depth, s.tile]);
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[width / 2, 0, depth / 2]} receiveShadow>
      <planeGeometry args={[width + 0.4, depth + 0.4]} />
      <meshStandardMaterial map={tex} roughness={s.roughness} metalness={s.metalness} envMapIntensity={0.6} />
    </mesh>
  );
}

/* ---------------- walls & openings ---------------- */

function openingOutline(p: THREE.Shape | THREE.Path, o: InteriorObject, start = true) {
  const off = o.offset ?? 0;
  const a = off - o.w / 2;
  const b = off + o.w / 2;
  const s = o.sill ?? 0;
  const t = s + o.h;
  const arched = o.type === "window" && o.variant === "arched" && o.h > o.w / 2;
  if (start) p.moveTo(a, s);
  p.lineTo(b, s);
  if (arched) {
    const top = t - o.w / 2;
    p.lineTo(b, top);
    p.absarc(off, top, o.w / 2, 0, Math.PI, false);
  } else {
    p.lineTo(b, t);
    p.lineTo(a, t);
  }
  p.lineTo(a, s);
}

/** Wall slab with holes for windows and notches for doors (openings that reach the floor). */
function wallGeometry(wall: InteriorObject, openings: InteriorObject[]): THREE.ExtrudeGeometry {
  const L = wall.w;
  const H = wall.h;
  const floorOpenings = openings.filter((o) => (o.sill ?? 0) < 0.02).sort((p, q) => (p.offset ?? 0) - (q.offset ?? 0));
  const shape = new THREE.Shape();
  shape.moveTo(-L / 2, 0);
  for (const o of floorOpenings) {
    const a = (o.offset ?? 0) - o.w / 2;
    const b = (o.offset ?? 0) + o.w / 2;
    shape.lineTo(a, 0);
    shape.lineTo(a, o.h);
    shape.lineTo(b, o.h);
    shape.lineTo(b, 0);
  }
  shape.lineTo(L / 2, 0);
  shape.lineTo(L / 2, H);
  shape.lineTo(-L / 2, H);
  shape.lineTo(-L / 2, 0);
  for (const o of openings) {
    if ((o.sill ?? 0) < 0.02) continue;
    const hole = new THREE.Path();
    openingOutline(hole, o);
    shape.holes.push(hole);
  }
  const g = new THREE.ExtrudeGeometry(shape, { depth: wall.d, bevelEnabled: false, curveSegments: 18 });
  g.translate(0, 0, -wall.d / 2);
  return g;
}

function WindowFittings({ o, depth }: { o: InteriorObject; depth: number }) {
  const off = o.offset ?? 0;
  const s = o.sill ?? 0;
  const f = 0.05;
  const d = depth + 0.04;
  const arched = o.variant === "arched" && o.h > o.w / 2;
  const rectTop = arched ? s + o.h - o.w / 2 : s + o.h;
  const glassGeo = useMemo(() => {
    const sh = new THREE.Shape();
    openingOutline(sh, { ...o, offset: 0, sill: 0 });
    return new THREE.ShapeGeometry(sh, 18);
  }, [o]);
  useEffect(() => () => glassGeo.dispose(), [glassGeo]);
  const mullions = o.variant === "floor" ? Math.max(0, Math.round(o.w / 1.1) - 1) : o.w > 1.1 ? 1 : 0;
  const frameMat = o.color ? surface("metal", o.color) : shared.frame;
  return (
    <group>
      <mesh geometry={glassGeo} material={glass} position={[off, s, 0]} />
      {/* sill, jambs, head */}
      <mesh material={frameMat} position={[off, s + f / 2, 0]} castShadow>
        <boxGeometry args={[o.w + 0.06, f, d + 0.06]} />
      </mesh>
      {[-1, 1].map((k) => (
        <mesh key={k} material={frameMat} position={[off + (k * (o.w - f)) / 2, (s + rectTop) / 2, 0]}>
          <boxGeometry args={[f, rectTop - s, d]} />
        </mesh>
      ))}
      {arched ? (
        <mesh material={frameMat} position={[off, rectTop, 0]}>
          <torusGeometry args={[o.w / 2 - f / 2, f / 2, 8, 32, Math.PI]} />
        </mesh>
      ) : (
        <mesh material={frameMat} position={[off, s + o.h - f / 2, 0]}>
          <boxGeometry args={[o.w, f, d]} />
        </mesh>
      )}
      {Array.from({ length: mullions }, (_, i) => (
        <mesh key={i} material={frameMat} position={[off - o.w / 2 + (o.w / (mullions + 1)) * (i + 1), (s + rectTop) / 2, 0]}>
          <boxGeometry args={[0.03, rectTop - s, 0.04]} />
        </mesh>
      ))}
      {o.variant !== "floor" ? (
        <mesh material={frameMat} position={[off, s + Math.min(o.h * 0.62, rectTop - s - 0.05), 0]}>
          <boxGeometry args={[o.w, 0.03, 0.04]} />
        </mesh>
      ) : null}
    </group>
  );
}

function DoorFittings({ o, depth }: { o: InteriorObject; depth: number }) {
  const off = o.offset ?? 0;
  const f = 0.07;
  const leafMat = surface(o.material === "glass" ? "glass" : o.material ?? "wood", o.color ?? "#4a2e1a");
  const isGlass = o.material === "glass";
  const leaves = o.variant === "double" ? 2 : 1;
  const lw = (o.w - f * 2) / leaves;
  return (
    <group>
      {[-1, 1].map((k) => (
        <mesh key={k} material={shared.frame} position={[off + (k * (o.w - f)) / 2, o.h / 2, 0]} castShadow>
          <boxGeometry args={[f, o.h, depth + 0.06]} />
        </mesh>
      ))}
      <mesh material={shared.frame} position={[off, o.h - f / 2, 0]}>
        <boxGeometry args={[o.w, f, depth + 0.06]} />
      </mesh>
      {Array.from({ length: leaves }, (_, i) => {
        const cx = off - o.w / 2 + f + lw * (i + 0.5);
        return (
          <group key={i} position={[cx, (o.h - f) / 2, 0]}>
            <mesh material={leafMat} castShadow={!isGlass}>
              <boxGeometry args={[lw - 0.02, o.h - f - 0.02, 0.05]} />
            </mesh>
            {isGlass
              ? [
                  [0, (o.h - f) / 2 - 0.04, lw - 0.02, 0.08],
                  [0, -(o.h - f) / 2 + 0.06, lw - 0.02, 0.12],
                  [-(lw - 0.06) / 2, 0, 0.05, o.h - f - 0.02],
                  [(lw - 0.06) / 2, 0, 0.05, o.h - f - 0.02],
                ].map(([x, y, w, h], k) => (
                  <mesh key={k} material={shared.frame} position={[x, y, 0]}>
                    <boxGeometry args={[w, h, 0.06]} />
                  </mesh>
                ))
              : null}
            <mesh material={shared.brass} position={[leaves === 2 ? (i === 0 ? lw / 2 - 0.1 : -lw / 2 + 0.1) : lw / 2 - 0.12, 0, 0.05]} rotation={[0, 0, 0]}>
              <cylinderGeometry args={[0.015, 0.015, 0.32, 8]} />
            </mesh>
          </group>
        );
      })}
      {o.variant === "exit" ? (
        <mesh position={[off, o.h + 0.18, depth / 2 + 0.04]}>
          <boxGeometry args={[0.5, 0.18, 0.04]} />
          <meshStandardMaterial color="#1d7a46" emissive="#2ad17a" emissiveIntensity={1.4} />
        </mesh>
      ) : o.variant === "entrance" || o.variant === "double" ? (
        <mesh material={shared.brass} position={[off, o.h + 0.16, depth / 2 + 0.03]}>
          <boxGeometry args={[Math.min(1.2, o.w * 0.6), 0.14, 0.03]} />
        </mesh>
      ) : null}
    </group>
  );
}

function SelectBox({ w, h, d, y = h / 2, x = 0 }: { w: number; h: number; d: number; y?: number; x?: number }) {
  const geo = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(w + 0.08, h + 0.08, d + 0.08)), [w, h, d]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <lineSegments geometry={geo} position={[x, y, 0]}>
      <lineBasicMaterial color={SELECT} />
    </lineSegments>
  );
}

function Wall({
  wall,
  openings,
  editable,
  selectedId,
  onSelect,
}: {
  wall: InteriorObject;
  openings: InteriorObject[];
  editable: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const geo = useMemo(() => wallGeometry(wall, openings), [wall, openings]);
  useEffect(() => () => geo.dispose(), [geo]);
  const base = wallSurface(wall.material ?? "plaster", wall.color ?? "#d9cbb8");
  const mat = useMemo(() => {
    const m = base.clone();
    m.transparent = base.transparent;
    return m;
  }, [base]);
  useEffect(() => () => mat.dispose(), [mat]);
  const group = useRef<THREE.Group>(null);
  const fittings = useRef<THREE.Group>(null);
  const faded = useRef(false);
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as { target?: THREE.Vector3 } | null;
  const fadeable = wall.h > 1.6 && wall.material !== "glass";
  const baseOpacity = wall.material === "glass" ? 0.35 : 1;

  useFrame((_, dt) => {
    if (!fadeable) return;
    const t = controls?.target;
    const blocks = wallBlocksView(wall, [camera.position.x, camera.position.z], t ? [t.x, t.z] : [wall.x, wall.z + 1]);
    faded.current = blocks;
    const goal = blocks ? 0.12 : baseOpacity;
    const next = THREE.MathUtils.lerp(mat.opacity, goal, Math.min(1, dt * 8));
    if (Math.abs(next - mat.opacity) > 0.001) {
      mat.opacity = next;
      const tr = next < 0.99;
      if (tr !== mat.transparent) {
        mat.transparent = tr;
        mat.needsUpdate = true;
      }
      mat.depthWrite = next > 0.6;
    }
    if (fittings.current) fittings.current.visible = mat.opacity > 0.4;
    if (group.current) group.current.traverse((o) => ((o as THREE.Mesh).castShadow = !blocks && o.userData.cast !== false));
  });

  const click = (id: string) => (e: ThreeEvent<MouseEvent>) => {
    if (!editable || faded.current) return; // faded walls let clicks through to what is behind
    e.stopPropagation();
    onSelect(id);
  };
  const [hover, setHover] = useState(false);
  useCursor(editable && hover, "pointer", "auto");
  const selectedOpening = openings.find((o) => o.id === selectedId);

  return (
    <group ref={group} name={`obj-${wall.id}`} position={[wall.x, 0, wall.z]} rotation={[0, threeRotY(wall.rot), 0]}>
      <mesh
        geometry={geo}
        material={mat}
        castShadow
        receiveShadow
        onClick={click(wall.id)}
        onPointerOver={() => setHover(true)}
        onPointerOut={() => setHover(false)}
      />
      <group ref={fittings}>
        {openings.map((o) => (
          <group key={o.id} onClick={click(o.id)}>
            {o.type === "window" ? <WindowFittings o={o} depth={wall.d} /> : <DoorFittings o={o} depth={wall.d} />}
          </group>
        ))}
      </group>
      {editable && selectedId === wall.id ? <SelectBox w={wall.w} h={wall.h} d={wall.d} /> : null}
      {editable && selectedOpening ? <SelectBox w={selectedOpening.w} h={selectedOpening.h} d={wall.d + 0.1} x={selectedOpening.offset ?? 0} y={(selectedOpening.sill ?? 0) + selectedOpening.h / 2} /> : null}
    </group>
  );
}

/* ---------------- furniture, decor, lights ---------------- */

function Sofa({ o }: { o: InteriorObject }) {
  const m = surface(o.material ?? "velvet", o.color ?? "#7a3b2a");
  const seatH = Math.min(0.45, o.h * 0.5);
  const arm = 0.18;
  return (
    <group>
      <RoundedBox args={[o.w, seatH, o.d]} radius={0.05} smoothness={3} material={m} position={[0, seatH / 2 + 0.06, 0]} castShadow receiveShadow />
      <RoundedBox args={[o.w, o.h - 0.06, 0.2]} radius={0.06} smoothness={3} material={m} position={[0, (o.h + 0.06) / 2, -o.d / 2 + 0.1]} castShadow />
      {[-1, 1].map((k) => (
        <RoundedBox key={k} args={[arm, seatH + 0.2, o.d]} radius={0.06} smoothness={3} material={m} position={[(k * (o.w - arm)) / 2, (seatH + 0.2) / 2 + 0.06, 0]} castShadow />
      ))}
      {[-1, 1].map((k) =>
        [-1, 1].map((j) => (
          <mesh key={`${k}${j}`} material={shared.walnutDark} position={[(k * (o.w - 0.12)) / 2, 0.03, (j * (o.d - 0.12)) / 2]}>
            <cylinderGeometry args={[0.025, 0.02, 0.06, 8]} />
          </mesh>
        )),
      )}
    </group>
  );
}

function Booth({ o }: { o: InteriorObject }) {
  const m = surface(o.material ?? "leather", o.color ?? "#5b2a1d");
  return (
    <group>
      <mesh material={shared.walnutDark} position={[0, 0.2, 0]} castShadow receiveShadow>
        <boxGeometry args={[o.w, 0.4, o.d]} />
      </mesh>
      <RoundedBox args={[o.w, 0.1, o.d - 0.05]} radius={0.04} smoothness={3} material={m} position={[0, 0.45, 0.02]} castShadow />
      <RoundedBox args={[o.w, o.h - 0.4, 0.18]} radius={0.06} smoothness={3} material={m} position={[0, 0.4 + (o.h - 0.4) / 2, -o.d / 2 + 0.09]} castShadow />
      <mesh material={shared.walnutDark} position={[0, o.h + 0.02, -o.d / 2 + 0.09]}>
        <boxGeometry args={[o.w + 0.04, 0.05, 0.24]} />
      </mesh>
    </group>
  );
}

function Reception({ o }: { o: InteriorObject }) {
  const body = surface(o.material ?? "walnut", o.color ?? "#3f2716");
  const top = surface("marble", "#e9e4dc");
  return (
    <group>
      <mesh material={body} position={[0, (o.h - 0.05) / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[o.w, o.h - 0.05, o.d]} />
      </mesh>
      <mesh material={top} position={[0, o.h - 0.025, 0.02]} castShadow>
        <boxGeometry args={[o.w + 0.08, 0.05, o.d + 0.12]} />
      </mesh>
      <mesh material={shared.brass} position={[0, 0.12, o.d / 2 + 0.005]}>
        <boxGeometry args={[o.w * 0.96, 0.03, 0.01]} />
      </mesh>
      <mesh material={shared.brass} position={[0, o.h * 0.55, o.d / 2 + 0.005]}>
        <boxGeometry args={[o.w * 0.96, 0.02, 0.01]} />
      </mesh>
    </group>
  );
}

function Plant({ o }: { o: InteriorObject }) {
  const leaf = useMemo(() => new THREE.MeshStandardMaterial({ color: o.color ?? "#3f7a46", roughness: 0.8, flatShading: true }), [o.color]);
  useEffect(() => () => leaf.dispose(), [leaf]);
  const potH = Math.min(0.45, o.h * 0.3);
  const r = Math.min(o.w, o.d) / 2;
  const pot = surface("ceramic", "#d8cfc2");
  return (
    <group>
      <mesh material={pot} position={[0, potH / 2, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[r * 0.75, r * 0.6, potH, 20]} />
      </mesh>
      <mesh material={shared.soil} position={[0, potH - 0.02, 0]}>
        <cylinderGeometry args={[r * 0.7, r * 0.7, 0.03, 20]} />
      </mesh>
      {o.variant === "palm" ? (
        <group position={[0, potH, 0]}>
          <mesh material={shared.chairWood} position={[0, (o.h - potH) * 0.4, 0]}>
            <cylinderGeometry args={[0.03, 0.04, (o.h - potH) * 0.8, 6]} />
          </mesh>
          {Array.from({ length: 7 }, (_, i) => (
            <mesh key={i} material={leaf} position={[Math.sin((i / 7) * Math.PI * 2) * r * 0.6, (o.h - potH) * 0.82, Math.cos((i / 7) * Math.PI * 2) * r * 0.6]} rotation={[Math.cos((i / 7) * Math.PI * 2) * 0.9, 0, -Math.sin((i / 7) * Math.PI * 2) * 0.9]} castShadow>
              <coneGeometry args={[0.12, r * 1.6, 4]} />
            </mesh>
          ))}
        </group>
      ) : o.variant === "tall" ? (
        <group position={[0, potH, 0]}>
          <mesh material={shared.chairWood} position={[0, (o.h - potH) * 0.35, 0]}>
            <cylinderGeometry args={[0.025, 0.035, (o.h - potH) * 0.7, 6]} />
          </mesh>
          {[0.55, 0.75, 0.92].map((k, i) => (
            <mesh key={i} material={leaf} position={[(i - 1) * 0.08, (o.h - potH) * k, (i % 2) * 0.06]} castShadow>
              <icosahedronGeometry args={[r * (1 - i * 0.18), 0]} />
            </mesh>
          ))}
        </group>
      ) : (
        <group position={[0, potH, 0]}>
          {[
            [0, 0.35, 0, 1],
            [0.15, 0.25, 0.08, 0.75],
            [-0.14, 0.27, -0.06, 0.8],
            [0.03, 0.5, -0.1, 0.7],
          ].map(([x, y, z, s], i) => (
            <mesh key={i} material={leaf} position={[x * r * 2.5, y * (o.h - potH) * 1.4, z * r * 2.5]} castShadow>
              <dodecahedronGeometry args={[r * s, 0]} />
            </mesh>
          ))}
        </group>
      )}
    </group>
  );
}

function Vase({ o }: { o: InteriorObject }) {
  const geo = useMemo(() => {
    const r = Math.min(o.w, o.d) / 2;
    const pts = [0, 0.15, 0.45, 0.7, 0.85, 1].map((t, i) => new THREE.Vector2(r * [0.55, 0.9, 1, 0.55, 0.4, 0.5][i], t * o.h));
    return new THREE.LatheGeometry(pts, 28);
  }, [o.w, o.d, o.h]);
  useEffect(() => () => geo.dispose(), [geo]);
  return <mesh geometry={geo} material={surface(o.material ?? "ceramic", o.color ?? "#c6a15b")} castShadow receiveShadow />;
}

function Art({ o }: { o: InteriorObject }) {
  const y = 1.6;
  const variant = o.variant ?? "abstract";
  const map = artTexture(variant, o.color ?? "#c45128");
  const frame = variant === "chalkboard" ? shared.walnutDark : variant === "mural" ? shared.brass : variant === "ink" ? extra.black : shared.walnutDark;
  return (
    <group position={[0, y, 0]}>
      <mesh material={frame} castShadow>
        <boxGeometry args={[o.w, o.h, 0.04]} />
      </mesh>
      <mesh position={[0, 0, 0.022]}>
        <planeGeometry args={[o.w - 0.08, o.h - 0.08]} />
        <meshStandardMaterial map={map} roughness={0.85} />
      </mesh>
    </group>
  );
}

function Column({ o }: { o: InteriorObject }) {
  const m = surface(o.material ?? "marble", o.color ?? "#e8dfd2");
  const r = Math.min(o.w, o.d) / 2;
  return (
    <group>
      <mesh material={m} position={[0, 0.06, 0]} castShadow receiveShadow>
        <boxGeometry args={[r * 2.4, 0.12, r * 2.4]} />
      </mesh>
      <mesh material={m} position={[0, o.h / 2, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[r * 0.85, r, o.h - 0.24, 24]} />
      </mesh>
      <mesh material={m} position={[0, o.h - 0.06, 0]} castShadow>
        <boxGeometry args={[r * 2.4, 0.12, r * 2.4]} />
      </mesh>
    </group>
  );
}

function Divider({ o }: { o: InteriorObject }) {
  const box = surface(o.material ?? "wood", "#4a2e1a");
  const hedge = useMemo(() => new THREE.MeshStandardMaterial({ color: o.color ?? "#3f7a46", roughness: 0.9, flatShading: true }), [o.color]);
  useEffect(() => () => hedge.dispose(), [hedge]);
  const boxH = Math.min(0.5, o.h * 0.5);
  return (
    <group>
      <mesh material={box} position={[0, boxH / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[o.w, boxH, o.d]} />
      </mesh>
      <RoundedBox args={[o.w - 0.06, o.h - boxH, o.d - 0.06]} radius={0.08} smoothness={2} material={hedge} position={[0, boxH + (o.h - boxH) / 2, 0]} castShadow />
    </group>
  );
}

function Fixture({ o, ceiling }: { o: InteriorObject; ceiling: number }) {
  const metal = surface(o.material ?? "brass", o.color ?? "#c6a15b");
  if (o.type === "pendant" || o.type === "chandelier") {
    const drop = Math.min(o.h, ceiling - 1.9);
    const y = ceiling - drop;
    return (
      <group>
        <mesh material={shared.frame} position={[0, ceiling - drop / 2, 0]}>
          <cylinderGeometry args={[0.006, 0.006, drop, 4]} />
        </mesh>
        {o.type === "pendant" ? (
          <group position={[0, y, 0]}>
            <mesh material={metal} castShadow>
              <coneGeometry args={[o.w / 2, 0.28, 24, 1, true]} />
            </mesh>
            <mesh material={shared.bulb} position={[0, -0.1, 0]}>
              <sphereGeometry args={[0.06, 12, 12]} />
            </mesh>
          </group>
        ) : (
          <group position={[0, y, 0]}>
            <mesh material={metal}>
              <torusGeometry args={[o.w / 2, 0.02, 8, 40]} />
            </mesh>
            {Array.from({ length: 8 }, (_, i) => (
              <mesh key={i} material={shared.bulb} position={[Math.cos((i / 8) * Math.PI * 2) * (o.w / 2), 0.08, Math.sin((i / 8) * Math.PI * 2) * (o.w / 2)]}>
                <sphereGeometry args={[0.045, 10, 10]} />
              </mesh>
            ))}
          </group>
        )}
      </group>
    );
  }
  if (o.type === "floorLamp") {
    return (
      <group>
        <mesh material={metal} position={[0, 0.015, 0]} castShadow>
          <cylinderGeometry args={[o.w / 2, o.w / 2, 0.03, 20]} />
        </mesh>
        <mesh material={metal} position={[0, o.h / 2, 0]}>
          <cylinderGeometry args={[0.012, 0.012, o.h, 6]} />
        </mesh>
        <mesh material={shared.shade} position={[0, o.h - 0.1, 0]} castShadow>
          <cylinderGeometry args={[0.14, 0.2, 0.26, 20, 1, true]} />
        </mesh>
      </group>
    );
  }
  // wall sconce
  return (
    <group position={[0, 2, 0]}>
      <mesh material={metal}>
        <boxGeometry args={[0.1, 0.18, 0.03]} />
      </mesh>
      <mesh material={shared.shade} position={[0, 0.05, 0.1]}>
        <cylinderGeometry args={[0.07, 0.1, 0.18, 16, 1, true]} />
      </mesh>
    </group>
  );
}


/* ---------------- signature pieces ---------------- */

/** A cylinder from point a to point b. */
function Rod({ a, b, r, material }: { a: [number, number, number]; b: [number, number, number]; r: number; material: THREE.Material }) {
  const { pos, quat, len } = useMemo(() => {
    const va = new THREE.Vector3(...a);
    const vb = new THREE.Vector3(...b);
    const dir = vb.clone().sub(va);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    return { pos: va.add(vb).multiplyScalar(0.5), quat: q, len: dir.length() };
  }, [a, b]);
  return (
    <mesh position={pos} quaternion={quat} material={material} castShadow>
      <cylinderGeometry args={[r, r, len, 8]} />
    </mesh>
  );
}

function Pot({ r, h, material, lid }: { r: number; h: number; material: THREE.Material; lid?: boolean }) {
  const geo = useMemo(() => {
    const pts = [0, 0.1, 0.35, 0.65, 0.85, 1].map((t, i) => new THREE.Vector2(r * [0.5, 0.85, 1, 0.9, 0.62, 0.66][i], t * h));
    return new THREE.LatheGeometry(pts, 24);
  }, [r, h]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <group>
      <mesh geometry={geo} material={material} castShadow receiveShadow />
      {lid ? (
        <mesh material={material} position={[0, h + 0.02, 0]} castShadow>
          <sphereGeometry args={[r * 0.68, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
        </mesh>
      ) : null}
    </group>
  );
}

function Stool({ x, z, seat, frame }: { x: number; z: number; seat: THREE.Material; frame: THREE.Material }) {
  return (
    <group position={[x, 0, z]}>
      <mesh material={seat} position={[0, 0.76, 0]} castShadow>
        <cylinderGeometry args={[0.19, 0.17, 0.06, 20]} />
      </mesh>
      <mesh material={frame} position={[0, 0.38, 0]} castShadow>
        <cylinderGeometry args={[0.025, 0.025, 0.74, 8]} />
      </mesh>
      <mesh material={frame} position={[0, 0.3, 0]}>
        <torusGeometry args={[0.15, 0.012, 6, 20]} />
      </mesh>
      <mesh material={frame} position={[0, 0.015, 0]} castShadow>
        <cylinderGeometry args={[0.2, 0.22, 0.03, 20]} />
      </mesh>
    </group>
  );
}

function Counter({ o }: { o: InteriorObject }) {
  const body = surface(o.material ?? "walnut", o.color ?? "#4a2e1a");
  const variant = o.variant ?? "coffee";
  const top = variant === "bar" ? shared.walnutDark : surface("marble", "#e9e4dc");
  const h = o.h;
  const stools = variant === "display" ? 0 : Math.max(2, Math.floor(o.w / 0.8));
  const pots = Math.max(3, Math.floor(o.w / 0.8));
  return (
    <group>
      <mesh material={body} position={[0, (h - 0.05) / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[o.w, h - 0.05, o.d]} />
      </mesh>
      <mesh material={top} position={[0, h - 0.025, 0.03]} castShadow receiveShadow>
        <boxGeometry args={[o.w + 0.1, 0.05, o.d + 0.14]} />
      </mesh>
      {/* foot rail and kick plate on the guest side */}
      <mesh material={shared.brass} position={[0, 0.22, o.d / 2 + 0.12]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.02, 0.02, o.w * 0.96, 10]} />
      </mesh>
      <mesh material={shared.walnutDark} position={[0, 0.05, o.d / 2 - 0.02]}>
        <boxGeometry args={[o.w, 0.1, 0.06]} />
      </mesh>
      {Array.from({ length: stools }, (_, i) => (
        <Stool key={i} x={-o.w / 2 + (o.w / stools) * (i + 0.5)} z={o.d / 2 + 0.5} seat={surface("leather", "#2b2622")} frame={extra.black} />
      ))}
      {variant === "coffee" ? (
        <group position={[0, h, 0]}>
          <group position={[-o.w * 0.22, 0, -o.d * 0.12]}>
            <RoundedBox args={[0.72, 0.42, 0.48]} radius={0.04} smoothness={3} material={extra.machine} position={[0, 0.21, 0]} castShadow />
            <mesh material={extra.black} position={[0, 0.44, 0]}>
              <boxGeometry args={[0.6, 0.04, 0.4]} />
            </mesh>
            {[-0.18, 0.18].map((x) => (
              <mesh key={x} material={extra.black} position={[x, 0.16, 0.27]}>
                <cylinderGeometry args={[0.035, 0.035, 0.08, 12]} />
              </mesh>
            ))}
          </group>
          <mesh material={extra.black} position={[-o.w * 0.06, 0.2, -o.d * 0.15]} castShadow>
            <cylinderGeometry args={[0.09, 0.11, 0.4, 16]} />
          </mesh>
          <mesh material={extra.glassware} position={[-o.w * 0.06, 0.48, -o.d * 0.15]}>
            <coneGeometry args={[0.1, 0.18, 16, 1, true]} />
          </mesh>
          {/* pastry case */}
          <group position={[o.w * 0.24, 0, 0]}>
            <mesh material={extra.glassware} position={[0, 0.2, 0]}>
              <boxGeometry args={[1.1, 0.4, 0.5]} />
            </mesh>
            {[-0.35, -0.12, 0.12, 0.35].map((x, i) => (
              <mesh key={x} position={[x, 0.07, 0]} castShadow>
                <cylinderGeometry args={[0.08, 0.09, 0.08, 16]} />
                <meshStandardMaterial color={["#c98a4a", "#6b3a1e", "#e7c58a", "#a8432a"][i]} roughness={0.8} />
              </mesh>
            ))}
          </group>
          {[0.5, 0.6, 0.7].map((x, i) => (
            <mesh key={i} material={extra.porcelain} position={[-o.w * 0.5 + x, 0.05, 0.15]}>
              <cylinderGeometry args={[0.045, 0.035, 0.09, 14]} />
            </mesh>
          ))}
        </group>
      ) : variant === "display" ? (
        <group position={[0, h, 0]}>
          {Array.from({ length: pots }, (_, i) => (
            <group key={i} position={[-o.w / 2 + (o.w / pots) * (i + 0.5), 0, 0]}>
              <Pot r={0.24} h={0.36} material={extra.copper} lid />
            </group>
          ))}
        </group>
      ) : (
        <group position={[0, h, -o.d * 0.25]}>
          {Array.from({ length: Math.floor(o.w / 0.25) }, (_, i) => (
            <mesh key={i} material={extra.bottle} position={[-o.w / 2 + 0.15 + i * 0.25, 0.16, 0]} castShadow>
              <cylinderGeometry args={[0.035, 0.04, 0.32, 10]} />
            </mesh>
          ))}
        </group>
      )}
    </group>
  );
}

const BOOK_COLOURS = ["#7a2418", "#2f4f6b", "#c6a15b", "#3f5a3a", "#e9dcc6", "#5b2a1d", "#26221f", "#a8641e"];

function Shelf({ o }: { o: InteriorObject }) {
  const wood = surface(o.material ?? "wood", o.color ?? "#4a2e1a");
  const variant = o.variant ?? "books";
  const levels = Math.max(2, Math.floor(o.h / 0.45));
  const gap = (o.h - 0.1) / levels;
  const rnd = useMemo(() => {
    let seed = o.id.length * 97 + Math.round(o.w * 13);
    return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  }, [o.id, o.w]);
  const items = useMemo(() => {
    const out: { x: number; y: number; w: number; h: number; c: number }[] = [];
    for (let l = 0; l < levels; l++) {
      const y = 0.08 + l * gap;
      let x = -o.w / 2 + 0.06;
      while (x < o.w / 2 - 0.12) {
        const w = variant === "books" ? 0.03 + rnd() * 0.05 : variant === "wine" ? 0.1 : 0.2 + rnd() * 0.12;
        const h = variant === "books" ? gap * (0.6 + rnd() * 0.3) : variant === "wine" ? 0.09 : gap * (0.45 + rnd() * 0.35);
        if (variant === "books" && rnd() < 0.08) {
          x += 0.12; // a gap now and then
          continue;
        }
        out.push({ x: x + w / 2, y, w, h, c: Math.floor(rnd() * 100) });
        x += w + (variant === "jars" ? 0.08 : 0.004);
      }
    }
    return out;
  }, [levels, gap, o.w, variant, rnd]);
  return (
    <group>
      {[-1, 1].map((k) => (
        <mesh key={k} material={wood} position={[(k * (o.w - 0.04)) / 2, o.h / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.04, o.h, o.d]} />
        </mesh>
      ))}
      <mesh material={wood} position={[0, o.h / 2, -o.d / 2 + 0.01]} receiveShadow>
        <boxGeometry args={[o.w, o.h, 0.02]} />
      </mesh>
      {Array.from({ length: levels + 1 }, (_, l) => (
        <mesh key={l} material={wood} position={[0, 0.04 + l * gap, 0]} castShadow receiveShadow>
          <boxGeometry args={[o.w, 0.03, o.d]} />
        </mesh>
      ))}
      {items.map((it, i) =>
        variant === "wine" ? (
          <mesh key={i} material={extra.bottle} position={[it.x, it.y + 0.06 + (i % 2) * 0.1, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.04, 0.04, o.d * 0.85, 10]} />
          </mesh>
        ) : variant === "jars" ? (
          <group key={i} position={[it.x, it.y, 0]}>
            <Pot r={it.w / 2} h={it.h} material={it.c % 3 === 0 ? shared.brass : surface("ceramic", it.c % 2 ? "#6b3a1e" : "#c9b79a")} lid={it.c % 2 === 0} />
          </group>
        ) : (
          <mesh key={i} position={[it.x, it.y + it.h / 2, 0.02]} castShadow>
            <boxGeometry args={[it.w, it.h, o.d * 0.75]} />
            <meshStandardMaterial color={BOOK_COLOURS[it.c % BOOK_COLOURS.length]} roughness={0.8} />
          </mesh>
        ),
      )}
    </group>
  );
}

function Oven({ o }: { o: InteriorObject }) {
  const brick = surface(o.material ?? "brick", o.color ?? "#9a4a2c");
  if (o.variant === "tandoor") {
    const r = Math.min(o.w, o.d) / 2;
    return (
      <group>
        <mesh material={brick} position={[0, 0.45, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[r * 0.7, r, 0.9, 28]} />
        </mesh>
        <mesh material={extra.soot} position={[0, 0.905, 0]}>
          <circleGeometry args={[r * 0.4, 24]} />
        </mesh>
        <mesh material={extra.fire} position={[0, 0.88, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[r * 0.3, 24]} />
        </mesh>
      </group>
    );
  }
  const baseH = 0.95;
  const r = o.w / 2;
  const domeH = Math.max(0.5, o.h - baseH - 0.35);
  return (
    <group>
      <mesh material={surface("stone", "#8d867c")} position={[0, baseH / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[o.w + 0.1, baseH, o.d]} />
      </mesh>
      <mesh material={brick} position={[0, baseH, 0]} scale={[1, domeH / r, o.d / o.w]} castShadow receiveShadow>
        <sphereGeometry args={[r, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />
      </mesh>
      {/* mouth: a dark arch with the fire glowing inside */}
      <group position={[0, baseH, o.d / 2 - 0.08]}>
        <mesh material={extra.soot} position={[0, 0.22, 0.02]}>
          <boxGeometry args={[0.6, 0.44, 0.2]} />
        </mesh>
        <mesh material={extra.fire} position={[0, 0.12, 0.08]}>
          <planeGeometry args={[0.46, 0.2]} />
        </mesh>
        <mesh material={brick} position={[0, 0.46, 0.1]} rotation={[0, 0, 0]}>
          <torusGeometry args={[0.32, 0.06, 8, 20, Math.PI]} />
        </mesh>
      </group>
      <mesh material={extra.black} position={[-r * 0.2, baseH + domeH + 0.15, -o.d * 0.1]} castShadow>
        <cylinderGeometry args={[0.1, 0.12, 0.5, 14]} />
      </mesh>
      {/* stacked firewood under the hearth */}
      {[0, 1, 2].map((row) =>
        [0, 1, 2, 3].map((i) => (
          <mesh key={`${row}${i}`} material={shared.chairWood} position={[-0.3 + i * 0.2 + (row % 2) * 0.1, 0.12 + row * 0.13, o.d / 2 + 0.02]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.055, 0.055, 0.5, 8]} />
          </mesh>
        )),
      )}
    </group>
  );
}

const FISH = ["#ff8a3c", "#ffd04a", "#4ac0ff", "#ff5a5a", "#f4f1ea"];

function Aquarium({ o }: { o: InteriorObject }) {
  const cabinet = surface(o.material ?? "walnut", "#3f2716");
  const baseH = 0.75;
  const tankH = Math.max(0.4, o.h - baseH - 0.08);
  const fish = useMemo(
    () => Array.from({ length: 9 }, (_, i) => ({ x: (((i * 37) % 17) / 17 - 0.5) * (o.w - 0.4), y: 0.25 + (((i * 23) % 11) / 11) * (tankH - 0.45), z: (((i * 13) % 7) / 7 - 0.5) * (o.d - 0.25), c: FISH[i % FISH.length], dir: i % 2 ? 1 : -1 })),
    [o.w, o.d, tankH],
  );
  return (
    <group>
      <mesh material={cabinet} position={[0, baseH / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[o.w, baseH, o.d]} />
      </mesh>
      <group position={[0, baseH, 0]}>
        <mesh material={extra.sand} position={[0, 0.05, 0]}>
          <boxGeometry args={[o.w - 0.06, 0.1, o.d - 0.06]} />
        </mesh>
        <mesh material={extra.water} position={[0, tankH / 2, 0]}>
          <boxGeometry args={[o.w - 0.06, tankH - 0.04, o.d - 0.06]} />
        </mesh>
        <mesh material={extra.glassware} position={[0, tankH / 2, 0]}>
          <boxGeometry args={[o.w, tankH, o.d]} />
        </mesh>
        {[-0.38, -0.12, 0.2, 0.36].map((k, i) => (
          <mesh key={i} position={[k * o.w, 0.1 + (0.3 + (i % 2) * 0.15) / 2, (i % 2 ? -1 : 1) * o.d * 0.15]} castShadow>
            <coneGeometry args={[0.07, 0.3 + (i % 2) * 0.15, 5]} />
            <meshStandardMaterial color="#3f8a4a" roughness={0.7} />
          </mesh>
        ))}
        {fish.map((f, i) => (
          <mesh key={i} position={[f.x, f.y, f.z]} rotation={[0, 0, (f.dir * Math.PI) / 2]}>
            <coneGeometry args={[0.04, 0.13, 6]} />
            <meshStandardMaterial color={f.c} emissive={f.c} emissiveIntensity={0.25} roughness={0.4} />
          </mesh>
        ))}
        <mesh material={extra.black} position={[0, tankH + 0.04, 0]}>
          <boxGeometry args={[o.w + 0.02, 0.08, o.d + 0.02]} />
        </mesh>
      </group>
    </group>
  );
}

/** The Chinese fishing net of Fort Kochi: a cantilevered timber frame with a square net, weighted with stones. */
function FishingNet({ o }: { o: InteriorObject }) {
  const pole = surface("wood", o.color ?? "#6b5236");
  const W = o.w;
  const H = o.h;
  const back = -o.d / 2 + 0.3;
  const tip: [number, number, number] = [0, H, o.d / 2];
  const netGeo = useMemo(() => {
    const g = new THREE.PlaneGeometry(W * 0.8, W * 0.8, 10, 10);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) / (W * 0.4);
      const y = pos.getY(i) / (W * 0.4);
      pos.setZ(i, -(1 - x * x) * (1 - y * y) * 0.35); // sags in the middle
    }
    g.computeVertexNormals();
    return g;
  }, [W]);
  useEffect(() => () => netGeo.dispose(), [netGeo]);
  const netY = H * 0.42;
  const corners: [number, number][] = [
    [-W * 0.4, o.d / 2 - W * 0.4],
    [W * 0.4, o.d / 2 - W * 0.4],
    [-W * 0.4, o.d / 2 + W * 0.4],
    [W * 0.4, o.d / 2 + W * 0.4],
  ];
  return (
    <group>
      <mesh material={surface("stone", "#7d776d")} position={[0, 0.12, back]} castShadow receiveShadow>
        <boxGeometry args={[0.9, 0.24, 0.7]} />
      </mesh>
      {/* the A-frame boom leaning out over the water */}
      <Rod a={[-0.3, 0.24, back]} b={tip} r={0.045} material={pole} />
      <Rod a={[0.3, 0.24, back]} b={tip} r={0.045} material={pole} />
      <Rod a={[0, 0.24, back - 0.1]} b={[0, H * 0.75, back - 0.4]} r={0.035} material={pole} />
      {/* spreader poles holding the net */}
      <Rod a={[corners[0][0], netY, corners[0][1]]} b={[corners[3][0], netY, corners[3][1]]} r={0.02} material={pole} />
      <Rod a={[corners[1][0], netY, corners[1][1]]} b={[corners[2][0], netY, corners[2][1]]} r={0.02} material={pole} />
      {corners.map(([x, z], i) => (
        <Rod key={i} a={tip} b={[x, netY, z]} r={0.006} material={extra.rope} />
      ))}
      <mesh geometry={netGeo} material={extra.net} position={[0, netY, o.d / 2]} rotation={[-Math.PI / 2, 0, 0]} />
      {/* counterweight ropes with hanging stones */}
      {[-0.2, 0, 0.2].map((x, i) => (
        <group key={i}>
          <Rod a={[x * 0.5, H * 0.72, back - 0.38]} b={[x, H * 0.35 - i * 0.12, back - 0.6]} r={0.006} material={extra.rope} />
          <mesh material={surface("stone", "#8d867c")} position={[x, H * 0.35 - i * 0.12 - 0.08, back - 0.6]} castShadow>
            <dodecahedronGeometry args={[0.09, 0]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Nilavilakku: the tall brass oil lamp lit at the entrance of Kerala homes and restaurants. */
function OilLamp({ o }: { o: InteriorObject }) {
  const brass = surface("brass", o.color ?? "#c6a15b");
  const h = o.h;
  const r = Math.min(o.w, o.d) / 2;
  const geo = useMemo(() => {
    const prof: [number, number][] = [
      [0, 0],
      [1, 0],
      [0.95, 0.03],
      [0.55, 0.06],
      [0.18, 0.12],
      [0.1, 0.2],
      [0.16, 0.24],
      [0.08, 0.28],
      [0.07, 0.6],
      [0.14, 0.63],
      [0.07, 0.66],
      [0.07, 0.86],
      [0.12, 0.88],
      [0.7, 0.9],
      [0.75, 0.94],
      [0.6, 0.95],
      [0.1, 0.97],
      [0.06, 1],
    ];
    return new THREE.LatheGeometry(
      prof.map(([x, y]) => new THREE.Vector2(x * r, y * (h - 0.1))),
      32,
    );
  }, [r, h]);
  useEffect(() => () => geo.dispose(), [geo]);
  const bowl = (h - 0.1) * 0.95;
  return (
    <group>
      <mesh geometry={geo} material={brass} castShadow receiveShadow />
      {Array.from({ length: 5 }, (_, i) => {
        const a = (i / 5) * Math.PI * 2;
        return (
          <mesh key={i} material={extra.flame} position={[Math.cos(a) * r * 0.62, bowl + 0.05, Math.sin(a) * r * 0.62]}>
            <coneGeometry args={[0.014, 0.06, 8]} />
          </mesh>
        );
      })}
      {/* the crowning finial */}
      <mesh material={brass} position={[0, h - 0.04, 0]} castShadow>
        <coneGeometry args={[0.05, 0.12, 12]} />
      </mesh>
    </group>
  );
}

function Lantern({ o, ceiling }: { o: InteriorObject; ceiling: number }) {
  const drop = Math.min(o.h, ceiling - 2);
  const y = ceiling - drop;
  const paper = o.variant !== "brass";
  const r = Math.min(o.w, o.d) / 2;
  const paperMat = useMemo(() => {
    const m = extra.paper.clone();
    if (o.color) {
      m.color.set(o.color);
      m.emissive.set(o.color);
    }
    return m;
  }, [o.color]);
  useEffect(() => () => paperMat.dispose(), [paperMat]);
  const brass = surface("brass", o.color && !paper ? o.color : "#c6a15b");
  return (
    <group>
      <mesh material={shared.frame} position={[0, ceiling - drop / 2, 0]}>
        <cylinderGeometry args={[0.006, 0.006, drop, 4]} />
      </mesh>
      {paper ? (
        <group position={[0, y - r * 0.8, 0]}>
          <mesh material={paperMat} scale={[1, 0.8, 1]}>
            <sphereGeometry args={[r, 24, 16]} />
          </mesh>
          {[-1, 1].map((k) => (
            <mesh key={k} material={shared.brass} position={[0, k * r * 0.78, 0]}>
              <cylinderGeometry args={[r * 0.45, r * 0.45, 0.05, 20]} />
            </mesh>
          ))}
          <mesh material={paperMat} position={[0, -r * 0.8 - 0.14, 0]}>
            <cylinderGeometry args={[0.015, 0.03, 0.22, 6]} />
          </mesh>
        </group>
      ) : (
        <group position={[0, y - 0.25, 0]}>
          <mesh material={shared.shade} position={[0, 0, 0]}>
            <cylinderGeometry args={[r * 0.55, r * 0.55, 0.36, 6]} />
          </mesh>
          {Array.from({ length: 6 }, (_, i) => {
            const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
            return (
              <mesh key={i} material={brass} position={[Math.cos(a) * r * 0.55, 0, Math.sin(a) * r * 0.55]}>
                <boxGeometry args={[0.025, 0.4, 0.025]} />
              </mesh>
            );
          })}
          <mesh material={brass} position={[0, 0.24, 0]} castShadow>
            <coneGeometry args={[r * 0.68, 0.2, 6]} />
          </mesh>
          <mesh material={brass} position={[0, -0.2, 0]}>
            <cylinderGeometry args={[r * 0.6, r * 0.4, 0.05, 6]} />
          </mesh>
        </group>
      )}
    </group>
  );
}

/** Height at which a light fixture's bulb sits (for its point light). */
function bulbY(o: InteriorObject, ceiling: number): number {
  if (o.type === "pendant" || o.type === "chandelier") return ceiling - Math.min(o.h, ceiling - 1.9) - 0.1;
  if (o.type === "floorLamp") return o.h - 0.12;
  if (o.type === "lantern") return ceiling - Math.min(o.h, ceiling - 2) - 0.3;
  if (o.type === "oilLamp") return o.h + 0.1;
  if (o.type === "oven") return 1.1;
  return 2.05;
}

function Piece({ o, ceiling }: { o: InteriorObject; ceiling: number }) {
  switch (o.type) {
    case "sofa":
      return <Sofa o={o} />;
    case "booth":
      return <Booth o={o} />;
    case "reception":
      return <Reception o={o} />;
    case "plant":
      return <Plant o={o} />;
    case "vase":
      return <Vase o={o} />;
    case "art":
      return <Art o={o} />;
    case "column":
      return <Column o={o} />;
    case "divider":
      return <Divider o={o} />;
    case "counter":
      return <Counter o={o} />;
    case "shelf":
      return <Shelf o={o} />;
    case "oven":
      return <Oven o={o} />;
    case "aquarium":
      return <Aquarium o={o} />;
    case "fishingNet":
      return <FishingNet o={o} />;
    case "oilLamp":
      return <OilLamp o={o} />;
    case "lantern":
      return <Lantern o={o} ceiling={ceiling} />;
    case "pendant":
    case "chandelier":
    case "floorLamp":
    case "wallSconce":
      return <Fixture o={o} ceiling={ceiling} />;
    default:
      return null;
  }
}

function selectionHeight(o: InteriorObject, ceiling: number): { y: number; h: number } {
  if (o.type === "pendant" || o.type === "chandelier") {
    const drop = Math.min(o.h, ceiling - 1.9);
    return { y: ceiling - drop / 2, h: drop };
  }
  if (o.type === "lantern") {
    const drop = Math.min(o.h, ceiling - 2);
    return { y: ceiling - drop / 2, h: drop };
  }
  if (o.type === "art") return { y: 1.6, h: o.h };
  if (o.type === "wallSconce") return { y: 2, h: o.h };
  return { y: o.h / 2, h: o.h };
}

function ObjectNode({ o, ceiling, editable, selected, onSelect }: { o: InteriorObject; ceiling: number; editable: boolean; selected: boolean; onSelect: (id: string) => void }) {
  const [hover, setHover] = useState(false);
  useCursor(editable && hover, "pointer", "auto");
  const sel = selected ? selectionHeight(o, ceiling) : null;
  return (
    <group
      name={`obj-${o.id}`}
      position={[o.x, 0, o.z]}
      rotation={[0, threeRotY(o.rot), 0]}
      onClick={
        editable
          ? (e) => {
              e.stopPropagation();
              onSelect(o.id);
            }
          : undefined
      }
      onPointerOver={editable ? () => setHover(true) : undefined}
      onPointerOut={editable ? () => setHover(false) : undefined}
    >
      <Piece o={o} ceiling={ceiling} />
      {sel ? <SelectBox w={o.w} h={sel.h} d={o.d} y={sel.y} /> : null}
    </group>
  );
}

/* ---------------- interior root ---------------- */

export function Interior3D({
  doc,
  width,
  depth,
  editable,
  selectedObjectId = null,
  onSelectObject,
  onChangeObject,
  transformMode = "translate",
}: { doc: InteriorDoc; width: number; depth: number; editable: boolean } & InteriorEditProps) {
  const ceiling = doc.room.wallHeight;
  const walls = doc.objects.filter((o) => isWallType(o.type));
  const openingsByWall = useMemo(() => {
    const m = new Map<string, InteriorObject[]>();
    for (const o of doc.objects) if (catalog(o.type).opening && o.wallId) m.set(o.wallId, [...(m.get(o.wallId) ?? []), o]);
    return m;
  }, [doc.objects]);
  const pieces = doc.objects.filter((o) => !isWallType(o.type) && !catalog(o.type).opening);
  // Signature lights (an oven's fire, oil lamps) win the limited point-light budget over ceiling fixtures.
  const priority = (o: InteriorObject) => (o.type === "oven" ? 0 : o.type === "oilLamp" ? 1 : 2);
  const lights = pieces
    .filter((o) => catalog(o.type).light)
    .sort((a, b) => priority(a) - priority(b))
    .slice(0, MAX_LIGHTS);
  const palette = stylePalette(doc.room.style);
  const lightOf = (o: InteriorObject): { color: string; intensity: number; distance: number } => {
    if (o.type === "oven") return { color: "#ff7a2a", intensity: 6, distance: 5 };
    if (o.type === "oilLamp") return { color: "#ffaa55", intensity: 1.2, distance: 3 };
    if (o.type === "lantern" && o.variant !== "brass") return { color: "#ff7a50", intensity: 4, distance: 7 };
    if (o.type === "chandelier") return { color: palette.light, intensity: 7, distance: 7 };
    return { color: palette.light, intensity: 4, distance: 7 };
  };
  const select = (id: string) => onSelectObject?.(id);

  // Gizmo target: the selected object's group (walls and free-standing pieces; openings slide via the panel/2D).
  const scene = useThree((s) => s.scene);
  const [target, setTarget] = useState<THREE.Object3D | null>(null);
  const selected = doc.objects.find((o) => o.id === selectedObjectId);
  const gizmo = editable && selected && !catalog(selected.type).opening;
  useEffect(() => {
    setTarget(gizmo && selected ? scene.getObjectByName(`obj-${selected.id}`) ?? null : null);
  }, [gizmo, selected, scene, doc]);

  return (
    <group>
      <Floor doc={doc} width={width} depth={depth} />
      {walls.map((w) => (
        <Wall key={w.id} wall={w} openings={openingsByWall.get(w.id) ?? []} editable={editable} selectedId={selectedObjectId} onSelect={select} />
      ))}
      {pieces.map((o) => (
        <ObjectNode key={o.id} o={o} ceiling={ceiling} editable={editable} selected={o.id === selectedObjectId} onSelect={select} />
      ))}
      {lights.map((o) => {
        const l = lightOf(o);
        return <pointLight key={o.id} position={[o.x, bulbY(o, ceiling), o.z]} intensity={l.intensity} distance={l.distance} decay={1.8} color={l.color} />;
      })}
      {gizmo && target && selected ? (
        <TransformControls
          object={target}
          mode={transformMode}
          showY={transformMode === "rotate"}
          showX={transformMode === "translate"}
          showZ={transformMode === "translate"}
          translationSnap={0.1}
          rotationSnap={Math.PI / 12}
          size={0.8}
          onMouseUp={() => {
            const p = target.position;
            const rot = Math.round(((-target.rotation.y * 180) / Math.PI) * 100) / 100;
            onChangeObject?.(selected.id, { x: Math.round(p.x * 100) / 100, z: Math.round(p.z * 100) / 100, rot });
          }}
        />
      ) : null}
    </group>
  );
}
