// Shared three.js materials and procedural textures for the 3D floor plan. Everything is generated
// in the browser (the CSP allows only same-origin assets), and cached so repeated objects share GPU data.
// Imported only from lazily loaded 3D modules.

import * as THREE from "three";
import { type FloorMaterial, type InteriorStyle, type ObjectMaterial } from "@/lib/interior/catalog";

function rng(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function canvas(size = 1024): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  return [c, c.getContext("2d")!];
}

function planks(g: CanvasRenderingContext2D, size: number, hue: number, light: number, rnd: () => number) {
  const rows = 8;
  const h = size / rows;
  for (let r = 0; r < rows; r++) {
    let x = -rnd() * 400;
    while (x < size) {
      const len = 260 + rnd() * 320;
      g.fillStyle = `hsl(${hue + rnd() * 6}, ${36 + rnd() * 10}%, ${light + rnd() * 8}%)`;
      g.fillRect(x, r * h, len, h);
      for (let i = 0; i < 14; i++) {
        g.strokeStyle = `rgba(30, 16, 8, ${0.04 + rnd() * 0.08})`;
        g.lineWidth = 1 + rnd() * 1.5;
        g.beginPath();
        const y0 = r * h + rnd() * h;
        g.moveTo(x, y0);
        g.bezierCurveTo(x + len * 0.3, y0 + (rnd() - 0.5) * 10, x + len * 0.7, y0 + (rnd() - 0.5) * 10, x + len, y0 + (rnd() - 0.5) * 6);
        g.stroke();
      }
      g.fillStyle = "rgba(12, 6, 2, 0.5)";
      g.fillRect(x, r * h, 2, h);
      x += len;
    }
    g.fillStyle = "rgba(12, 6, 2, 0.55)";
    g.fillRect(0, r * h, size, 2);
  }
}

function herringbone(g: CanvasRenderingContext2D, size: number, rnd: () => number) {
  g.fillStyle = "#3a2414";
  g.fillRect(0, 0, size, size);
  const L = 128;
  const W = 32;
  for (let y = -L; y < size + L; y += W * 2) {
    for (let x = -L; x < size + L; x += L) {
      for (const flip of [0, 1]) {
        g.save();
        g.translate(x + (flip ? W : 0), y + (flip ? 0 : 0));
        g.rotate(flip ? -Math.PI / 4 : Math.PI / 4);
        g.fillStyle = `hsl(${28 + rnd() * 6}, ${40 + rnd() * 8}%, ${34 + rnd() * 9}%)`;
        g.fillRect(0, 0, L - 3, W - 3);
        g.restore();
      }
    }
  }
}

function tiles(g: CanvasRenderingContext2D, size: number, base: string, vein: string, rnd: () => number) {
  const n = 4;
  const t = size / n;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      g.fillStyle = base;
      g.fillRect(i * t, j * t, t, t);
      g.globalAlpha = 0.08 + rnd() * 0.08;
      g.fillStyle = "#000";
      g.fillRect(i * t, j * t, t, t);
      g.globalAlpha = 1;
      for (let v = 0; v < 5; v++) {
        g.strokeStyle = vein;
        g.globalAlpha = 0.15 + rnd() * 0.25;
        g.lineWidth = 0.6 + rnd() * 1.6;
        g.beginPath();
        let px = i * t + rnd() * t;
        let py = j * t;
        g.moveTo(px, py);
        while (py < (j + 1) * t) {
          px += (rnd() - 0.5) * 40;
          py += 12 + rnd() * 20;
          g.lineTo(px, py);
        }
        g.stroke();
        g.globalAlpha = 1;
      }
      g.strokeStyle = "rgba(0,0,0,0.25)";
      g.lineWidth = 2;
      g.strokeRect(i * t, j * t, t, t);
    }
}

