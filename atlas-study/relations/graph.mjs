// A small, pure adapter from the versioned relationship graph to the existing
// map's plates. No coordinates or screen distances take part in membership.
import { isAtlasId, isPainted as paints } from "../../src/types.ts";
import { inks } from "../src/halftone.mjs";
import { sphereMath, siteIndex } from "../src/geometry.mjs";
import { layout } from "../src/layout.mjs";
import { denseSites } from "../src/dense.mjs";
import { printLayout } from "../src/contrast.mjs";
import { atlasModel } from "../src/model.mjs";
import { bandTools } from "../src/bands.mjs";

const geo = sphereMath();
const fixed = {
  Q7600677: [126, 12],
  Q184793: [235, 3],
  Q2539: [-31, -5],
  Q30642: [38, 18],
  Q857102: [-9, -73],
};
export const modeNames = { hybrid: "百科 + AI", agent: "仅 AI", wiki: "仅百科" };
export const verbs = {
  kind: "下位种类",
  field: "学科归属",
  part: "组成部分",
  use: "方法应用",
  requires: "前置依赖",
  related: "普通关联",
};
export const states = { documented: "百科线索", inferred: "AI 推断", disputed: "有争议" };
export const intensity = ["", "局部", "显著", "核心"];
export { paints };
const unique = (keys) => [...new Set(keys)];
const clip = (keys) => (keys.length > 4 ? [...keys.slice(0, 3), "other"] : keys);

// The visible reference frame stays identical when comparing sources. Rebuild
// structural areas once per current version, not on zoom, filtering or fog.
export function structure({ graph, history }) {
  const children = new Map();
  const raw = (t) => history[t.id]?.at(-1)?.claims ?? graph.profiles.hybrid[t.id] ?? [];
  const list = graph.terms;
  for (const [index, term] of list.entries())
    for (const r of raw(term)) {
      const subject = graph.topics[r.topic]?.subject;
      if (!subject || !paints(r) || r.kind === "use") continue;
      if (!children.has(subject)) children.set(subject, new Map());
      children.get(subject).set(index, r.kind);
    }
  return list.map((t) => {
    const members = [...(children.get(t.id) ?? [])];
    const descendants = members.length;
    const weight = 4 + 2 * Math.log2(1 + descendants);
    const seed = t.seed ?? fixed[t.id];
    const near = !seed && !t.revision ? graph.domains[t.home].focus : null;
    return { ...t, seed, near, members, descendants, demoArea: weight };
  });
}

export function project(ctx, mode = "hybrid", expanded = true, forWorld = false) {
  const { graph, personal, history } = ctx;
  const domains = graph.domains;
  const live = (t) => (mode === "hybrid" ? history[t.id]?.at(-1)?.claims : undefined);
  const claim = (t) => live(t) ?? graph.profiles[mode][t.id] ?? [];
  const enabled = (t, i) => expanded || i < 32 || Object.hasOwn(personal, t.id);
  const active = new Set(
    graph.terms.filter(enabled).flatMap((t) =>
      claim(t)
        .filter(paints)
        .map((r) => r.topic),
    ),
  );
  const palette = {},
    passive = {},
    names = new Map();
  for (const [k, t] of Object.entries(graph.topics)) {
    // Retain the title of an unpainted target without creating a self-area.
    if (forWorld && isAtlasId(k) && !active.has(k)) {
      // A reference-only target can be named in a detail without getting
      // a paint swatch, a member set, a theme or a region on this map.
      passive[k] = t.name;
      continue;
    }
    if (t.subject && (!isAtlasId(k) || active.has(k))) names.set(t.subject, k);
    palette[k] = { ...t, color: t.color ?? inks[k] ?? domains[t.domain].color };
  }
  palette.other = { name: "其余归属", color: "#78766d" };
  palette.pending = { name: "未分专题", color: "#91999c" };
  palette.reserve = { name: "尚未展开", color: "#a8b3bc" };
  const items = structure(ctx).map((t, i) => {
    const named = names.get(t.id),
      hidden = !expanded && i >= 32 && !Object.hasOwn(personal, t.id);
    const claims = hidden ? [] : claim(t);
    const keys = claims.filter(paints).map((c) => c.topic);
    // A same-name anchor is a location for the topic, not self-evidence.
    const topics = hidden ? [] : unique([...(named ? [named] : []), ...keys]);
    const empty = hidden ? "reserve" : "pending";
    if (forWorld)
      return {
        ...t,
        topics: topics.length ? topics : [empty],
        memberships: keys,
        claims,
        named,
        hidden,
        excluded: [],
      };
    const sorted = topics.slice().sort((a, b) => {
      const rank = (k) =>
        k === named
          ? 0
          : claims.find((c) => c.topic === k)?.kind === "kind"
            ? 1
            : palette[k].layer === "分支"
              ? 2
              : 3;
      return rank(a) - rank(b);
    });
    // Give each visible family a representative before reusing a family.
    const across = unique(sorted.map((k) => palette[k].domain));
    const oneEach = across.map((d) => sorted.find((k) => palette[k].domain === d));
    const ordered = sorted.length <= 4 ? sorted : unique([...oneEach, ...sorted]);
    const detail = ordered.length ? clip(ordered) : [empty];
    const top = across.length ? clip(across.slice().sort()) : [empty];
    const layer = (level) =>
      clip(
        across
          .slice()
          .sort()
          .flatMap((d) => {
            const group = ordered.filter((k) => palette[k].domain === d);
            const here = group.filter((k) => palette[k].layer === level);
            return here.length ? here.sort() : level === "分支" ? [d] : group.sort();
          }),
      );
    const plates = topics.length ? [top, layer("分支"), layer("专题"), detail] : [top, top, top, top];
    return {
      ...t,
      fields: across,
      topics: topics.length ? topics : [empty],
      memberships: keys,
      claims,
      named,
      hidden,
      plates,
      excluded: [],
    };
  });
  // Low-coverage ocean only. The remaining landscape is partitioned by structure.
  return {
    concepts: items,
    passive,
    palette,
    domains,
    sections: {},
    margins: [
      [100, -63],
      [95, 48],
      [71, -43],
      [75, 67],
      [122, 77],
      [-179, -69],
      [-130, 79],
    ],
  };
}

