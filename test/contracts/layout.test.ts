import { adjacency } from "../../src/map/layout/colors.ts";
import { geoContains, geoArea } from "d3-geo";
import { it, expect } from "vitest";
import { loadConfig, readJson } from "../../src/config.ts";
import { createSpiralLayout, type Layout } from "../../src/map/index.ts";
import { concept, taxonomy } from "../helpers.ts";

export function layoutContract(layout: Layout) {
  it("相同输入生成相同区域和坐标，所有区域都包含自己的点", () => {
    const geo = layout.build(taxonomy);
    expect(JSON.stringify(geo)).toBe(JSON.stringify(layout.build(taxonomy)));
    expect(geo).toEqual(readJson("data/layout.geojson"));
    const polygons = geo.features.filter((f) => f.geometry.type === "Polygon");
    expect(polygons).toHaveLength(253);
    for (const area of polygons) {
      const sub = area.properties!.subfieldId;
      for (let i = 0; i < 16; i++) {
        const c = concept("probe-" + i, sub === "unclassified" ? null : sub);
        const point = layout.place(c);
        expect(layout.place(c)).toEqual(point);
        expect(geoContains(area, point)).toBe(true);
        expect(Math.abs(point[0]) <= 175 && Math.abs(point[1]) <= 80).toBe(true);
      }
    }
  });
}
layoutContract(createSpiralLayout(loadConfig().layout));

it("按真实共边区分颜色，包括经度接缝，角点接触不算相邻", () => {
  const rectangle = (
    left: number,
    right: number,
    low = 0,
    high = 10,
  ): GeoJSON.Feature<GeoJSON.Polygon> => ({
    type: "Feature",
    properties: {},
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [left, low],
          [left, high],
          [right, high],
          [right, low],
          [left, low],
        ],
      ],
    },
  });
  const wrap = adjacency([rectangle(175, 180), rectangle(-180, -175), rectangle(-175, -160, 10, 15)]);
  expect(wrap).toEqual([new Set([1]), new Set([0]), new Set()]);
  const geo = readJson("data/layout.geojson") as GeoJSON.FeatureCollection;
  const areas = geo.features.filter(
    (f): f is GeoJSON.Feature<GeoJSON.Polygon> => f.geometry.type === "Polygon",
  );
  const colors = areas.map((a) => a.properties!.color);
  expect(new Set(colors).size).toBeGreaterThan(4);
  const adjacent = adjacency(areas);
  expect(adjacent.filter((s) => s.size).length).toBeGreaterThan(200);
  expect(adjacent.every((s, i) => [...s].every((j) => colors[j] !== colors[i] && adjacent[j].has(i)))).toBe(
    true,
  );
  expect(geoArea(geo) / (4 * Math.PI)).toBeGreaterThan(0.7);
});
