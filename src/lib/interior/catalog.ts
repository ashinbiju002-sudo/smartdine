// Interior catalog and constants, free of zod so client bundles stay small. The zod schema that
// validates stored documents lives in ./schema (server and client-side type imports only).

export const FLOOR_MATERIALS = ["oak", "walnut", "herringbone", "marble", "terrazzo", "concrete", "carpet", "redoxide", "cement", "checker"] as const;
export const WINDOW_STYLES = ["standard", "arched", "floor"] as const;
export const OBJECT_MATERIALS = ["wood", "walnut", "oak", "fabric", "leather", "velvet", "marble", "metal", "brass", "glass", "plaster", "brick", "stone", "concrete", "ceramic"] as const;
/** Interior themes: each sets the furniture finishes, table settings and light colour in the 3D view. */
export const INTERIOR_STYLES = ["classic", "kerala", "coastal", "garden", "oriental", "trattoria", "cafe", "heritage"] as const;
export const SEAT_FEATURES = ["window", "garden", "private", "outdoor", "family", "booth"] as const;

export type FloorMaterial = (typeof FLOOR_MATERIALS)[number];
export type WindowStyle = (typeof WINDOW_STYLES)[number];
export type InteriorStyle = (typeof INTERIOR_STYLES)[number];
export type ObjectMaterial = (typeof OBJECT_MATERIALS)[number];
export type SeatFeature = (typeof SEAT_FEATURES)[number];

export const FLOOR_LABEL: Record<FloorMaterial, string> = {
  oak: "Oak planks",
  walnut: "Walnut planks",
  herringbone: "Herringbone parquet",
  marble: "Marble tiles",
  terrazzo: "Terrazzo",
  concrete: "Polished concrete",
  carpet: "Carpet",
  redoxide: "Red oxide (Kerala)",
  cement: "Patterned cement tiles",
  checker: "Chequered tiles",
};
export const STYLE_LABEL: Record<InteriorStyle, string> = {
  classic: "Classic dining room",
  kerala: "Kerala tharavad",
  coastal: "Fort Kochi harbour",
  garden: "Garden kitchen",
  oriental: "Chinese lacquer",
  trattoria: "Italian trattoria",
  cafe: "Neighbourhood café",
  heritage: "Malabar heritage",
};
export const WINDOW_LABEL: Record<WindowStyle, string> = { standard: "Standard", arched: "Arched", floor: "Floor-to-ceiling" };
export const SEAT_FEATURE_LABEL: Record<SeatFeature, string> = {
  window: "Window-side",
  garden: "Garden view",
  private: "Private corner",
  outdoor: "Outdoor",
  family: "Family seating",
  booth: "Booth",
};

export type ObjectGroup = "structure" | "opening" | "furniture" | "decor" | "lighting";

export interface CatalogEntry {
  label: string;
  group: ObjectGroup;
  size: { w: number; d: number; h: number };
  color: string;
  material?: ObjectMaterial;
  materials?: readonly ObjectMaterial[];
  variants?: readonly { id: string; label: string }[];
  /** Openings (windows, doors) live inside a wall. */
  opening?: boolean;
  /** Emits light in the 3D view. */
  light?: boolean;
}

