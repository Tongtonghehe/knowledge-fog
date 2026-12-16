import type { LayoutConfig } from "../../config.ts";

type Cell = GeoJSON.Feature<GeoJSON.Polygon>;

// Compare actual clipped arcs, not the dual graph. A shared vertex is insufficient.
// Round at sub-metre scale to absorb tiny interpolation errors on reversed arcs.
export function adjacency(cells: Cell[]) {
  const edges = new Map<string, number>();
  const neighbors = cells.map(() => new Set<number>());
  cells.forEach((cell, index) => {
    let prev = "";
    for (const [x, y] of cell.geometry.coordinates[0]) {
      const meridian = Math.round(x * 1e6);
      const current = (meridian === 180e6 ? -180e6 : meridian) + "," + Math.round(y * 1e6);
      if (prev && prev !== current) {
        const key = prev < current ? prev + "/" + current : current + "/" + prev;
        const other = edges.get(key);
        if (other === undefined) edges.set(key, index);
        else if (other !== index) {
          neighbors[index].add(other);
          neighbors[other].add(index);
        }
      }
      prev = current;
    }
  });
  return neighbors;
}

function rgb(hex: string) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

// Compare the dimmest state on the background. Luma takes precedence so adjacent
// regions are not distinguished only by hue. RGB distance breaks close ties.
export function colorCells(cells: Cell[], colors: LayoutConfig["colors"]) {
  const { palettes, unclassified, fogOpacity, background } = colors;
  const neighbors = adjacency(cells);
  const base = rgb(background);
  const swatches = new Map(
    [...Object.values(palettes).flat(), unclassified].map((hex) => [
      hex,
      rgb(hex).map((v, i) => Math.round(base[i] + (v - base[i]) * fogOpacity)),
    ]),
  );
  function distance(a: string, b: string) {
    const other = swatches.get(b)!;
    const [r, g, t] = swatches.get(a)!.map((v, i) => v - other[i]);
    return Math.abs(0.21 * r + 0.72 * g + 0.07 * t) + 0.05 * Math.hypot(r, g, t);
  }
  const painted: string[] = [];
  function paint(i: number) {
    const domain = cells[i].properties!.domainName;
    const palette = domain ? palettes[domain] : [unclassified];
    if (!palette) throw new Error("缺少色板 " + domain);
    const taken = [...neighbors[i]].map((j) => painted[j]).filter(Boolean);
    const score = (hex: string) => Math.min(...taken.map((other) => distance(hex, other)));
    painted[i] = palette.reduce((best, c) => (score(c) > score(best) ? c : best), painted[i] ?? palette[0]);
  }
  // Prefer sites with many already-colored neighbors. Two local passes let early
  // choices account for the neighbors that were initially uncolored.
  const pending = cells.map((_, i) => i);
  const degree = (a: number, b: number) => neighbors[b].size - neighbors[a].size;
  const count = cells.map(() => 0);
  pending.sort(degree);
  while (pending.length) {
    pending.sort((a, b) => count[b] - count[a] || degree(a, b));
    const i = pending.shift()!;
    paint(i);
    for (const j of neighbors[i]) count[j]++;
  }
  for (let t = 0; t < 2; t++) cells.forEach((_, i) => paint(i));
  cells.forEach((c, i) => {
    c.properties!.color = painted[i];
  });
}
