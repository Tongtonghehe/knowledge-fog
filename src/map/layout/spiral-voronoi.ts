import { geoInterpolate } from "d3-geo";
import { geoVoronoi } from "d3-geo-voronoi";
import type { LayoutConfig } from "../../config.ts";
import { UNCLASSIFIED, type LngLat, type TaxonomyFile, type TaxonomyNode } from "../../types.ts";
import type { Layout } from "./index.ts";
import { colorCells } from "./colors.ts";
import { samples, relax } from "./relax.ts";
import { bearing, dest, gd } from "./sphere.ts";

interface Site {
  center: LngLat;
  subfieldId: string;
  fieldId: string | null;
  domainName: string | null;
}
function sorted<T extends TaxonomyNode>(nodes: T[]) {
  return [...nodes].sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
}

function randomFor(id: string) {
  let seed = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(id)) seed = Math.imul(seed ^ byte, 0x01000193);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function check(p: LngLat): LngLat {
  if (!(Math.abs(p[0]) <= 175 && Math.abs(p[1]) <= 80))
    throw new Error("地图超出安全范围，请调整 config/layout.json " + p);
  return p;
}

function capRing(ring: number[][], center: LngLat, cap: number) {
  const points: LngLat[] = [];
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1] as LngLat,
      b = ring[i] as LngLat;
    const interpolate = geoInterpolate(a, b);
    const count = Math.max(1, Math.ceil(gd(a, b)));
    for (let j = 0; j < count; j++) {
      const p = interpolate(j / count);
      points.push(check(gd(center, p) > cap ? dest(center, bearing(center, p), cap) : p));
    }
  }
  points.push(points[0]);
  return points;
}

export function createSpiralLayout(cfg: LayoutConfig): Layout {
  const circles = new Map<string, { center: LngLat; radius: number }>();
  const spiral = (center: LngLat, i: number, step: number) =>
    dest(center, cfg.goldenAngleDeg * i, step * Math.sqrt(i + 0.5));

  return {
    build(taxonomy: TaxonomyFile) {
      const sites: Site[] = [];
      const labels: GeoJSON.Feature<GeoJSON.Point>[] = [];
      function label(kind: string, { id, nameEn, nameZh }: TaxonomyNode, center: LngLat) {
        labels.push({
          type: "Feature",
          properties: { kind, id, nameEn, nameZh },
          geometry: { type: "Point", coordinates: check(center) },
        });
      }
      const fields = sorted(taxonomy.domains).flatMap((d) => {
        const center = cfg.domainCenters[d.nameEn];
        if (!center || !cfg.colors.domains[d.nameEn])
          throw new Error("请在 config/layout.json 配置 " + d.nameEn);
        label("domain-label", d, center);
        return sorted(taxonomy.fields.filter((f) => f.domainId === d.id)).map((f, i) => ({
          field: f,
          domainName: d.nameEn,
          seed: spiral(center, i, cfg.fieldSpiralDeg),
        }));
      });
      const { centers, groups } = relax(
        fields.map((f) => f.seed),
        samples(cfg),
        cfg,
      );
      fields.forEach(({ field, domainName }, i) => {
        const origin = centers[i];
        label("field-label", field, origin);
        const children = sorted(taxonomy.subfields.filter((s) => s.fieldId === field.id));
        if (!children.length) return;
        // Scale the seed spacing to fit each parent, including fields with many children.
        const radius = (Math.sqrt((4 * groups[i].length) / cfg.sampleCount) * 180) / Math.PI;
        const step = Math.min(cfg.subfieldSpiralDeg, radius / Math.sqrt(children.length));
        const seeds = children.map((_, j) => spiral(origin, j, step));
        const positions = relax(seeds, groups[i], cfg).centers;
        children.forEach((s, j) => {
          sites.push({ center: positions[j], subfieldId: s.id, fieldId: field.id, domainName });
          label("subfield-label", s, positions[j]);
        });
      });
      sites.push({
        center: cfg.unclassifiedSeed,
        subfieldId: UNCLASSIFIED,
        fieldId: null,
        domainName: null,
      });
      label(
        "subfield-label",
        { id: UNCLASSIFIED, nameZh: "未归类", nameEn: "Unclassified", wikidata: null },
        cfg.unclassifiedSeed,
      );
      const polygons = geoVoronoi(sites.map((s) => s.center)).polygons();
      circles.clear();
      const cells = sites.map(({ center, ...properties }, i): GeoJSON.Feature<GeoJSON.Polygon> => {
        const nearest = Math.min(...sites.map((s, j) => (i === j ? Infinity : gd(center, s.center))));
        if (nearest < 1e-5) throw new Error("子领域中心重叠，请调整 config/layout.json");
        const radius = cfg.conceptCapRatio * Math.min(cfg.cellCapDeg, nearest / 2);
        circles.set(properties.subfieldId, { center, radius });
        const boundary = capRing(polygons.features[i].geometry.coordinates[0], center, cfg.cellCapDeg);
        return {
          type: "Feature",
          properties: { kind: "cell", ...properties },
          geometry: { type: "Polygon", coordinates: [boundary] },
        };
      });
      colorCells(cells, cfg.colors);
      return { type: "FeatureCollection", features: [...cells, ...labels] };
    },
    place(concept) {
      const site = circles.get(concept.subfieldId ?? UNCLASSIFIED);
      if (!site) throw new Error("缺少布局区域，请先运行 fog layout");
      const random = randomFor(concept.id);
      return check(dest(site.center, 360 * random(), site.radius * Math.sqrt(random())));
    },
  };
}
