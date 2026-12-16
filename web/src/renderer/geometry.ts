import { geoGraticule, geoInterpolate } from "d3-geo";
import type { LngLat, MapNode } from "../../../src/types.ts";

export const empty: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
export const grid = geoGraticule().step([15, 15]).precision(2)();

export function connections(
  origin: LngLat,
  neighbors: MapNode[],
): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  const features = neighbors.map((n) => {
    const path = geoInterpolate(origin, n.lngLat);
    const coordinates: LngLat[] = [];
    for (let i = 0; i < 32; i++) {
      const p = path(i / 31);
      if (i) p[0] += 360 * Math.round((coordinates[i - 1][0] - p[0]) / 360);
      coordinates.push(p);
    }
    return {
      type: "Feature" as const,
      properties: { lit: n.state === "lit", alpha: Math.min(0.52, 1.8 / Math.sqrt(neighbors.length)) },
      geometry: { type: "LineString" as const, coordinates },
    };
  });
  return { type: "FeatureCollection", features };
}

// Scan the clipped cell outlines once. The dots are locked to the globe while rotating.
export function stipple(cells: GeoJSON.FeatureCollection): GeoJSON.FeatureCollection<GeoJSON.MultiPoint> {
  const features: GeoJSON.Feature<GeoJSON.MultiPoint>[] = [];
  const step = 0.84;
  for (const cell of cells.features) {
    if (cell.geometry.type !== "Polygon") continue;
    const ring = cell.geometry.coordinates[0];
    const y = ring.map((p) => p[1]);
    const points: LngLat[] = [];
    for (let row = Math.ceil(Math.min(...y) / step); row <= Math.max(...y) / step; row++) {
      const lat = row * step;
      const intersections: number[] = [];
      for (let i = 1; i < ring.length; i++) {
        const [x1, y1] = ring[i - 1],
          [x2, y2] = ring[i];
        if (y1 > lat !== y2 > lat) intersections.push(x1 + ((x2 - x1) * (lat - y1)) / (y2 - y1));
      }
      intersections.sort((a, b) => a - b);
      const pitch = step / Math.cos((lat * Math.PI) / 180);
      for (let i = 0; i < intersections.length; i += 2) {
        for (let col = Math.ceil(intersections[i] / pitch); col < intersections[i + 1] / pitch; col++)
          points.push([col * pitch, lat]);
      }
    }
    if (points.length)
      features.push({
        type: "Feature",
        properties: cell.properties,
        geometry: { type: "MultiPoint", coordinates: points },
      });
  }
  return { type: "FeatureCollection", features };
}
