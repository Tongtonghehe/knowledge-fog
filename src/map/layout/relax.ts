import type { LayoutConfig } from "../../config.ts";
import type { LngLat } from "../../types.ts";

const rad = Math.PI / 180;
type Vector = [number, number, number];
function unit([lng, lat]: LngLat): Vector {
  const c = Math.cos(lat * rad);
  return [c * Math.cos(lng * rad), c * Math.sin(lng * rad), Math.sin(lat * rad)];
}
function bounded(lng: number, lat: number, cap: number): LngLat {
  const y = Math.max(cap - 80, Math.min(80 - cap, lat));
  const x = 175 - Math.asin(Math.sin(cap * rad) / Math.cos(y * rad)) / rad;
  return [Math.max(-x, Math.min(x, lng)), y];
}

// A fixed equal-area sample is independent of the user's graph. Reserve the seam,
// poles and the small unclassified cell before relaxing field and subfield sites.
export function samples(cfg: LayoutConfig) {
  const results: Vector[] = [];
  const [a, b, c] = unit(cfg.unclassifiedSeed);
  for (let i = 0; i < cfg.sampleCount; i++) {
    const lng = ((i * cfg.goldenAngleDeg) % 360) - 180;
    const lat = Math.asin((2 * i + 1) / cfg.sampleCount - 1) / rad;
    const [x, y] = bounded(lng, lat, cfg.cellCapDeg + 0.01);
    if (x !== lng || y !== lat) continue;
    const v = unit([x, y]);
    if (v[0] * a + v[1] * b + v[2] * c < Math.cos(cfg.cellCapDeg * rad)) results.push(v);
  }
  return results;
}

export function relax(seeds: LngLat[], points: Vector[], cfg: LayoutConfig) {
  let centers = seeds;
  let groups: Vector[][] = [];
  for (let step = 0; step <= cfg.relaxations; step++) {
    const sites = centers.map(unit);
    groups = centers.map(() => []);
    for (const v of points) {
      let max = -Infinity,
        index = 0;
      for (let i = 0; i < sites.length; i++) {
        const s = sites[i];
        const cosine = v[0] * s[0] + v[1] * s[1] + v[2] * s[2];
        if (cosine > max) {
          max = cosine;
          index = i;
        }
      }
      groups[index].push(v);
    }
    if (step === cfg.relaxations) break;
    // A peripheral seed can start outside a narrow parent. Bring it back to the
    // least represented sample instead of leaving an enclave in another field.
    const empty = groups.filter((g) => !g.length).length;
    const uncovered = empty
      ? points
          .map((v) => ({
            v,
            score: Math.max(...sites.map((s) => v[0] * s[0] + v[1] * s[1] + v[2] * s[2])),
          }))
          .sort((a, b) => b.score - a.score)
      : [];
    centers = groups.map((group, i) => {
      if (!group.length && uncovered.length) group.push(uncovered.pop()!.v);
      if (!group.length) return centers[i];
      let x = 0,
        y = 0,
        z = 0;
      for (const p of group) {
        x += p[0];
        y += p[1];
        z += p[2];
      }
      return bounded(Math.atan2(y, x) / rad, Math.atan2(z, Math.hypot(x, y)) / rad, cfg.cellCapDeg + 0.01);
    });
  }
  return { centers, groups };
}
