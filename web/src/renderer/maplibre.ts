import {
  Map as GLMap,
  setWorkerUrl,
  type GeoJSONSource,
  type MapMouseEvent,
  type ExpressionSpecification,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import type { LngLat, MapNode } from "../../../src/types.ts";
import type { MapRenderer, RenderData } from "./index.ts";
import { connections, empty } from "./geometry.ts";
import { levels, stateLabel } from "../levels.ts";
import { mapStyle } from "./style.ts";

export type { ExpressionSpecification, LayerSpecification, StyleSpecification } from "maplibre-gl";
setWorkerUrl(workerUrl);
function dashedRing() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext("2d")!;
  ctx.beginPath();
  ctx.arc(16, 16, 10, 0, Math.PI * 2);
  ctx.fillStyle = "#101826";
  ctx.fill();
  ctx.strokeStyle = "#d6d9e3";
  ctx.lineWidth = 3;
  ctx.setLineDash([6, 4.47]);
  ctx.stroke();
  return ctx.getImageData(0, 0, 32, 32);
}
const FOV = 24;
const halfFov = Math.tan((FOV * Math.PI) / 360);
const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const distance = (height: number) => height / (2 * halfFov);

function homeZoom(container: HTMLElement) {
  const h = container.clientHeight,
    w = container.clientWidth;
  const projected = Math.min(h * 0.406, w * (w < 760 ? 0.435 : 0.318));
  const ratio = projected / distance(h);
  const radius = projected * (ratio + Math.sqrt(1 + ratio * ratio));
  return Math.max(0, Math.min(2.78, Math.log2((2 * Math.PI * radius) / 512)));
}

function atmosphere(map: GLMap, ring: HTMLElement, data: RenderData) {
  const { globeUntilZoom: full, mercatorFromZoom: flat } = data.style.projection;
  const progress = Math.min(1, Math.max(0, (map.getZoom() - full) / (flat - full)));
  ring.style.opacity = String(1 - progress);
  if (progress === 1) return;
  const radius =
    (512 * Math.pow(2, map.getZoom())) / (2 * Math.PI * Math.cos((map.getCenter().lat * Math.PI) / 180));
  const apparent = radius / Math.sqrt(1 + (2 * radius) / distance(map.getContainer().clientHeight));
  ring.style.width = 2 * apparent + "px";
}