// Keep only pairs sharing an actual arc on the weighted sphere. A second-best
// score alone could otherwise join two patches across a narrow third region.
function sharesEdge(sites, i, j, rivals = null, index = null) {
  const a = sites[i],
    b = sites[j],
    axis = a.slice(0, 3).map((v, k) => v - b[k]);
  const h = (b[3] - a[3]) / Math.hypot(...axis);
  if (!(Math.abs(h) < 1)) return false;
  const n = geo.unit(axis),
    u = geo.unit(geo.cross(n, Math.abs(n[1]) < 0.85 ? [0, 1, 0] : [1, 0, 0])),
    v = geo.cross(n, u);
  const radius = Math.sqrt(1 - h * h);
  // On the equal-score circle each rival clips a single angular interval.
  let spans = [[0, Math.PI * 2]];
  const count = rivals?.length ?? sites.length;
  for (let pos = 0; pos < count; pos++) {
    const k = rivals ? rivals[pos] : pos;
    if (k === i || k === j) continue;
    const other = sites[k];
    const dx = a[0] - other[0],
      dy = a[1] - other[1],
      dz = a[2] - other[2];
    const x = radius * (u[0] * dx + u[1] * dy + u[2] * dz);
    const y = radius * (v[0] * dx + v[1] * dy + v[2] * dz);
    const offset = other[3] - a[3] - h * (n[0] * dx + n[1] * dy + n[2] * dz);
    const length2 = x * x + y * y;
    if (offset * offset >= length2) {
      if (offset >= 0) return false;
      continue;
    }
    const arc = Math.acos(offset / Math.sqrt(length2)),
      mid = Math.atan2(y, x),
      turn = 2 * Math.PI;
    const kept = [];
    for (const [lo, hi] of spans) {
      for (let z = -turn; z <= turn; z += turn) {
        const l = Math.max(lo, mid - arc + z);
        const r = Math.min(hi, mid + arc + z);
        if (r - l > 1e-7) kept.push([l, r]);
      }
    }
    if (!kept.length) return false;
    spans = kept;
  }
  if (!index) return true;
  // Local clipping can rule an edge out. To accept it, verify an interior
  // point against every possible winner there. A 3e-7 lead guarantees
  // more than 1e-7 radians of arc since relative speed is at most 2.
  const theta = (spans[0][0] + spans[0][1]) / 2;
  const x = radius * Math.cos(theta),
    y = radius * Math.sin(theta);
  const p = n.map((v0, k) => h * v0 + x * u[k] + y * v[k]);
  const high = geo.dot(p, a) + a[3];
  for (const k of index.near(...p)) {
    if (k !== i && k !== j && geo.dot(p, sites[k]) + sites[k][3] >= high - 3e-7)
      return sharesEdge(sites, i, j);
  }
  return true;
}
function neighbours(edges) {
  const links = [];
  for (const [a, b] of edges) {
    (links[a] ??= []).push(b);
    (links[b] ??= []).push(a);
  }
  return links;
}
export function splitRegions(indices, edges, links = neighbours(edges)) {
  const left = new Set(indices);
  const chunks = [];
  while (left.size) {
    const i = left.values().next().value;
    left.delete(i);
    const chunk = [i];
    for (const a of chunk) for (const next of links[a] ?? []) if (left.delete(next)) chunk.push(next);
    chunks.push(chunk);
  }
  return chunks.sort((a, b) => b.length - a.length || a[0] - b[0]);
}
export function ground(data, n, previous = null) {
  const length = data.concepts.length;
  const same =
    previous &&
    !previous.resized &&
    previous.weights.length === length &&
    data.concepts.every((t, i) => previous.weights[i] === t.demoArea);
  // More samples stabilize small area changes. Large catalogs use sparse
  // scores and need enough samples per plot to keep small anchors clickable.
  const samples = previous
    ? Math.max(22000, Math.min(90000, Math.floor(8000000 / (length + data.margins.length))))
    : 22000;
  if (same && previous.geometry != null)
    return { sites: previous.sites, anchors: previous.anchors, edges: previous.edges };
  const resolution = Math.max(n ?? samples, data.scales ? 12 * length : 0);
  const dense = data.fieldKeys && length > 2048;
  const base = same
    ? previous
    : dense
      ? denseSites(data.concepts, previous)
      : layout(data, resolution, previous, true);
  const links = [];
  // Even a very short edge can join two patches. Sampling is only for area
  // balancing and label placement. Never lose a narrow arc to sampling.
  if (length > 160) {
    const pairs = Array.from({ length }, () => new Set());
    const index = siteIndex(base.sites, 5e-7);
    for (const row of index.cells) {
      if (!row) continue;
      for (const a of row) if (a < length) for (const b of row) if (a !== b) pairs[a].add(b);
    }
    for (const [i, row] of pairs.entries()) {
      const local = [...row].sort((a, b) => a - b);
      for (const j of local)
        if (j > i && j < length && sharesEdge(base.sites, i, j, local, index)) links.push([i, j]);
    }
  } else
    for (let i = 0; i < length; i++)
      for (let j = i + 1; j < length; j++) if (sharesEdge(base.sites, i, j)) links.push([i, j]);
  return { sites: base.sites, anchors: base.anchors, edges: links };
}

