import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from "./maplibre.ts";
import type { RenderData } from "./index.ts";
import { empty, grid, stipple } from "./geometry.ts";

const lit: ExpressionSpecification = ["==", ["get", "state"], "lit"];
export function mapStyle({ layout, style }: RenderData): StyleSpecification {
  const { colors: c, zoomRanges: z, projection: p } = style;
  const domain = [
    "match",
    ["get", "domainName"],
    ...Object.entries(c.domains).flat(),
    c.unclassified,
  ] as unknown as ExpressionSpecification;
  const state: ExpressionSpecification = ["feature-state", "state"];
  const litCell: ExpressionSpecification = ["==", state, "lit"];
  const fringeCell: ExpressionSpecification = ["==", state, "fringe"];
  const cell: ExpressionSpecification = ["==", ["get", "kind"], "cell"];
  const emphasis: ExpressionSpecification = ["==", ["get", "featured"], true];
  const size: ExpressionSpecification = ["interpolate", ["linear"], ["zoom"], 1, 4.6, 5, 5.6, 9, 7];
  const uncertain: ExpressionSpecification = ["==", ["get", "state"], "mentioned"];
  const ghost: ExpressionSpecification = ["in", ["get", "state"], ["literal", ["fringe", "reference"]]];
  const range = ([minzoom, maxzoom]: [number, number]) => ({ minzoom, maxzoom });
  const fonts = ["Geist", "PingFang SC", "Microsoft YaHei", "sans-serif"];
  const label = (
    kind: string,
    zoom: [number, number],
    fontSize: number,
    color: string,
  ): LayerSpecification => ({
    id: kind + "-labels",
    type: "symbol",
    source: "layout",
    ...range(zoom),
    filter: ["==", ["get", "kind"], kind + "-label"],
    layout: {
      "text-field": ["coalesce", ["get", "nameZh"], ["get", "nameEn"]],
      "text-font": fonts,
      "text-size": fontSize,
      "text-padding": 12,
      "text-max-width": 9,
    },
    paint: { "text-color": color, "text-halo-width": 2, "text-halo-color": "#080e19", "text-halo-blur": 1 },
  });
  const nodesById = new Map(
    layout.features.flatMap((f) =>
      f.properties?.kind === "cell" ? [[f.properties.subfieldId, f.properties] as const] : [],
    ),
  );
  const shades: GeoJSON.FeatureCollection = {
    type: "FeatureCollection",
    features: layout.features
      .filter((f) => f.properties?.kind === "subfield-label")
      .map((f) => ({ ...f, properties: nodesById.get(f.properties?.id) ?? null })),
  };
  const layers: LayerSpecification[] = [
    { id: "surface", type: "background", paint: { "background-color": c.background } },
    {
      id: "graticule",
      type: "line",
      source: "grid",
      paint: {
        "line-width": 0.8,
        "line-color": "#829dd2",
        "line-opacity": ["interpolate", ["linear"], ["zoom"], 2, 0.2, 4, 0.09, 7, 0.05],
      },
    },
    {
      id: "shading",
      type: "circle",
      source: "shades",
      maxzoom: 5,
      paint: {
        "circle-color": ["coalesce", ["get", "color"], domain],
        "circle-radius": ["interpolate", ["exponential", 2], ["zoom"], 0, 17, 4, 272],
        "circle-blur": 1.05,
        "circle-pitch-alignment": "map",
        "circle-pitch-scale": "map",
        "circle-opacity": [
          "interpolate",
          ["linear"],
          ["zoom"],
          2.9,
          ["case", litCell, 0.68, fringeCell, 0.36, 0.21],
          4.7,
          0,
        ],
      },
    },
    {
      id: "cells",
      type: "fill",
      source: "layout",
      filter: cell,
      paint: {
        "fill-color": ["coalesce", ["get", "color"], domain],
        "fill-opacity": [
          "interpolate",
          ["linear"],
          ["zoom"],
          2.7,
          ["case", litCell, c.litOpacity * 0.17, fringeCell, c.fringeOpacity * 0.24, c.fogOpacity * 0.26],
          5,
          ["case", litCell, c.litOpacity * 0.11, fringeCell, c.fringeOpacity * 0.15, c.fogOpacity * 0.22],
        ],
      },
    },
    {
      id: "halftone",
      type: "circle",
      source: "texture",
      maxzoom: 4.4,
      paint: {
        "circle-color": ["case", litCell, "#d2e6ff", "#9cb1d3"],
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 0, 0.35, 2, 0.8, 3.7, 1.05],
        "circle-opacity": ["interpolate", ["linear"], ["zoom"], 2.6, ["case", litCell, 0.68, 0.31], 4.3, 0],
        "circle-pitch-alignment": "map",
        "circle-pitch-scale": "map",
      },
    },
    {
      id: "cell-borders",
      type: "line",
      source: "layout",
      filter: cell,
      paint: {
        "line-width": ["interpolate", ["linear"], ["zoom"], 1, 0.6, 5, 1.1],
        "line-color": ["case", litCell, domain, "#8599b6"],
        "line-opacity": [
          "interpolate",
          ["linear"],
          ["zoom"],
          2,
          ["case", litCell, 0.065, 0.018],
          5,
          ["case", litCell, 0.25, 0.12],
        ],
      },
    },
    {
      id: "edges",
      type: "line",
      source: "edges",
      paint: {
        "line-color": ["case", ["get", "lit"], "#e2eeff", "#b2ccf2"],
        "line-width": ["case", ["get", "lit"], 1.5, 1],
        "line-opacity": ["case", ["get", "lit"], 0.75, ["get", "alpha"]],
      },
    },
    {
      id: "fringe-nodes",
      type: "circle",
      source: "nodes",
      filter: ["all", ghost, ["!", emphasis]],
      ...range(z.fringeNodes),
      paint: {
        "circle-color": "#ccd6e8",
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 4.5, 2.4, 6.8, 3.5, 10, 4],
        "circle-opacity": 0.37,
        "circle-stroke-color": "#c7d4eb",
        "circle-stroke-width": 1,
        "circle-stroke-opacity": 0.7,
      },
    },
    {
      id: "reference-nodes",
      type: "circle",
      source: "nodes",
      filter: ["all", ghost, emphasis],
      paint: {
        "circle-radius": 4.1,
        "circle-color": "#9aabbf",
        "circle-opacity": 0.93,
        "circle-stroke-width": 1,
        "circle-stroke-color": "#0e1421",
      },
    },
    {
      id: "mention-nodes",
      type: "circle",
      source: "nodes",
      filter: ["all", uncertain, ["==", ["get", "role"], "user"]],
      paint: {
        "circle-radius": 4.6,
        "circle-color": "#121926",
        "circle-opacity": 0.86,
        "circle-stroke-width": 1.5,
        "circle-stroke-color": "#d3e5ff",
      },
    },
    {
      id: "legacy-nodes",
      type: "circle",
      source: "nodes",
      filter: ["all", uncertain, ["==", ["get", "role"], "legacy"]],
      paint: {
        "circle-radius": 3.5,
        "circle-color": "#a09381",
        "circle-stroke-width": 1.25,
        "circle-stroke-color": "#e6d8b8",
      },
    },
    {
      id: "assistant-nodes",
      type: "symbol",
      source: "nodes",
      filter: ["all", uncertain, ["==", ["get", "role"], "assistant"]],
      layout: { "icon-image": "assistant-ring", "icon-allow-overlap": true, "icon-ignore-placement": true },
    },
    {
      id: "halos",
      type: "circle",
      source: "nodes",
      filter: lit,
      ...range(z.litNodes),
      paint: {
        "circle-color": domain,
        "circle-radius": 22,
        "circle-blur": 1,
        "circle-opacity": ["+", 0.32, ["*", 0.5, ["get", "strength"]]],
      },
    },
    {
      id: "lit-nodes",
      type: "circle",
      source: "nodes",
      filter: lit,
      ...range(z.litNodes),
      paint: {
        "circle-radius": size,
        "circle-color": domain,
        "circle-opacity": ["get", "strength"],
        "circle-stroke-width": 1.25,
        "circle-stroke-color": "#fff",
      },
    },
    {
      id: "lit-core",
      type: "circle",
      source: "nodes",
      filter: lit,
      paint: {
        "circle-color": "#f3faff",
        "circle-radius": ["+", 1.45, ["*", 2.25, ["get", "strength"]]],
        "circle-opacity": ["get", "strength"],
      },
    },
    {
      id: "path-ring",
      type: "circle",
      source: "nodes",
      filter: ["==", ["get", "path"], true],
      paint: {
        "circle-radius": 10,
        "circle-opacity": 0,
        "circle-stroke-color": "#8aecff",
        "circle-stroke-width": 2,
      },
    },
    {
      id: "selected",
      type: "circle",
      source: "focus",
      paint: {
        "circle-color": "#ffffff",
        "circle-opacity": 0.09,
        "circle-radius": 15,
        "circle-stroke-width": 1.4,
        "circle-stroke-color": "#fff",
      },
    },
    label("field", z.fieldLabels, 13, "#e1e8f3"),
    label("subfield", z.subfieldLabels, 14, "#dae3f1"),
    label("domain", z.domainLabels, 16, "#f7faff"),
    {
      id: "discovery-labels",
      type: "symbol",
      source: "nodes",
      maxzoom: z.nodeLabels[0],
      filter: ["==", ["get", "preview"], true],
      layout: {
        "text-font": fonts,
        "text-field": ["get", "label"],
        "text-size": 12,
        "text-variable-anchor": ["top", "bottom", "left", "right"],
        "text-radial-offset": 1.1,
        "text-padding": 19,
        "text-max-width": 8,
        "symbol-sort-key": ["get", "priority"],
      },
      paint: {
        "text-color": "#f3f6ff",
        "text-halo-color": "#071223",
        "text-halo-width": 2,
        "text-halo-blur": 0.75,
      },
    },
    {
      id: "node-labels",
      type: "symbol",
      source: "nodes",
      ...range(z.nodeLabels),
      layout: {
        "text-font": fonts,
        "text-field": ["get", "label"],
        "text-size": ["case", ["any", lit, emphasis], 14, 12],
        "text-variable-anchor": ["top", "bottom", "right", "left"],
        "text-radial-offset": ["case", emphasis, 1.35, 0.9],
        "text-padding": 11,
        "symbol-sort-key": ["get", "priority"],
        "text-max-width": 10,
      },
      paint: {
        "text-color": ["case", ["any", lit, emphasis, uncertain], "#ffffff", "#bac5d5"],
        "text-halo-color": "#0a1424",
        "text-halo-width": 2.1,
        "text-halo-blur": 0.8,
      },
    },
    {
      id: "selected-label",
      type: "symbol",
      source: "focus",
      layout: {
        "text-font": fonts,
        "text-field": ["get", "label"],
        "text-anchor": "top",
        "text-offset": [0, 1.25],
        "text-size": 15,
        "text-padding": 19,
      },
      paint: { "text-color": "#fff", "text-halo-color": "#080e18", "text-halo-width": 2 },
    },
  ];
  return {
    version: 8,
    projection: {
      type: [
        "interpolate",
        ["linear"],
        ["zoom"],
        p.globeUntilZoom,
        "vertical-perspective",
        p.mercatorFromZoom,
        "mercator",
      ],
    },
    sources: {
      shades: { type: "geojson", data: shades, promoteId: "subfieldId" },
      layout: { type: "geojson", data: layout, promoteId: "subfieldId", tolerance: 0.1 },
      grid: { type: "geojson", data: grid },
      texture: { type: "geojson", data: stipple(layout), promoteId: "subfieldId", maxzoom: 4 },
      nodes: { type: "geojson", data: empty },
      edges: { type: "geojson", data: empty },
      focus: { type: "geojson", data: empty },
    },
    layers,
  };
}