function speckle(g: CanvasRenderingContext2D, size: number, base: string, dots: string[], count: number, maxR: number, rnd: () => number) {
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < count; i++) {
    g.fillStyle = dots[Math.floor(rnd() * dots.length)];
    g.globalAlpha = 0.5 + rnd() * 0.5;
    g.beginPath();
    g.arc(rnd() * size, rnd() * size, 0.5 + rnd() * maxR, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
}

/** Kerala red-oxide floor: polished, deep red, softly mottled, laid in large squares. */
function redOxide(g: CanvasRenderingContext2D, size: number, rnd: () => number) {
  g.fillStyle = "#5e1f16";
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 260; i++) {
    const r = 20 + rnd() * 90;
    const x = rnd() * size;
    const y = rnd() * size;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    const tone = rnd() > 0.5 ? "104, 34, 22" : "70, 20, 12";
    grad.addColorStop(0, `rgba(${tone}, ${0.12 + rnd() * 0.12})`);
    grad.addColorStop(1, `rgba(${tone}, 0)`);
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  g.strokeStyle = "rgba(40, 10, 6, 0.45)";
  g.lineWidth = 2;
  for (let k = 0; k <= 2; k++) {
    g.beginPath();
    g.moveTo((k * size) / 2, 0);
    g.lineTo((k * size) / 2, size);
    g.moveTo(0, (k * size) / 2);
    g.lineTo(size, (k * size) / 2);
    g.stroke();
  }
}

/** Patterned cement tiles (the Athangudi / Malabar kind): a four-petal motif in each tile. */
function cementTiles(g: CanvasRenderingContext2D, size: number, rnd: () => number) {
  const n = 4;
  const t = size / n;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const x = i * t;
      const y = j * t;
      g.fillStyle = "#dccdb2";
      g.fillRect(x, y, t, t);
      g.fillStyle = "#b9785a";
      for (const [cx, cy] of [
        [x, y],
        [x + t, y],
        [x, y + t],
        [x + t, y + t],
      ]) {
        g.beginPath();
        g.arc(cx, cy, t * 0.2, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = "#5f7a68";
      g.save();
      g.translate(x + t / 2, y + t / 2);
      for (let k = 0; k < 4; k++) {
        g.rotate(Math.PI / 2);
        g.beginPath();
        g.ellipse(0, -t * 0.17, t * 0.08, t * 0.17, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = "#c79a3e";
      g.beginPath();
      g.arc(0, 0, t * 0.07, 0, Math.PI * 2);
      g.fill();
      g.restore();
      g.globalAlpha = 0.05 + rnd() * 0.06;
      g.fillStyle = "#000";
      g.fillRect(x, y, t, t);
      g.globalAlpha = 1;
      g.strokeStyle = "rgba(60, 40, 20, 0.35)";
      g.lineWidth = 3;
      g.strokeRect(x, y, t, t);
    }
}

function checker(g: CanvasRenderingContext2D, size: number, rnd: () => number) {
  const n = 6;
  const t = size / n;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const dark = (i + j) % 2 === 1;
      g.fillStyle = dark ? `hsl(25, 8%, ${15 + rnd() * 3}%)` : `hsl(38, 22%, ${84 + rnd() * 4}%)`;
      g.fillRect(i * t, j * t, t, t);
    }
  g.strokeStyle = "rgba(0,0,0,0.25)";
  g.lineWidth = 2;
  for (let k = 0; k <= n; k++) {
    g.beginPath();
    g.moveTo(k * t, 0);
    g.lineTo(k * t, size);
    g.moveTo(0, k * t);
    g.lineTo(size, k * t);
    g.stroke();
  }
}

const floorCache = new Map<FloorMaterial, { map: THREE.CanvasTexture; roughness: number; metalness: number; tile: number }>();

/** Floor texture + surface properties for a floor material; `tile` is the world size (m) of one texture repeat. */
export function floorSurface(kind: FloorMaterial) {
  const hit = floorCache.get(kind);
  if (hit) return hit;
  const [c, g] = canvas();
  const rnd = rng(7 + kind.length * 31);
  let roughness = 0.6;
  let metalness = 0.02;
  let tile = 4;
  switch (kind) {
    case "oak":
      planks(g, 1024, 30, 34, rnd);
      tile = 2.4;
      break;
    case "walnut":
      planks(g, 1024, 22, 20, rnd);
      roughness = 0.5;
      tile = 2.4;
      break;
    case "herringbone":
      herringbone(g, 1024, rnd);
      tile = 4;
      roughness = 0.5;
      break;
    case "marble":
      tiles(g, 1024, "#e9e4dc", "#8d8578", rnd);
      roughness = 0.18;
      metalness = 0.05;
      tile = 3.2;
      break;
    case "terrazzo":
      speckle(g, 1024, "#d9d1c4", ["#8f3d22", "#3f7a46", "#2b2622", "#c6a15b", "#ffffff"], 2600, 4, rnd);
      roughness = 0.3;
      tile = 3;
      break;
    case "concrete":
      speckle(g, 1024, "#8d8a85", ["#7a7772", "#9b9893", "#6f6c68"], 9000, 2, rnd);
      roughness = 0.75;
      tile = 5;
      break;
    case "redoxide":
      redOxide(g, 1024, rnd);
      roughness = 0.38;
      metalness = 0.04;
      tile = 4;
      break;
    case "cement":
      cementTiles(g, 1024, rnd);
      roughness = 0.4;
      tile = 1.6;
      break;
    case "checker":
      checker(g, 1024, rnd);
      roughness = 0.25;
      tile = 2.4;
      break;
    case "carpet":
      speckle(g, 1024, "#5b2a1d", ["#4a2218", "#6b3324", "#3d1c14"], 20000, 1.2, rnd);
      roughness = 1;
      metalness = 0;
      tile = 2;
      break;
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const v = { map, roughness, metalness, tile };
  floorCache.set(kind, v);
  return v;
}

const SURFACE: Record<ObjectMaterial, { roughness: number; metalness: number; opacity?: number }> = {
  wood: { roughness: 0.55, metalness: 0.03 },
  walnut: { roughness: 0.45, metalness: 0.05 },
  oak: { roughness: 0.55, metalness: 0.03 },
  fabric: { roughness: 0.95, metalness: 0 },
  leather: { roughness: 0.45, metalness: 0.02 },
  velvet: { roughness: 0.85, metalness: 0 },
  marble: { roughness: 0.15, metalness: 0.05 },
  metal: { roughness: 0.35, metalness: 0.85 },
  brass: { roughness: 0.3, metalness: 0.9 },
  glass: { roughness: 0.05, metalness: 0, opacity: 0.35 },
  plaster: { roughness: 0.92, metalness: 0 },
  brick: { roughness: 0.9, metalness: 0 },
  stone: { roughness: 0.7, metalness: 0.02 },
  concrete: { roughness: 0.8, metalness: 0 },
  ceramic: { roughness: 0.25, metalness: 0.02 },
};

const matCache = new Map<string, THREE.MeshStandardMaterial>();

/** Shared material for an object surface (do not mutate: use `fadeable` for per-object opacity). */
export function surface(material: ObjectMaterial | undefined, color: string): THREE.MeshStandardMaterial {
  const key = `${material ?? "wood"}|${color}`;
  const hit = matCache.get(key);
  if (hit) return hit;
  const s = SURFACE[material ?? "wood"];
  const m =
    material === "glass"
      ? new THREE.MeshPhysicalMaterial({ color, roughness: s.roughness, metalness: 0, transparent: true, opacity: s.opacity, clearcoat: 1, depthWrite: false })
      : new THREE.MeshStandardMaterial({ color, roughness: s.roughness, metalness: s.metalness });
  matCache.set(key, m);
  return m;
}

/** Window glass: thin, slightly tinted and reflective (uses the scene environment for reflections). */
export const glass = new THREE.MeshPhysicalMaterial({
  color: "#cfe3ea",
  roughness: 0.04,
  metalness: 0,
  transparent: true,
  opacity: 0.22,
  clearcoat: 1,
  clearcoatRoughness: 0.05,
  envMapIntensity: 1.6,
  depthWrite: false,
  side: THREE.DoubleSide,
});

export const shared = {
  walnut: new THREE.MeshStandardMaterial({ color: "#6e4527", roughness: 0.45, metalness: 0.05 }),
  walnutDark: new THREE.MeshStandardMaterial({ color: "#3f2716", roughness: 0.6 }),
  brass: new THREE.MeshStandardMaterial({ color: "#c6a15b", roughness: 0.3, metalness: 0.85 }),
  cushion: new THREE.MeshStandardMaterial({ color: "#8f3d22", roughness: 0.85 }),
  chairWood: new THREE.MeshStandardMaterial({ color: "#5a371f", roughness: 0.55 }),
  frame: new THREE.MeshStandardMaterial({ color: "#2b2622", roughness: 0.5, metalness: 0.4 }),
  soil: new THREE.MeshStandardMaterial({ color: "#2a1d14", roughness: 1 }),
  bulb: new THREE.MeshStandardMaterial({ color: "#fff2d6", emissive: "#ffcf8a", emissiveIntensity: 2.2, roughness: 0.4 }),
  shade: new THREE.MeshStandardMaterial({ color: "#f3e6cf", emissive: "#ffb766", emissiveIntensity: 0.35, roughness: 0.8, side: THREE.DoubleSide }),
};

/* ---------------- wall finishes ---------------- */

function shade(hex: string, k: number): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.max(0, Math.min(1, hsl.l * k)));
  return `#${c.getHexString()}`;
}

const wallCache = new Map<string, THREE.MeshStandardMaterial>();

/**
 * Wall material with a real finish (brick courses, timber boards, stone blocks or lightly mottled
 * plaster), in the wall's colour. Textures repeat in metres: wall geometry UVs are in metres.
 */
export function wallSurface(material: ObjectMaterial, color: string): THREE.MeshStandardMaterial {
  const key = `${material}|${color}`;
  const hit = wallCache.get(key);
  if (hit) return hit;
  if (material === "glass" || material === "metal" || material === "marble") {
    const m = surface(material, color).clone();
    wallCache.set(key, m);
    return m;
  }
  const [c, g] = canvas(512);
  const rnd = rng(11 + material.length * 17 + parseInt(color.slice(1), 16) % 997);
  let tile = 2;
  let roughness = 0.9;
  if (material === "brick") {
    tile = 1.6; // 512 px = 1.6 m: 24 courses of ~6.5 cm
    g.fillStyle = shade(color, 0.55);
    g.fillRect(0, 0, 512, 512);
    const rows = 24;
    const h = 512 / rows;
    const w = h * 3.2;
    for (let r = 0; r < rows; r++) {
      for (let x = r % 2 ? -w / 2 : 0; x < 512; x += w) {
        g.fillStyle = shade(color, 0.82 + rnd() * 0.36);
        g.fillRect(x + 1.5, r * h + 1.5, w - 3, h - 3);
      }
    }
  } else if (material === "wood" || material === "walnut" || material === "oak") {
    tile = 1.2;
    roughness = 0.6;
    const boards = 8;
    const bw = 512 / boards;
    for (let i = 0; i < boards; i++) {
      g.fillStyle = shade(color, 0.85 + rnd() * 0.3);
      g.fillRect(i * bw, 0, bw, 512);
      for (let k = 0; k < 10; k++) {
        g.strokeStyle = `rgba(20, 10, 4, ${0.05 + rnd() * 0.08})`;
        g.lineWidth = 1 + rnd();
        g.beginPath();
        const x0 = i * bw + rnd() * bw;
        g.moveTo(x0, 0);
        g.bezierCurveTo(x0 + (rnd() - 0.5) * 8, 170, x0 + (rnd() - 0.5) * 8, 340, x0 + (rnd() - 0.5) * 6, 512);
        g.stroke();
      }
      g.fillStyle = "rgba(10, 5, 2, 0.5)";
      g.fillRect(i * bw, 0, 2, 512);
    }
  } else if (material === "stone") {
    tile = 2.4;
    roughness = 0.75;
    g.fillStyle = shade(color, 0.6);
    g.fillRect(0, 0, 512, 512);
    const rows = 6;
    const h = 512 / rows;
    for (let r = 0; r < rows; r++) {
      let x = -rnd() * 80;
      while (x < 512) {
        const w = 90 + rnd() * 90;
        g.fillStyle = shade(color, 0.85 + rnd() * 0.25);
        g.fillRect(x + 3, r * h + 3, w - 6, h - 6);
        x += w;
      }
    }
  } else {
    // plaster, concrete and anything else: a soft mottle so large walls do not look like flat CG
    tile = 3;
    g.fillStyle = color;
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 140; i++) {
      const r = 20 + rnd() * 70;
      const x = rnd() * 512;
      const y = rnd() * 512;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      const dark = rnd() > 0.5;
      grad.addColorStop(0, dark ? "rgba(0,0,0,0.035)" : "rgba(255,255,255,0.05)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grad;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1 / tile, 1 / tile);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const m = new THREE.MeshStandardMaterial({ map, roughness, metalness: 0 });
  wallCache.set(key, m);
  return m;
}

/* ---------------- wall art ---------------- */

const artCache = new Map<string, THREE.CanvasTexture>();

/** Painted canvas for a wall-art piece; `color` is the dominant colour of the piece. */
export function artTexture(variant: string, color: string): THREE.CanvasTexture {
  const key = `${variant}|${color}`;
  const hit = artCache.get(key);
  if (hit) return hit;
  const [c, g] = canvas(512);
  const rnd = rng(5 + variant.length * 13);
  const W = 512;
  const H = 512;
  if (variant === "mural") {
    // Kerala mural palette: ochre ground, red, green and black outlines, a stylised figure under an arch
    g.fillStyle = "#d9a441";
    g.fillRect(0, 0, W, H);
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(60, H);
    g.lineTo(60, 200);
    g.quadraticCurveTo(W / 2, 20, W - 60, 200);
    g.lineTo(W - 60, H);
    g.fill();
    g.fillStyle = "#2f6b4a";
    for (let i = 0; i < 9; i++) {
      g.beginPath();
      g.ellipse(40 + i * 54, H - 40, 26, 60, (i % 2 ? 1 : -1) * 0.5, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = "#f2d27a";
    g.beginPath();
    g.arc(W / 2, 210, 58, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#3a6b9a";
    g.beginPath();
    g.moveTo(W / 2 - 90, H - 60);
    g.quadraticCurveTo(W / 2, 250, W / 2 + 90, H - 60);
    g.fill();
    g.strokeStyle = "#1d140c";
    g.lineWidth = 6;
    g.beginPath();
    g.arc(W / 2, 210, 58, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.arc(W / 2, 210, 92, Math.PI, 0);
    g.stroke();
    g.strokeStyle = "#7a1f16";
    g.lineWidth = 14;
    g.strokeRect(10, 10, W - 20, H - 20);
  } else if (variant === "ink") {
    g.fillStyle = color;
    g.fillRect(0, 0, W, H);
    for (let layer = 0; layer < 3; layer++) {
      g.fillStyle = `rgba(30, 30, 34, ${0.18 + layer * 0.22})`;
      g.beginPath();
      g.moveTo(0, H);
      let x = 0;
      const base = 260 + layer * 70;
      g.lineTo(0, base);
      while (x < W) {
        x += 40 + rnd() * 60;
        g.lineTo(x, base - 40 - rnd() * (140 - layer * 30));
        x += 30 + rnd() * 40;
        g.lineTo(x, base + rnd() * 20);
      }
      g.lineTo(W, H);
      g.fill();
    }
    g.fillStyle = "#b3261e";
    g.beginPath();
    g.arc(W - 90, 100, 38, 0, Math.PI * 2);
    g.fill();
    g.fillRect(40, 60, 26, 26);
  } else if (variant === "chalkboard") {
    g.fillStyle = color;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = "rgba(240, 236, 226, 0.85)";
    g.fillStyle = "rgba(240, 236, 226, 0.88)";
    g.lineWidth = 4;
    g.fillRect(150, 50, 212, 8);
    for (let col = 0; col < 2; col++) {
      for (let r = 0; r < 6; r++) {
        const y = 110 + r * 58;
        const x = 40 + col * 240;
        g.fillRect(x, y, 110 + rnd() * 50, 7);
        g.fillRect(x + 190, y, 30, 7);
        g.globalAlpha = 0.45;
        g.fillRect(x, y + 18, 80 + rnd() * 50, 4);
        g.globalAlpha = 1;
      }
    }
    g.beginPath();
    g.arc(W / 2, H - 50, 22, 0, Math.PI);
    g.stroke();
  } else if (variant === "nautical") {
    g.fillStyle = color;
    g.fillRect(0, 0, W, H);
    g.fillStyle = "rgba(60, 110, 140, 0.35)";
    g.fillRect(0, 0, W, H);
    g.fillStyle = "#e2d3ad";
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(180, 120, 140, 300, 260, H);
    g.lineTo(0, H);
    g.fill();
    g.strokeStyle = "rgba(40, 60, 80, 0.4)";
    g.lineWidth = 1.5;
    for (let k = 1; k < 8; k++) {
      g.beginPath();
      g.moveTo((k * W) / 8, 0);
      g.lineTo((k * W) / 8, H);
      g.moveTo(0, (k * H) / 8);
      g.lineTo(W, (k * H) / 8);
      g.stroke();
    }
    g.strokeStyle = "#7a1f16";
    g.lineWidth = 3;
    g.save();
    g.translate(W * 0.68, H * 0.62);
    for (let k = 0; k < 16; k++) {
      g.rotate(Math.PI / 8);
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0, k % 4 === 0 ? 90 : 50);
      g.stroke();
    }
    g.restore();
  } else {
    // abstract: overlapping colour fields
    g.fillStyle = "#e9dcc6";
    g.fillRect(0, 0, W, H);
    g.fillStyle = color;
    g.fillRect(40, 60, 300, 260);
    g.fillStyle = shade(color, 0.6);
    g.beginPath();
    g.arc(340, 330, 120, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#2b2622";
    g.fillRect(60, 380, 220, 14);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  artCache.set(key, t);
  return t;
}

/* ---------------- per-theme furniture ---------------- */

export interface StylePalette {
  top: THREE.Material;
  legs: THREE.Material;
  chair: THREE.Material;
  cushion: THREE.Material;
  /** Tablecloth draped over the top, if the theme uses one. */
  cloth?: THREE.Material;
  /** What is laid at each seat. */
  setting: "plate" | "leaf" | "bowl" | "cup";
  /** Colour of the light from ceiling fixtures. */
  light: string;
}

function checkCloth(): THREE.MeshStandardMaterial {
  const [c, g] = canvas(256);
  g.fillStyle = "#f4efe6";
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = "rgba(168, 40, 32, 0.55)";
  for (let k = 0; k < 8; k++) {
    g.fillRect(k * 32, 0, 16, 256);
    g.fillRect(0, k * 32, 256, 16);
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 3);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.95 });
}

const std = (color: string, roughness = 0.55, metalness = 0.03) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const paletteCache = new Map<InteriorStyle, StylePalette>();

export function stylePalette(style: InteriorStyle | undefined): StylePalette {
  const key = style ?? "classic";
  const hit = paletteCache.get(key);
  if (hit) return hit;
  let p: StylePalette;
  switch (key) {
    case "kerala":
      p = { top: std("#4a2814", 0.4, 0.05), legs: std("#2e180c", 0.6), chair: std("#4a2814", 0.5), cushion: std("#8a2a1c", 0.85, 0), setting: "leaf", light: "#ffb86b" };
      break;
    case "coastal":
      p = { top: std("#c9b08a", 0.6), legs: std("#e8e4dc", 0.5), chair: std("#d9cdb6", 0.6), cushion: std("#2f4f6b", 0.85, 0), setting: "plate", light: "#ffe2bf" };
      break;
    case "garden":
      p = { top: std("#b08a5a", 0.55), legs: std("#6b4a2a", 0.6), chair: std("#a77b4f", 0.7), cushion: std("#4f6b3a", 0.9, 0), setting: "leaf", light: "#ffd9a8" };
      break;
    case "oriental":
      p = { top: std("#1f1714", 0.25, 0.1), legs: std("#1a1210", 0.3, 0.1), chair: std("#1f1714", 0.3, 0.1), cushion: std("#a3262a", 0.7, 0), setting: "bowl", light: "#ff9e6b" };
      break;
    case "trattoria":
      p = { top: std("#5a3a22", 0.5), legs: std("#2e1c10", 0.6), chair: std("#3f2716", 0.55), cushion: std("#3c5a3a", 0.85, 0), cloth: checkCloth(), setting: "plate", light: "#ffc27a" };
      break;
    case "cafe":
      p = { top: std("#b58a5e", 0.5), legs: std("#1f1d1b", 0.4, 0.7), chair: std("#26221f", 0.4, 0.6), cushion: std("#b8862f", 0.8, 0), setting: "cup", light: "#ffd3a0" };
      break;
    case "heritage":
      p = { top: std("#3a2010", 0.35, 0.05), legs: std("#2a160a", 0.5), chair: std("#4a2a18", 0.5), cushion: std("#a8641e", 0.85, 0), setting: "plate", light: "#ffbb70" };
      break;
    default:
      p = { top: shared.walnut, legs: shared.walnutDark, chair: shared.chairWood, cushion: shared.cushion, setting: "plate", light: "#ffc98f" };
  }
  paletteCache.set(key, p);
  return p;
}

/** Materials for table settings and signature pieces. */
export const extra = {
  porcelain: new THREE.MeshStandardMaterial({ color: "#f5f1ea", roughness: 0.2, metalness: 0 }),
  leaf: new THREE.MeshStandardMaterial({ color: "#3f8a3a", roughness: 0.5, side: THREE.DoubleSide }),
  glassware: new THREE.MeshPhysicalMaterial({ color: "#e8f2f4", roughness: 0.05, transparent: true, opacity: 0.35, depthWrite: false }),
  steel: new THREE.MeshStandardMaterial({ color: "#d4d6d8", roughness: 0.25, metalness: 0.9 }),
  copper: new THREE.MeshStandardMaterial({ color: "#b8693a", roughness: 0.3, metalness: 0.9 }),
  water: new THREE.MeshPhysicalMaterial({ color: "#3d8fb0", roughness: 0.1, transmission: 0, transparent: true, opacity: 0.55, emissive: "#0d4a66", emissiveIntensity: 0.6, depthWrite: false }),
  sand: new THREE.MeshStandardMaterial({ color: "#d9c79a", roughness: 1 }),
  fire: new THREE.MeshStandardMaterial({ color: "#ffb35a", emissive: "#ff7a1f", emissiveIntensity: 3, roughness: 0.6 }),
  flame: new THREE.MeshStandardMaterial({ color: "#ffd27a", emissive: "#ffa53a", emissiveIntensity: 4 }),
  soot: new THREE.MeshStandardMaterial({ color: "#1a1410", roughness: 1 }),
  paper: new THREE.MeshStandardMaterial({ color: "#c8281e", emissive: "#ff4a26", emissiveIntensity: 0.9, roughness: 0.8, side: THREE.DoubleSide }),
  net: new THREE.MeshBasicMaterial({ color: "#3a3226", wireframe: true, transparent: true, opacity: 0.55 }),
  rope: new THREE.MeshStandardMaterial({ color: "#8a6a42", roughness: 0.9 }),
  bottle: new THREE.MeshStandardMaterial({ color: "#2a3a22", roughness: 0.2, metalness: 0.1 }),
  chalk: new THREE.MeshStandardMaterial({ color: "#1f2621", roughness: 0.95 }),
  machine: new THREE.MeshStandardMaterial({ color: "#c9ccce", roughness: 0.2, metalness: 0.95 }),
  black: new THREE.MeshStandardMaterial({ color: "#1c1a18", roughness: 0.4, metalness: 0.3 }),
};
