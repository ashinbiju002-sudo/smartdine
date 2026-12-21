// Starter interior derived from one restaurant's own data (its id, cuisines, name, table grid and zones),
// used until the partner saves their first design. Each restaurant gets a room in a theme that follows
// what it serves (a Kerala tharavad, a Fort Kochi harbour room, a trattoria, a café and so on), with
// signature pieces for that theme. Size follows the table grid, windows follow "Window" tables, greenery
// follows terrace/garden tables, and remaining finishes vary deterministically by restaurant id.

import { CELL } from "@/lib/logic/floor3d";
import { FLOOR_COLS } from "@/lib/logic/floor";
import { cellCenter, freeSpotOn, nearestWallTo, normalizeOpenings } from "./geometry";
import { catalog, type FloorMaterial, type InteriorStyle, type ObjectMaterial, type ObjectType, type WindowStyle } from "./catalog";
import type { InteriorDoc, InteriorObject } from "./schema";

export interface DefaultTable {
  zone: string;
  x: number;
  y: number;
}

/** What the starter room is themed on. */
export interface RestaurantProfile {
  name: string;
  /** Comma-separated, most important first, as stored on Restaurant.cuisines. */
  cuisines: string;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const FLOORS: FloorMaterial[] = ["oak", "walnut", "herringbone", "terrazzo", "marble", "concrete"];
const WALLS = ["#d9cbb8", "#e6ddd0", "#c9b8a3", "#b9c2b0", "#d8c3b0", "#cfc6bb"];
const STYLES: WindowStyle[] = ["standard", "arched", "floor"];

/** Picks the theme from the restaurant's name and cuisines; the first matching rule wins. */
export function styleFor(profile: RestaurantProfile | undefined): InteriorStyle {
  if (!profile) return "classic";
  const name = profile.name.toLowerCase();
  const cuisines = profile.cuisines.toLowerCase().split(",").map((c) => c.trim()).filter(Boolean);
  const all = `${name} ${cuisines.join(" ")}`;
  const first = cuisines[0] ?? "";
  if (/\b(cafe|café|coffee|brew|bakery|desserts?)\b/.test(name) || first === "cafe") return "cafe";
  if (/\b(chinese|wok|asian|thai|japanese|sushi|korean|pan-asian)\b/.test(all)) return "oriental";
  if (/\b(italian|pizza|pasta|trattoria|osteria|pizzeria)\b/.test(all)) return "trattoria";
  if (/\b(catch|fish|harbour|harbor|coastal|marine)\b/.test(name) || first === "seafood") return "coastal";
  if (/\b(biryani|mughlai|north indian|tandoor|kebab|arabian)\b/.test(all)) return "heritage";
  if (/\b(veg|green|leaf|garden|vegetarian|vegan|organic)\b/.test(name)) return "garden";
  if (/\b(kerala|south indian|malabar|kuttanad|toddy)\b/.test(all)) return "kerala";
  return "classic";
}

interface Theme {
  floor?: FloorMaterial;
  wall?: string;
  /** Finish of the back (feature) wall. */
  backWall?: { material: ObjectMaterial; color: string };
  window?: WindowStyle;
  /** The back wall carries a large piece (counter, oven, shelf, aquarium): keep its windows off it. */
  backFeature: boolean;
  /** Ceiling lights over the tables. */
  light: { type: ObjectType; variant?: string; material?: ObjectMaterial; color?: string };
  plants: readonly ("palm" | "tall" | "bush")[];
}

const THEMES: Record<InteriorStyle, Theme> = {
  classic: { backFeature: false, light: { type: "pendant" }, plants: ["palm", "tall", "bush"] },
  kerala: {
    floor: "redoxide",
    wall: "#eadcc2",
    backWall: { material: "wood", color: "#6b4426" },
    window: "standard",
    backFeature: true,
    light: { type: "lantern", variant: "brass", color: "#c6a15b" },
    plants: ["palm", "bush"],
  },
  coastal: {
    floor: "oak",
    wall: "#e3e7e3",
    backWall: { material: "stone", color: "#c9ccc6" },
    window: "floor",
    backFeature: true,
    light: { type: "pendant", material: "metal", color: "#2f4f6b" },
    plants: ["palm", "tall"],
  },
  garden: {
    floor: "cement",
    wall: "#cfd6be",
    backWall: { material: "wood", color: "#8a6a45" },
    window: "arched",
    backFeature: true,
    light: { type: "pendant", material: "brass", color: "#c6a15b" },
    plants: ["tall", "palm", "bush"],
  },
  oriental: {
    floor: "walnut",
    wall: "#efe3cf",
    backWall: { material: "plaster", color: "#8c2b22" },
    window: "standard",
    backFeature: false,
    light: { type: "lantern", variant: "paper", color: "#b3261e" },
    plants: ["bush", "tall"],
  },
  trattoria: {
    floor: "herringbone",
    wall: "#e8d8be",
    backWall: { material: "brick", color: "#9a5a3c" },
    window: "arched",
    backFeature: true,
    light: { type: "pendant", material: "brass", color: "#b98d4a" },
    plants: ["tall", "bush"],
  },
  cafe: {
    floor: "concrete",
    wall: "#ddd2c1",
    backWall: { material: "brick", color: "#8f5a40" },
    window: "floor",
    backFeature: true,
    light: { type: "pendant", material: "metal", color: "#26221f" },
    plants: ["tall", "palm"],
  },
  heritage: {
    floor: "cement",
    wall: "#e6d2ad",
    backWall: { material: "stone", color: "#c9a77a" },
    window: "arched",
    backFeature: true,
    light: { type: "lantern", variant: "brass", color: "#b98d4a" },
    plants: ["palm", "bush"],
  },
};

export function defaultInterior(restaurantId: string, tables: DefaultTable[], rows: number, profile?: RestaurantProfile): InteriorDoc {
  // independent hash per attribute, so restaurants with similar ids still differ in every finish
  const pick = (salt: string, n: number) => hash(`${salt}:${restaurantId}`) % n;
  const style = styleFor(profile);
  const theme = THEMES[style];
  const margin = 1.5;
  // Themed rooms keep a deeper strip along the back wall for their signature piece.
  const back = theme.backFeature ? 2.6 : margin;
  const gridRows = Math.max(4, rows);
  const gridW = FLOOR_COLS * CELL;
  const width = margin * 2 + gridW;
  const depth = back + margin + gridRows * CELL + 1.5; // extra front space for the entrance and reception
  const wallH = 3.2;
  const room: InteriorDoc["room"] = {
    width,
    depth,
    wallHeight: wallH,
    floor: theme.floor ?? FLOORS[pick("floor", FLOORS.length)],
    wallColor: theme.wall ?? WALLS[pick("wall", WALLS.length)],
    windowStyle: theme.window ?? STYLES[pick("window", STYLES.length)],
    gridX: margin,
    gridZ: back,
    ...(style === "classic" ? {} : { style }),
  };
  const wall = (id: string, x: number, z: number, w: number, rot: number, finish?: Theme["backWall"]): InteriorObject => ({
    id,
    type: "wall",
    x,
    z,
    w,
    rot,
    d: 0.2,
    h: wallH,
    color: finish?.color ?? room.wallColor,
    material: finish?.material ?? "plaster",
  });
  const objects: InteriorObject[] = [
    wall("wall-back", width / 2, 0, width, 0, theme.backWall),
    wall("wall-front", width / 2, depth, width, 0),
    wall("wall-left", 0, depth / 2, depth, 90),
    wall("wall-right", width, depth / 2, depth, 90),
  ];
  const add = (type: ObjectType, id: string, x: number, z: number, extra: Partial<InteriorObject> = {}) => {
    const c = catalog(type);
    objects.push({ id, type, x, z, rot: 0, w: c.size.w, d: c.size.d, h: c.size.h, color: c.color, ...(c.material ? { material: c.material } : {}), ...extra });
  };
  // Against a wall, facing into the room: back wall (z = 0), left (x = 0), right (x = width), front.
  const inner = 0.1;
  const onBack = (d: number) => inner + d / 2 + 0.04;
  const onLeft = (d: number) => inner + d / 2 + 0.04;
  const onRight = (d: number) => width - inner - d / 2 - 0.04;

  // Entrance on the front wall, left or right of centre depending on the restaurant.
  const entranceSide = pick("door", 2) ? 1 : -1;
  const doorX = width / 2 + entranceSide * width * 0.28;
  add("door", "door-entrance", 0, 0, { wallId: "wall-front", offset: entranceSide * width * 0.28, variant: "double", w: 1.8, sill: 0 });
  // Reception just inside the entrance, facing the door.
  add("reception", "reception", doorX, depth - 1.1, { rot: 0 });
  // Kitchen/service door at the back.
  const serviceOffset = -entranceSide * width * 0.35;
  add("door", "door-service", 0, 0, { wallId: "wall-back", offset: serviceOffset, variant: "service", sill: 0 });

  // Windows: on the wall nearest each "Window" table; otherwise a row along the back wall.
  const winStyle = room.windowStyle;
  const winH = winStyle === "floor" ? wallH - 0.35 : 1.5;
  const winSill = winStyle === "floor" ? 0.1 : 0.9;
  let n = 0;
  const placeWindow = (wallId: string, offset: number) => {
    add("window", `win-${++n}`, 0, 0, { wallId, offset, variant: winStyle, w: 1.6, h: winH, sill: winSill });
  };
  const windowTables = tables.filter((t) => /window/i.test(t.zone));
  for (const t of windowTables) {
    const [cx, cz] = cellCenter(room, t.x, t.y);
    let near = nearestWallTo(objects, cx, cz);
    if (near && near.wall.id === "wall-back" && theme.backFeature) {
      // the back wall holds the signature piece: use the nearer side wall instead
      const side = objects.find((o) => o.id === (cx < width / 2 ? "wall-left" : "wall-right"))!;
      near = { wall: side, offset: cz - depth / 2, dist: 0 };
    }
    if (!near || near.wall.id === "wall-front") continue;
    const wallId = near.wall.id;
    const offset = near.offset;
    const clash = objects.some((o) => o.wallId === wallId && Math.abs((o.offset ?? 0) - offset) < 2);
    if (!clash) placeWindow(wallId, offset);
  }
  if (n === 0) {
    const hosts = theme.backFeature ? ["wall-left", "wall-right"] : ["wall-back"];
    for (const id of hosts) {
      const host = objects.find((o) => o.id === id)!;
      for (let i = 0; i < (theme.backFeature ? 2 : 3); i++) {
        const spot = freeSpotOn(objects, host, 1.6);
        if (spot == null) break;
        placeWindow(id, spot);
      }
    }
  }
  // A side window on the wall opposite the entrance side, for daylight.
  const side = objects.find((o) => o.id === (entranceSide > 0 ? "wall-left" : "wall-right"))!;
  const sideSpot = freeSpotOn(objects, side, 1.6);
  if (sideSpot != null) placeWindow(side.id, sideSpot);

  // Greenery by terrace/garden tables, and in the two back corners.
  const green = tables.filter((t) => /terrace|garden|patio|outdoor/i.test(t.zone));
  green.slice(0, 4).forEach((t, i) => {
    const [cx, cz] = cellCenter(room, t.x, t.y);
    add("plant", `plant-g${i}`, cx + CELL * 0.42, cz - CELL * 0.42, { variant: "bush", w: 0.5, d: 0.5, h: 1 });
  });
  const plants = theme.plants;
  add("plant", "plant-c1", 0.6, 0.6, { variant: plants[pick("plant1", plants.length)] });
  add("plant", "plant-c2", width - 0.6, 0.6, { variant: plants[pick("plant2", plants.length)] });

  // Signature pieces for the theme, kept to the strips around the table grid.
  const centreX = width / 2;
  // the side of the back wall away from the service door
  const freeSide = -Math.sign(serviceOffset) || 1;
  const sideMid = (row: number) => back + row * CELL;
  switch (style) {
    case "kerala": {
      add("shelf", "sig-jars", centreX, onBack(0.45), { variant: "jars", w: 3.2, d: 0.45, h: 2.1, material: "wood", color: "#4a2a16" });
      add("art", "sig-mural-l", 0.14, sideMid(1), { rot: -90, variant: "mural", w: 1.6, h: 1.1, color: "#b8642a" });
      add("art", "sig-mural-r", width - 0.14, sideMid(1), { rot: 90, variant: "mural", w: 1.6, h: 1.1, color: "#2f6b4a" });
      for (let r = 0; r <= gridRows; r += 2) {
        add("column", `sig-col-l${r}`, 0.75, back + r * CELL, { material: "wood", color: "#5a3518", w: 0.34, d: 0.34, h: wallH });
        add("column", `sig-col-r${r}`, width - 0.75, back + r * CELL, { material: "wood", color: "#5a3518", w: 0.34, d: 0.34, h: wallH });
      }
      // a pair of nilavilakku lamps welcomes guests on either side of the entrance
      add("oilLamp", "sig-lamp-1", doorX - 1.5, depth - 0.6);
      add("oilLamp", "sig-lamp-2", doorX + 1.5, depth - 0.6);
      break;
    }
    case "coastal": {
      add("aquarium", "sig-aquarium", centreX, onBack(0.6), { w: 3, d: 0.6, h: 1.7 });
      add("fishingNet", "sig-net", centreX + freeSide * 3.6, 1.1, { rot: freeSide * 15 });
      add("art", "sig-chart-l", 0.14, sideMid(2), { rot: -90, variant: "nautical", w: 1.6, h: 1, color: "#c9b48a" });
      add("art", "sig-chart-r", width - 0.14, sideMid(2), { rot: 90, variant: "nautical", w: 1.6, h: 1, color: "#c9b48a" });
      break;
    }
    case "garden": {
      add("shelf", "sig-jars", centreX, onBack(0.4), { variant: "jars", w: 2.6, d: 0.4, h: 1.9, material: "oak", color: "#8a6a45" });
      for (const k of [-1, 1]) {
        add("divider", `sig-hedge-${k}`, centreX + k * 3.6, 1.3, { w: 2.4, d: 0.45, h: 1.1, material: "wood" });
        add("plant", `sig-fig-${k}`, centreX + k * 6.6, 0.75, { variant: "tall", w: 0.8, d: 0.8, h: 2.2 });
      }
      for (let r = 1; r < gridRows; r += 2) {
        add("plant", `sig-pl-l${r}`, 0.6, back + r * CELL, { variant: "palm", w: 0.7, d: 0.7, h: 1.8 });
        add("plant", `sig-pl-r${r}`, width - 0.6, back + r * CELL, { variant: "palm", w: 0.7, d: 0.7, h: 1.8 });
      }
      add("art", "sig-mural", 0.14, sideMid(2), { rot: -90, variant: "mural", w: 1.6, h: 1.1, color: "#4f6b3a" });
      break;
    }
    case "oriental": {
      add("art", "sig-ink-1", centreX - 3, 0.16, { variant: "ink", w: 1.8, h: 1.1, color: "#efe6d6" });
      add("art", "sig-ink-2", centreX + 3, 0.16, { variant: "ink", w: 1.8, h: 1.1, color: "#efe6d6" });
      for (let r = 0; r <= gridRows; r += 2) {
        add("column", `sig-col-l${r}`, 0.75, back + r * CELL, { material: "wood", color: "#9e2a22", w: 0.36, d: 0.36, h: wallH });
        add("column", `sig-col-r${r}`, width - 0.75, back + r * CELL, { material: "wood", color: "#9e2a22", w: 0.36, d: 0.36, h: wallH });
      }
      // lacquered screens either side of the reception
      add("partition", "sig-screen-1", doorX - 2.2, depth - 1.6, { rot: 90, w: 1.6, h: 1.9, material: "wood", color: "#2a1a14" });
      add("partition", "sig-screen-2", doorX + 2.2, depth - 1.6, { rot: 90, w: 1.6, h: 1.9, material: "wood", color: "#2a1a14" });
      add("vase", "sig-vase-1", 0.6, depth - 0.8, { material: "ceramic", color: "#2f5d8a", h: 1 });
      add("vase", "sig-vase-2", width - 0.6, depth - 0.8, { material: "ceramic", color: "#2f5d8a", h: 1 });
      break;
    }
    case "trattoria": {
      add("oven", "sig-oven", centreX + freeSide * 2.2, onBack(1.6), { variant: "pizza" });
      add("shelf", "sig-wine", centreX - freeSide * 1.4, onBack(0.4), { variant: "wine", w: 2.2, d: 0.4, h: 2.3, material: "walnut", color: "#3f2716" });
      add("art", "sig-art-l", 0.14, sideMid(1), { rot: -90, variant: "abstract", w: 1.2, h: 0.9, color: "#6b7a3a" });
      add("art", "sig-art-r", width - 0.14, sideMid(1), { rot: 90, variant: "abstract", w: 1.2, h: 0.9, color: "#b8462a" });
      break;
    }
    case "cafe": {
      add("counter", "sig-bar", centreX, onBack(0.8) + 0.7, { variant: "coffee", w: 4, d: 0.8, material: "oak", color: "#a57a50" });
      add("art", "sig-board", centreX, 0.16, { variant: "chalkboard", w: 2.6, h: 1.3, color: "#1f2621" });
      add("shelf", "sig-books", onLeft(0.4), sideMid(1.5), { rot: -90, variant: "books", w: 2.4, d: 0.4, h: 2.2, material: "walnut", color: "#3f2716" });
      // a reading corner by the front window, away from the entrance
      const lx = entranceSide > 0 ? 2.2 : width - 2.2;
      add("sofa", "sig-sofa", lx, depth - 1.0, { rot: 180, color: "#7a4a2a", material: "leather" });
      add("floorLamp", "sig-lamp", lx + (entranceSide > 0 ? -1.5 : 1.5), depth - 0.6, { material: "metal", color: "#26221f" });
      break;
    }
    case "heritage": {
      add("counter", "sig-handi", centreX, onBack(0.8) + 0.5, { variant: "display", w: 3.6, d: 0.8, material: "wood", color: "#4a2a18" });
      add("art", "sig-art-l", 0.14, sideMid(1), { rot: -90, variant: "mural", w: 1.4, h: 1, color: "#9a5a1e" });
      add("art", "sig-art-r", width - 0.14, sideMid(1), { rot: 90, variant: "mural", w: 1.4, h: 1, color: "#7a2418" });
      for (let r = 0; r <= gridRows; r += 2) {
        add("column", `sig-col-l${r}`, 0.75, back + r * CELL, { material: "plaster", color: "#efe0c4", w: 0.42, d: 0.42, h: wallH });
        add("column", `sig-col-r${r}`, width - 0.75, back + r * CELL, { material: "plaster", color: "#efe0c4", w: 0.42, d: 0.42, h: wallH });
      }
      break;
    }
    default:
      break;
  }

  // Ceiling lights over the tables: one per block of two rows by half the grid that has a table in it
  // (an empty room gets the full set).
  let p = 0;
  const light = theme.light;
  const occupied = (r: number, half: number) =>
    tables.length === 0 || tables.some((t) => t.y >= r && t.y < r + 2 && (half === 0 ? t.x < FLOOR_COLS / 2 : t.x >= FLOOR_COLS / 2));
  for (let r = 0; r < gridRows; r += 2) {
    for (const [half, cx] of [FLOOR_COLS / 4, (FLOOR_COLS * 3) / 4].entries()) {
      if (!occupied(r, half)) continue;
      const [x, z] = cellCenter(room, cx - 0.5, r + 0.5);
      add(light.type, `pendant-${++p}`, x, z, {
        ...(light.variant ? { variant: light.variant } : {}),
        ...(light.material ? { material: light.material } : {}),
        ...(light.color ? { color: light.color } : {}),
      });
    }
  }
  return normalizeOpenings({ v: 1, room, objects });
}
