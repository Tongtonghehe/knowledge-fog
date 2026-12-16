import { expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { createRenderer, type MapRenderer, type RenderData } from "../../web/src/renderer/index.ts";
import { mapStyle } from "../../web/src/renderer/style.ts";
import { connections } from "../../web/src/renderer/geometry.ts";
import type { MapNode, MapStyle } from "../../src/types.ts";
import style from "../../config/layout.json" with { type: "json" };

const point: MapNode = {
  id: "indigo",
  state: "lit",
  label: "首个节点",
  type: "concept",
  lngLat: [0, 6],
  subfieldId: "x",
  unlockCount: 2,
};
const fringe: MapNode = {
  ...point,
  id: "mint",
  label: "近邻",
  state: "fringe",
  lngLat: [0.5, 6.3],
  unlockCount: 0,
};
const region = Object.keys(style.colors.domains)[0];
const data: RenderData = {
  layout: {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: [0, -34] },
        properties: { kind: "domain-label", nameEn: region, nameZh: "模拟领域" },
      },
      {
        type: "Feature",
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [-3, 3],
              [-3, 9],
              [3, 9],
              [3, 3],
              [-3, 3],
            ],
          ],
        },
        properties: { kind: "cell", subfieldId: "x", fieldId: "y", domainName: region },
      },
    ],
  },
  style: style as unknown as MapStyle,
  view: { unplaced: [], edges: [], cells: [{ subfieldId: "x", state: "lit" }], nodes: [point, fringe] },
  rewards: { subfields: [], fields: [] },
};

export function rendererContract(make: () => MapRenderer) {
  it("挂载、加载、点选、连线、飞入平面、清空和释放 WebGL", async () => {
    const el = document.createElement("div");
    el.style.cssText = "width:360px;height:410px;position:relative";
    document.body.append(el);
    const r = make(),
      selected = vi.fn();
    let zoom = 0;
    try {
      r.mount(el);
      r.onSelect(selected);
      r.onZoom((z) => {
        zoom = z;
      });
      r.setData(data);
      await expect.poll(() => el.dataset.ready, { timeout: 10000 }).toBe("true");
      const canvas = el.querySelector("canvas")!;
      await expect
        .poll(
          async () => {
            await userEvent.click(canvas);
            return selected.mock.calls.at(-1)?.[0];
          },
          { timeout: 4000, interval: 500 },
        )
        .toBe(point.id);
      r.select(point.id, [fringe]);
      r.flyTo(point.id);
      await expect.poll(() => zoom, { timeout: 4000 }).toBeGreaterThanOrEqual(5);
      r.navigate(point.lngLat, 8);
      await expect.poll(() => zoom, { timeout: 5000 }).toBeCloseTo(8, 2);
      r.select(null);
      r.setData({ ...data, view: { unplaced: [], edges: [], cells: [], nodes: [] } });
      r.navigate(point.lngLat, 0);
      await expect.poll(() => zoom, { timeout: 5000 }).toBeCloseTo(0, 2);
      await expect
        .poll(
          async () => {
            await userEvent.click(canvas);
            return selected.mock.calls.at(-1)?.[0];
          },
          { timeout: 4000, interval: 500 },
        )
        .toBeNull();
    } finally {
      r.destroy();
      el.remove();
    }
    expect(el.querySelector("canvas")).toBeNull();
  });
}
rendererContract(createRenderer);
it("跨日期变更线时连线保持短弧", () => {
  const pts = connections([179, 0], [{ ...fringe, lngLat: [-179, 1] }]).features[0].geometry.coordinates;
  expect(pts.length).toBe(32);
  expect(pts.every((p, i) => i === 0 || Math.abs(p[0] - pts[i - 1][0]) < 1)).toBe(true);
});

it("记录地图保留认知等级和路径图层，移除主题运算图层", () => {
  const style = mapStyle(data);
  const ids = style.layers.map((layer) => layer.id);
  expect(ids).toEqual(expect.arrayContaining(["path-ring", "lit-nodes", "mention-nodes", "assistant-nodes"]));
  expect(ids).not.toContain("set-ring");
  expect(ids).not.toContain("area-nodes");
  expect(style.sources).not.toHaveProperty("contours");
});