export function createRenderer(): MapRenderer {
  let container: HTMLElement, map: GLMap | undefined, data: RenderData;
  let ring: HTMLElement, hint: HTMLElement;
  let region: ((id: string) => void) | undefined;
  let failed: () => void = () => {};
  let lastLayout: RenderData["layout"] | undefined, lastCells: RenderData["view"]["cells"] | undefined;
  let names = new Map<string, string>();
  let loaded = false;
  let selection: string | null = null;
  let neighbors: MapNode[] = [];
  let notify: (id: string | null) => void = () => {};
  let zoomed: (zoom: number) => void = () => {};
  let viewAtLoad: (() => void) | undefined;
  let resize: ResizeObserver;
  const home = () => {
    // Favor the two most explored adjacent domains, regardless of their configured positions.
    const fieldCounts = new Map(data.rewards.fields.map((f) => [f.fieldId, f.litSubfields]));
    const labels = data.layout.features.filter((f) => f.properties?.kind === "domain-label");
    const regions = labels
      .map((f) => {
        const cells = data.layout.features.filter((s) => s.properties?.domainName === f.properties?.nameEn);
        const ids = new Set(cells.map((s) => s.properties?.fieldId));
        const count = [...ids].reduce((sum, id) => sum + (fieldCounts.get(id) ?? 0), 0);
        return { x: f.geometry.type === "Point" ? f.geometry.coordinates[0] : 0, count };
      })
      .sort((a, b) => b.count - a.count || a.x - b.x);
    const main = regions[0]?.x ?? 0;
    const next = regions.find((r, i) => i > 0 && r.count && Math.abs(r.x - main) < 110);
    const lng = next ? main + (next.x - main) * 0.37 : main;
    return { center: [lng, 6] as LngLat, zoom: homeZoom(container) };
  };
  const source = (name: string) => map!.getSource<GeoJSONSource>(name)!;

  function drawSelection() {
    if (!map || !loaded) return;
    const node = data.view.nodes.find((n) => n.id === selection);
    void source("focus").setData(
      node
        ? {
            type: "Feature",
            properties: { label: node.label },
            geometry: { type: "Point", coordinates: node.lngLat },
          }
        : empty,
    );
    const hidden: ExpressionSpecification = ["!=", ["get", "id"], node?.id ?? ""];
    map.setFilter("node-labels", hidden);
    map.setFilter("discovery-labels", ["all", hidden, ["==", ["get", "preview"], true]]);
    const route = data.overlay?.path ?? [];
    if (route.length > 1) {
      const routeNodes = route.map((id) => data.view.nodes.find((n) => n.id === id)!);
      const features = routeNodes.slice(1).flatMap((n, i) => connections(routeNodes[i].lngLat, [n]).features);
      for (const f of features) {
        f.properties!.lit = true;
      }
      void source("edges").setData({ type: "FeatureCollection", features });
    } else void source("edges").setData(node ? connections(node.lngLat, neighbors) : empty);
  }

  function update() {
    if (!loaded || !map) return;
    if (lastLayout !== data.layout) {
      names = new Map(
        data.layout.features
          .filter((f) => f.properties?.kind === "cell")
          .map((f) => [f.properties!.subfieldId, f.properties!.domainName]),
      );
      lastLayout = data.layout;
    }
    if (lastCells !== data.view.cells) {
      for (const id of ["layout", "texture", "shades"]) {
        map.removeFeatureState({ source: id });
        for (const cell of data.view.cells)
          map.setFeatureState({ source: id, id: cell.subfieldId }, { state: cell.state });
      }
      lastCells = data.view.cells;
    }
    const { path = [], emphasis = [] } = data.overlay ?? {};
    const extra = new Set(emphasis);
    const featured = new Set(
      data.view.nodes
        .filter((n) => n.state === "lit")
        .sort((a, b) => (b.asOf ?? "").localeCompare(a.asOf ?? ""))
        .slice(0, 12)
        .map((n) => n.id),
    );
    void source("nodes").setData({
      type: "FeatureCollection",
      features: data.view.nodes.map((n) => ({
        type: "Feature",
        properties: {
          id: n.id,
          label: n.label,
          state: n.state,
          level: n.level ?? "",
          due: !!n.due,
          role: n.legacy ? "legacy" : n.level ? "user" : "assistant",
          domainName: names.get(n.subfieldId) ?? "",
          strength: n.level ? [0.26, 0.45, 0.6, 0.74, 0.87, 1][levels.indexOf(n.level)] : 0.7,
          featured: extra.has(n.id),
          path: path.includes(n.id),
          preview: path.length ? path.includes(n.id) : featured.has(n.id),
          priority: path.includes(n.id)
            ? 0
            : n.state === "lit"
              ? 1
              : extra.has(n.id)
                ? 2
                : n.state === "mentioned"
                  ? 3
                  : 4,
        },
        geometry: { type: "Point", coordinates: n.lngLat },
      })),
    });
    drawSelection();
  }

  function hit(e: MapMouseEvent) {
    if (!map || !loaded) return;
    const { x, y } = e.point,
      r = e.originalEvent.type === "click" ? 7 : 3;
    const features = map.queryRenderedFeatures(
      [
        [x - r, y - r],
        [x + r, y + r],
      ],
      {
        layers: [
          "mention-nodes",
          "legacy-nodes",
          "assistant-nodes",
          "reference-nodes",
          "discovery-labels",
          "lit-nodes",
          "fringe-nodes",
          "node-labels",
          "domain-labels",
          "field-labels",
          "subfield-labels",
        ],
      },
    );
    const pins = features.filter((f) => f.layer.id.endsWith("-nodes"));
    return (
      pins.sort(
        (a, b) =>
          map!.project((a.geometry as GeoJSON.Point).coordinates as LngLat).dist(e.point) -
          map!.project((b.geometry as GeoJSON.Point).coordinates as LngLat).dist(e.point),
      )[0] ?? features[0]
    );
  }

  function initialize() {
    const initial = home();
    map = new GLMap({
      container,
      style: mapStyle(data),
      ...initial,
      minZoom: 0,
      maxZoom: 13,
      attributionControl: false,
      pitchWithRotate: false,
      dragRotate: false,
      maxPitch: 0,
      renderWorldCopies: false,
      canvasContextAttributes: { antialias: true, alpha: true },
      fadeDuration: reduceMotion() ? 0 : 160,
    });
    map.setVerticalFieldOfView(FOV);
    map.touchZoomRotate.disableRotation();
    map.getCanvas().setAttribute("aria-label", "知识地图。方向键平移，加减键缩放，也可以搜索知识点。");
    ring = document.createElement("div");
    ring.className = "atmosphere";
    hint = document.createElement("div");
    hint.className = "map-hint";
    hint.hidden = true;
    container.append(ring, hint);
    const sync = () => {
      if (!map) return;
      atmosphere(map, ring, data);
      zoomed(map.getZoom());
    };
    map.setMissingStyleImageResolver((id) => {
      if (id === "assistant-ring" && map && !map.hasImage(id))
        map.addImage(id, dashedRing(), { pixelRatio: 2 });
    });
    map.on("move", sync);
    map.on("webglcontextlost", () => failed());
    map.on("error", (e) => {
      if (!loaded) failed();
      console.warn(e.error.message);
    });
    map.on("load", () => {
      loaded = true;
      update();
      sync();
      viewAtLoad?.();
      viewAtLoad = undefined;
      container.dataset.ready = "true";
    });
    map.on("click", (e) => {
      const found = hit(e);
      hint.hidden = true;
      if (found?.properties.kind?.endsWith("-label")) {
        if (region && found.properties.id) {
          region(found.properties.id);
          return;
        }
        const kind = found.properties.kind;
        api.navigate(
          (found.geometry as GeoJSON.Point).coordinates as LngLat,
          kind === "domain-label" ? 3.6 : kind === "field-label" ? 4.9 : 6.1,
        );
        return;
      }
      notify(found?.properties.id ?? null);
    });
    map.on("mousemove", (e) => {
      if (!map || map.isMoving()) return;
      const found = hit(e);
      map.getCanvas().style.cursor = found ? "pointer" : "";
      const name = found?.properties.label;
      hint.hidden = !name;
      if (name) {
        const node = data.view.nodes.find((n) => n.id === found?.properties.id);
        hint.textContent =
          name + (node ? " · " + stateLabel(node) : "") + (found?.properties.due ? " · 待复核" : "");
        hint.style.left = Math.min(container.clientWidth - 94, Math.max(e.point.x, 94)) + "px";
        hint.style.top = Math.max(e.point.y - 18, 44) + "px";
      }
    });
    map.on("mouseout", () => {
      hint.hidden = true;
    });
    map.on("movestart", () => {
      hint.hidden = true;
    });
    sync();
    let oldZoom = initial.zoom;
    resize = new ResizeObserver(() => {
      if (!map || !container.clientHeight || !container.clientWidth) return;
      const atHome = Math.abs(map.getZoom() - oldZoom) < 0.01;
      map.resize();
      oldZoom = homeZoom(container);
      if (atHome) map.setZoom(oldZoom);
      sync();
    });
    resize.observe(container);
  }

  const api: MapRenderer = {
    mount(el) {
      container = el;
    },
    setData(next) {
      const firstDiscovery = !data?.view.nodes.length && next.view.nodes.length > 0;
      data = next;
      if (!map) initialize();
      else {
        update();
        if (firstDiscovery && !selection) api.navigate();
      }
    },
    select(id, related = []) {
      selection = id;
      neighbors = related;
      drawSelection();
    },
    onSelect(fn) {
      notify = fn;
    },
    onRegion(fn) {
      region = fn;
    },
    onError(fn) {
      failed = fn;
    },
    camera() {
      return map ? { center: map.getCenter().toArray() as LngLat, zoom: map.getZoom() } : undefined;
    },
    fit(ids) {
      if (!map || !loaded) {
        viewAtLoad = () => api.fit(ids);
        return;
      }
      map.resize();
      const selected = new Set(ids);
      const points = data.view.nodes.filter((n) => selected.has(n.id)).map((n) => n.lngLat);
      if (!points.length) return;
      const lng = points.map((p) => p[0]),
        lat = points.map((p) => p[1]);
      const left = Math.min(...lng),
        right = Math.max(...lng);
      const bottom = Math.min(...lat),
        top = Math.max(...lat);
      if (right - left > 180) {
        api.navigate(points[0], 2.2);
        return;
      }
      const size = Math.min(container.clientWidth, container.clientHeight);
      map.fitBounds(
        [
          [left, bottom],
          [right, top],
        ],
        {
          padding: Math.floor(Math.min(132, size * 0.22)),
          maxZoom: 5.75,
          linear: true,
          duration: reduceMotion() ? 0 : 730,
        },
      );
    },
    onZoom(fn) {
      zoomed = fn;
    },
    flyTo(id) {
      const node = data.view.nodes.find((n) => n.id === id);
      if (!node) return;
      if (!loaded) {
        viewAtLoad = () => api.flyTo(id);
        return;
      }
      map!.resize();
      const small = container.clientWidth < 760;
      const offset: [number, number] = [0, 0];
      const density =
        selection === id
          ? neighbors.length
          : data.view.nodes.filter((n) => n.subfieldId === node.subfieldId).length;
      const targetZoom = (small ? 5.03 : 5.29) + Math.min(1.85, Math.max(0, Math.log2(density / 24) * 0.45));
      map!.easeTo({
        center: node.lngLat,
        zoom: Math.max(targetZoom, Math.min(map!.getZoom(), 9)),
        offset,
        duration: reduceMotion() ? 0 : 840,
      });
    },
    navigate(center, zoom) {
      if (!loaded) {
        viewAtLoad = () => api.navigate(center, zoom);
        return;
      }
      map!.resize();
      const init = home();
      hint.hidden = true;
      map!.easeTo({
        center: center ?? init.center,
        zoom: zoom ?? init.zoom,
        bearing: 0,
        duration: reduceMotion() ? 0 : 720,
      });
    },
    zoomBy(delta) {
      if (map) map.zoomTo(map.getZoom() + delta, { duration: reduceMotion() ? 0 : 350 });
    },
    destroy() {
      resize?.disconnect();
      loaded = false;
      map?.remove();
      map = undefined;
      ring?.remove();
      hint?.remove();
      lastLayout = undefined;
      lastCells = undefined;
      delete container.dataset.ready;
    },
  };
  return api;
}