export const INTERIOR_CATALOG = {
  wall: { label: "Wall", group: "structure", size: { w: 4, d: 0.2, h: 3 }, color: "#d9cbb8", material: "plaster", materials: ["plaster", "brick", "stone", "concrete", "wood"] },
  partition: { label: "Partition", group: "structure", size: { w: 2.4, d: 0.1, h: 1.4 }, color: "#6e4527", material: "wood", materials: ["wood", "walnut", "glass", "metal", "plaster"] },
  window: {
    label: "Window",
    group: "opening",
    size: { w: 1.6, d: 0.12, h: 1.4 },
    color: "#2b2622",
    opening: true,
    variants: [
      { id: "standard", label: "Standard" },
      { id: "arched", label: "Arched" },
      { id: "floor", label: "Floor-to-ceiling" },
    ],
  },
  door: {
    label: "Door",
    group: "opening",
    size: { w: 1, d: 0.12, h: 2.2 },
    color: "#4a2e1a",
    material: "wood",
    materials: ["wood", "walnut", "glass", "metal"],
    opening: true,
    variants: [
      { id: "entrance", label: "Entrance" },
      { id: "exit", label: "Exit" },
      { id: "double", label: "Double entrance" },
      { id: "service", label: "Staff / kitchen" },
    ],
  },
  sofa: { label: "Sofa", group: "furniture", size: { w: 2.1, d: 0.9, h: 0.85 }, color: "#7a3b2a", material: "velvet", materials: ["velvet", "fabric", "leather"] },
  booth: { label: "Booth seating", group: "furniture", size: { w: 1.8, d: 0.7, h: 1.2 }, color: "#5b2a1d", material: "leather", materials: ["leather", "velvet", "fabric"] },
  reception: { label: "Reception counter", group: "furniture", size: { w: 2.2, d: 0.7, h: 1.1 }, color: "#3f2716", material: "walnut", materials: ["walnut", "oak", "marble", "stone", "metal"] },
  plant: {
    label: "Plant",
    group: "decor",
    size: { w: 0.6, d: 0.6, h: 1.5 },
    color: "#3f7a46",
    variants: [
      { id: "palm", label: "Palm" },
      { id: "bush", label: "Bush" },
      { id: "tall", label: "Tall fig" },
    ],
  },
  vase: { label: "Vase", group: "decor", size: { w: 0.35, d: 0.35, h: 0.8 }, color: "#c6a15b", material: "ceramic", materials: ["ceramic", "brass", "glass", "stone"] },
  art: {
    label: "Wall art",
    group: "decor",
    size: { w: 1.2, d: 0.05, h: 0.8 },
    color: "#c45128",
    variants: [
      { id: "abstract", label: "Abstract" },
      { id: "mural", label: "Kerala mural" },
      { id: "ink", label: "Ink landscape" },
      { id: "chalkboard", label: "Chalkboard menu" },
      { id: "nautical", label: "Nautical chart" },
    ],
  },
  column: { label: "Column", group: "decor", size: { w: 0.5, d: 0.5, h: 3 }, color: "#e8dfd2", material: "marble", materials: ["marble", "plaster", "stone", "brick", "wood"] },
  divider: { label: "Planter divider", group: "decor", size: { w: 2, d: 0.4, h: 1 }, color: "#3f7a46", material: "wood", materials: ["wood", "walnut", "metal", "concrete"] },
  pendant: { label: "Pendant light", group: "lighting", size: { w: 0.45, d: 0.45, h: 0.9 }, color: "#c6a15b", material: "brass", materials: ["brass", "metal", "glass"], light: true },
  chandelier: { label: "Chandelier", group: "lighting", size: { w: 1, d: 1, h: 0.9 }, color: "#c6a15b", material: "brass", materials: ["brass", "metal", "glass"], light: true },
  floorLamp: { label: "Floor lamp", group: "lighting", size: { w: 0.4, d: 0.4, h: 1.7 }, color: "#2b2622", material: "metal", materials: ["metal", "brass", "wood"], light: true },
  counter: {
    label: "Counter",
    group: "furniture",
    size: { w: 3.2, d: 0.8, h: 1.05 },
    color: "#4a2e1a",
    material: "walnut",
    materials: ["walnut", "oak", "wood", "marble", "stone", "brick", "metal"],
    variants: [
      { id: "coffee", label: "Coffee bar" },
      { id: "bar", label: "Drinks bar" },
      { id: "display", label: "Display counter" },
    ],
  },
  shelf: {
    label: "Shelving",
    group: "furniture",
    size: { w: 2, d: 0.4, h: 2.2 },
    color: "#4a2e1a",
    material: "wood",
    materials: ["wood", "walnut", "oak", "metal"],
    variants: [
      { id: "wine", label: "Wine rack" },
      { id: "books", label: "Bookshelf" },
      { id: "jars", label: "Jars and pots" },
    ],
  },
  oven: {
    label: "Open oven",
    group: "furniture",
    size: { w: 1.8, d: 1.6, h: 1.9 },
    color: "#9a4a2c",
    material: "brick",
    materials: ["brick", "stone", "plaster", "metal"],
    variants: [
      { id: "pizza", label: "Wood-fired oven" },
      { id: "tandoor", label: "Clay tandoor" },
    ],
    light: true,
  },
  aquarium: { label: "Aquarium", group: "decor", size: { w: 2.4, d: 0.6, h: 1.6 }, color: "#2a4a5c", material: "walnut", materials: ["walnut", "wood", "metal", "stone"] },
  fishingNet: { label: "Chinese fishing net", group: "decor", size: { w: 2.6, d: 1.6, h: 2.6 }, color: "#6b5236", material: "wood", materials: ["wood"] },
  oilLamp: { label: "Brass oil lamp", group: "lighting", size: { w: 0.4, d: 0.4, h: 1.35 }, color: "#c6a15b", material: "brass", materials: ["brass"], light: true },
  lantern: {
    label: "Hanging lantern",
    group: "lighting",
    size: { w: 0.5, d: 0.5, h: 0.9 },
    color: "#b3261e",
    variants: [
      { id: "paper", label: "Paper lantern" },
      { id: "brass", label: "Brass lantern" },
    ],
    light: true,
  },
  wallSconce: { label: "Wall sconce", group: "lighting", size: { w: 0.3, d: 0.2, h: 0.35 }, color: "#c6a15b", material: "brass", materials: ["brass", "metal"], light: true },
} as const satisfies Record<string, CatalogEntry>;

export type ObjectType = keyof typeof INTERIOR_CATALOG;
export const OBJECT_TYPES = Object.keys(INTERIOR_CATALOG) as [ObjectType, ...ObjectType[]];
export const catalog = (t: ObjectType): CatalogEntry => INTERIOR_CATALOG[t];
export const isWallType = (t: ObjectType) => t === "wall" || t === "partition";

/** Parses the comma list stored on RestaurantTable.features, dropping unknown values. */
export function parseFeatures(s: string | null | undefined): SeatFeature[] {
  if (!s) return [];
  const known = new Set<string>(SEAT_FEATURES);
  return [...new Set(s.split(",").map((x) => x.trim()).filter((x) => known.has(x)))] as SeatFeature[];
}
