import type { ExpressionSpecification, Map as MapLibreMap } from "maplibre-gl";

export const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
export const BUILDINGS = "sd-buildings-3d";

/**
 * OpenFreeMap's Liberty style in SmartDine's colours: cream land, muted backwater green, terracotta roads.
 * Matched on layer ids, first match wins. An id that no longer exists is simply not matched.
 */
const FILLS: [RegExp, string][] = [
  [/^background$/, "#f7efe4"],
  [/^landuse_residential$/, "#f2e7d9"],
  [/^(water|waterway_(tunnel|river|other))$/, "#abc8c4"],
  [/^landcover_sand$/, "#f3e3c4"],
  [/^park$|^landcover_(wood|grass)$|^landuse_(pitch|track|cemetery)$/, "#d3dbba"],
  [/^park_outline$/, "#c5d0a9"],
  [/^landuse_(hospital|school)$/, "#f3e0d1"],
  [/^aeroway_/, "#ebe0d3"],
  [/^building$/, "#e7d9c8"],
  [/_rail/, "#cbbcac"],
  [/^boundary_/, "#b8a494"],
  [/_motorway.*casing$/, "#cf9a70"],
  [/_(link|secondary_tertiary|trunk_primary)_casing$/, "#dfbc99"],
  [/_casing$/, "#dccfc0"],
  [/_motorway/, "#f3c8a0"],
  [/_(link|secondary_tertiary|trunk_primary)$/, "#fce7ce"],
  [/^(road|bridge|tunnel)_(minor|street|service_track|path_pedestrian)$/, "#fffdf9"],
];
const TEXT: [RegExp, string][] = [
  [/^water/, "#2f5553"],
  [/^(highway-name|poi_|airport)/, "#5a483d"],
  [/^label_/, "#302520"],
];

function recolour(m: MapLibreMap) {
  for (const l of m.getStyle().layers) {
    if (l.type === "symbol") {
      const ink = TEXT.find(([id]) => id.test(l.id))?.[1];
      if (!ink) continue;
      m.setPaintProperty(l.id, "text-color", ink);
      m.setPaintProperty(l.id, "text-halo-color", l.id.startsWith("water") ? "rgba(255, 252, 248, 0.6)" : "#fffcf8");
      continue;
    }
    const colour = FILLS.find(([id]) => id.test(l.id))?.[1];
    // Patterned layers (wetland, squares) have no flat colour to change.
    if (!colour || (l.type === "fill" && l.paint?.["fill-pattern"])) continue;
    if (l.type === "background") m.setPaintProperty(l.id, "background-color", colour);
    else if (l.type === "fill") {
      m.setPaintProperty(l.id, "fill-color", colour);
      if (l.paint?.["fill-outline-color"]) m.setPaintProperty(l.id, "fill-outline-color", l.id === "building" ? "#d8c6b2" : colour);
    } else if (l.type === "line") m.setPaintProperty(l.id, "line-color", colour);
  }
  // Stops stay findable without competing with the restaurant pins.
  if (m.getLayer("poi_transit")) m.setPaintProperty("poi_transit", "icon-opacity", 0.5);
}

/** Our colours, plus our own building and route layers, placed under the map's text so street names stay readable. */
export function prepareStyle(m: MapLibreMap) {
  const layers = m.getStyle().layers;
  const firstLabel = layers.find((l) => l.type === "symbol" && l.id.includes("name"))?.id ?? layers.find((l) => l.type === "symbol")?.id;
  recolour(m);
  if (m.getLayer("building-3d")) m.setLayoutProperty("building-3d", "visibility", "none");
  // Other places' names compete with the restaurant pins.
  for (const id of ["poi_r20", "poi_r7"]) if (m.getLayer(id)) m.setLayoutProperty(id, "visibility", "none");
  const height: ExpressionSpecification = ["coalesce", ["get", "render_height"], 5];
  m.addLayer(
    {
      id: BUILDINGS,
      type: "fill-extrusion",
      source: "openmaptiles",
      "source-layer": "building",
      minzoom: 14,
      filter: ["!", ["has", "hide_3d"]],
      paint: {
        // Clay: taller buildings are a deeper tone, so height reads at a glance.
        "fill-extrusion-color": ["interpolate", ["linear"], height, 0, "#f0dfcd", 15, "#e3bea1", 60, "#c98d6b"],
        "fill-extrusion-height": height,
        "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
        "fill-extrusion-opacity": 0,
        "fill-extrusion-opacity-transition": { duration: 700, delay: 0 },
      },
    },
    firstLabel,
  );
  m.addSource("sd-route", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [] } } });
  const layout = { "line-cap": "round", "line-join": "round" } as const;
  const width = (a: number, b: number): ExpressionSpecification => ["interpolate", ["linear"], ["zoom"], 10, a, 17, b];
  m.addLayer({ id: "sd-route-edge", type: "line", source: "sd-route", layout, paint: { "line-color": "#ffffff", "line-width": width(7, 13) } }, firstLabel);
  m.addLayer({ id: "sd-route-line", type: "line", source: "sd-route", layout, paint: { "line-color": "#2467d6", "line-width": width(4, 8) } }, firstLabel);
}
