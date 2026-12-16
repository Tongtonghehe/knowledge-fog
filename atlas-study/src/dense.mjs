// On dense maps the area-preserving partition already supplies well-spaced
// seeds. Use bounded power weights instead of balancing a second cloud of
// twelve samples per site for hundreds of iterations.
import { sphereMath } from "./geometry.mjs";
const { coord, dot, pose, unit, warp } = sphereMath();

export function denseSites(items, previous) {
  const count = items.length;
  const scale = Math.sqrt(count);
  const side = 2.9 / scale,
    size = Math.ceil(2 / side) + 3;
  const cells = new Map(),
    sites = new Array(count),
    anchors = new Array(count);
  const minGap = new Float64Array(count).fill(4 / count);
  const key = (p) => {
    const cell = (a) => Math.floor((1 + a) / side) + 1;
    return cell(p[0]) + size * (cell(p[1]) + size * cell(p[2]));
  };
  const offsets = [];
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) offsets.push(i + size * (j + size * k));
  function insert(i, p, pinned) {
    const at = key(p);
    const threshold = 0.8 / count;
    // New sites may land on a retained position after a batch insert.
    // Try local alternatives first without moving an older article.
    if (!pinned && previous)
      for (const offset of offsets) {
        const bucket = cells.get(at + offset);
        if (bucket) for (const j of bucket) if (1 - dot(sites[j], p) < threshold) return false;
      }
    for (const offset of offsets) {
      const bucket = cells.get(at + offset);
      if (!bucket) continue;
      for (const j of bucket) {
        const gap = 1 - dot(sites[j], p);
        minGap[j] = Math.min(minGap[j], gap);
        minGap[i] = Math.min(minGap[i], gap);
      }
    }
    if (!cells.has(at)) cells.set(at, []);
    cells.get(at).push(i);
    sites[i] = p;
    return true;
  }
  for (let i = 0; i < count; i++) {
    const site = previous?.sites[i];
    if (site) insert(i, site.slice(0, 3), true);
  }
  for (let i = 0; i < count; i++) {
    if (sites[i]) continue;
    const seed = items[i].seed;
    if (insert(i, coord(...seed), false)) continue;
    const [east, north, center] = pose(...seed);
    for (let j = 1; j <= count; j++) {
      const z = 1 - (2 * j) / count,
        r = Math.sqrt(1 - z * z);
      const a = (j + i) * 2.399963229728653,
        x = r * Math.cos(a),
        y = r * Math.sin(a);
      const p = center.map((v, k) => v * z + east[k] * x + north[k] * y);
      if (insert(i, unit(p), false)) break;
    }
    if (!sites[i]) throw Error("No space for an additional site");
  }
  for (let i = 0; i < count; i++) {
    // Outside the 27 buckets, 1 - dot >= side²/2 > 4/count. Capping a
    // positive offset below the nearest gap guarantees every seed wins at
    // its own position, even when a very large parent sits beside a leaf.
    const bias = Math.min(0.7 * minGap[i], (2.2 * Math.log2(Math.max(1, items[i].demoArea / 4))) / count);
    sites[i].push(bias);
    anchors[i] = warp(sites[i], true);
  }
  return { sites, anchors };
}