export function assemble(data, terrain, trials = 4, previous = null) {
  const { concepts: items, palette } = data;
  const keys = Object.keys(palette);
  const land = { ...terrain, keys, roles: {}, themes: {}, sections: {} };
  const model = atlasModel(data, land, bandTools());
  const groups = {};
  const links = neighbours(land.edges);
  const termIndex = new Map(items.map((t, i) => [t.id, i]));
  for (const k of [...keys, ...Object.keys(model.domains)]) {
    const members = [...model.full.members(k)];
    if (!members.length || ["reserve", "pending", "other"].includes(k)) continue;
    const chunks = splitRegions(members, land.edges, links);
    const patches = chunks.map((ids) => {
      const points = ids.map((i) => land.anchors[i]);
      const center = geo.unit(points.reduce((a, p) => a.map((v, j) => v + p[j]), [0, 0, 0]));
      const i = ids
        .slice()
        .sort((i, j) => geo.dot(center, land.anchors[j]) - geo.dot(center, land.anchors[i]))[0];
      return { ids, i, point: land.anchors[i] };
    });
    const articles = members.filter((i) => !items[i].slot);
    const actual = articles.filter((i) => !palette[k] || items[i].memberships.includes(k));
    groups[k] = { name: model.title(k), members, articles, actual, patches };
    land.themes[k] = {
      members,
      focus: patches[0].point,
      subject: termIndex.get(palette[k]?.subject) ?? -1,
    };
  }
  printLayout(data, 3.75, land, trials, previous, model);
  return { data, land, model, groups, items };
}
export function compare(groups, left, right) {
  const a = groups[left].articles ?? groups[left].members,
    b = groups[right].articles ?? groups[right].members;
  const only = new Set(b),
    shared = a.filter((i) => only.has(i));
  const union = a.length + b.length - shared.length;
  const grade = !shared.length ? 0 : shared.length * 3 <= union ? 1 : shared.length * 3 <= union * 2 ? 2 : 3;
  return { shared, grade, amount: ["暂无交集", "少量", "中量", "大量"][grade] };
}
