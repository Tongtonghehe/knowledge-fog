// Public geography and personal evidence have separate identities. This module
// only projects the already-loaded catalog. It never creates an observation.
import taxonomy from "../../data/taxonomy.json" with { type: "json" };
import { project } from "./graph.mjs";
import { sphereMath } from "../src/geometry.mjs";
import { sample } from "../src/layout.mjs";

const geo = sphereMath();
const unique = (xs) => [...new Set(xs.filter(Boolean))];
const cap = (xs) => (xs.length > 4 ? [...xs.slice(0, 3), "other"] : xs);
const roots = { 1: "#5b885a", 2: "#ab6059", 3: "#3a7990", 4: "#ac853c" };
const fields = {
  11: "#799041",
  13: "#398670",
  24: "#6b9668",
  28: "#3e8072",
  12: "#a15272",
  14: "#af6b48",
  18: "#a65747",
  20: "#8d648b",
  32: "#b37862",
  33: "#9c5756",
  15: "#587d94",
  16: "#39848a",
  17: "#2b857f",
  19: "#507897",
  21: "#38887d",
  22: "#466da5",
  23: "#387e79",
  25: "#687db0",
  26: "#746499",
  31: "#467591",
  27: "#b1843b",
  29: "#ab7059",
  30: "#96904a",
  34: "#937039",
  35: "#ab6941",
  36: "#9d814a",
};
const familiar = { math: "f26", physics: "f31", economics: "f20" };
const special = { 1702: "#448365", 1704: "#3973a4", 1710: "#408596", 1712: "#789151" };
export const areaKey = (key) => familiar[key] ?? key;
const standard = (k) => k?.replace(/^subfield-/, "");
// Keep an explicit broad field broad. In particular, physics does not imply
// mathematical physics (2610), which is a subfield of mathematics.
const subOf = { algebra: "2602", numerics: "2612", spline: "2612", econ: "2002" };
function zones() {
  const d = {};
  for (const t of taxonomy.domains)
    d["d" + t.id] = { name: t.nameZh, english: t.nameEn, depth: 0, color: roots[t.id] };
  for (const t of taxonomy.fields)
    d["f" + t.id] = {
      name: t.nameZh,
      english: t.nameEn,
      depth: 1,
      color: fields[t.id],
      parent: "d" + t.domainId,
    };
  for (const t of taxonomy.subfields)
    d[t.id] = {
      name: t.nameZh,
      english: t.nameEn,
      depth: 2,
      color: special[t.id] ?? fields[t.fieldId],
      parent: "f" + t.fieldId,
    };
  return d;
}

// Partition roughly equal-area sites by geographic parent. A subject with
// no primary record gets one field site. It is never an article or evidence.
function locate(items) {
  const count = items.length;
  const units = Array.from({ length: count }, (_, i) => sample(i, count));
  // Use the smallest shared topic to keep closely related articles together
  // when their first branches differ. This affects positions only.
  const shared = new Map();
  for (const t of items.filter((t) => !t.slot))
    for (const k of t.plates[4]) {
      const key = t.path[2] + "/" + k;
      if (!shared.has(key)) shared.set(key, []);
      shared.get(key).push(t);
    }
  const byPath = (t) => {
    if (t.slot) return [...t.path, t.id];
    const candidates = t.plates[4]
      .filter((k) => k !== "other")
      .map((k) => shared.get(t.path[2] + "/" + k))
      .filter((rows) => rows.length >= 2 && rows.length <= 8)
      .sort((a, b) => a.length - b.length);
    const nearby = candidates[0];
    const primary = nearby?.[0] ?? t;
    return [...t.path, primary.plates[3][0], nearby ? "near-" + primary.id : t.plates[4][0], t.id];
  };
  const order = items.map((t) => ({ t, path: byPath(t) }));
  function place(rows, points, depth) {
    if (rows.length === 1) {
      rows[0].t.seed = geo.angles(points[0]);
      return;
    }
    const groups = [...Map.groupBy(rows, (r) => r.path[depth]).entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([, bucket]) => bucket);
    if (groups.length === 1) return place(rows, points, depth + 1);
    if (depth === 0) {
      // Start over the meeting point of the four large regions, then let
      // dragging and the passive globe show the opposite hemisphere.
      const bearing = (p) => Math.atan2(p[0], p[1]);
      points.sort((a, b) => bearing(a) - bearing(b));
      for (const set of groups) place(set, points.splice(0, set.length), 1);
      return;
    }
    // On the sphere each recursive cut follows the longest local chord.
    const far = (a) => points.reduce((b, c) => (geo.dot(a, c) < geo.dot(a, b) ? c : b));
    const a = far(points[0]),
      b = far(a);
    const axis = b.map((v, i) => v - a[i]);
    points.sort((x, y) => geo.dot(x, axis) - geo.dot(y, axis));
    let total = 0,
      cut = 1,
      size = 0;
    for (let i = 0; i < groups.length - 1; i++) {
      total += groups[i].length;
      if (Math.abs(2 * total - rows.length) < Math.abs(2 * size - rows.length)) {
        cut = i + 1;
        size = total;
      }
    }
    place(groups.slice(0, cut).flat(), points.slice(0, size), depth);
    place(groups.slice(cut).flat(), points.slice(size), depth);
  }
  place(order, units, 0);
}

export function world(ctx) {
  // Filter before computing descendants and area, even for an older snapshot
  // whose classification graph still contains unobserved reference titles.
  const terms = ctx.graph.terms.filter((t) => Object.hasOwn(ctx.personal, t.id));
  const data = project({ ...ctx, graph: { ...ctx.graph, terms } }, "hybrid", true, true);
  const domains = zones();
  const { palette } = data;
  const branches = ctx.branches ?? {};
  const pathsByKey = new Map();
  const path = (key) => {
    if (pathsByKey.has(key)) return pathsByKey.get(key);
    const parent = domains[key].parent;
    const result = domains[key].depth === 1 ? [parent, key] : [domains[parent].parent, parent, key];
    pathsByKey.set(key, result);
    return result;
  };
  for (const [k, [name, sid, parent]] of Object.entries(branches)) {
    palette[k] = {
      name,
      domain: sid,
      parent,
      color: domains[sid].color,
      layer: parent ? "专题" : "分支",
      scope: "按公开词条的含义整理的学习主题。可沿成员查看出处。",
    };
  }
  for (const [k, t] of Object.entries(palette)) {
    if (k.startsWith("subfield-") && domains[standard(k)]) t.color = domains[standard(k)].color;
    if (t.domain === "math") t.color = k === "algebra" ? "#77619a" : "#8c6993";
    if (t.domain === "physics") t.color = "#44789a";
  }
  const items = [];
  // Rows are immutable. Intern repeated academic paths and colour plates.
  const sharedRows = new Map();
  const aligned = (xs) => {
    const row = cap(xs);
    if (terms.length <= 2048) return row;
    const key = row.join("\u0000");
    if (!sharedRows.has(key)) sharedRows.set(key, row);
    return sharedRows.get(key);
  };
  const occupied = new Set();
  for (const original of data.concepts) {
    const { id } = original;
    const { subs = [], sets = [] } = ctx.hints?.[id] ?? {};
    const manual = !!ctx.history[id]?.length;
    const known = original.claims.filter((c) => original.memberships.includes(c.topic));
    const mapped = (k) => {
      const topic = palette[k];
      return domains[standard(k)] ? standard(k) : (subOf[k] ?? areaKey(standard(topic?.domain)));
    };
    const inferred = manual ? [] : sets.filter((k) => !original.revision || (branches[k] && !original.named));
    const keys = unique([
      ...original.topics.filter((k) => k !== "pending" && !k.startsWith("subfield-")),
      ...inferred,
    ]);
    const assignment = unique([
      ...known.map((c) => mapped(c.topic)),
      ...keys.map(mapped),
      ...(!subs.length && !manual ? [standard(original.home)] : []),
    ]).filter((k) => domains[k]?.depth >= 1);
    const main = unique([...(manual && assignment.length ? assignment : subs), ...assignment]);
    const paths = main.filter((k) => !main.some((other) => domains[other].parent === k)).map(path);
    // A reliable field can survive losing a more specific assignment.
    const field = areaKey(original.home.replace(/^field-/, "f"));
    if (!paths.length && domains[field]?.depth === 1) paths.push([domains[field].parent, field]);
    const ancestry = [0, 1, 2].map((depth) => unique(paths.map((p) => p[depth])));
    const route = paths[0] ?? [];
    if (route[1]) occupied.add(route[1]);
    const broad = keys.filter((k) => palette[k]?.layer === "分支");
    const narrow = keys.filter((k) => palette[k]?.layer === "专题");
    const fallback = paths.length ? unique(paths.map((p) => p.at(-1))) : ["pending"];
    const branchKeys = unique([...broad, ...narrow.map((k) => palette[k]?.parent)]);
    const detail = keys.length ? keys : fallback;
    const plates = [
      ...ancestry.slice(0, 2).map((xs) => (xs.length ? xs : fallback)),
      fallback,
      branchKeys.length ? branchKeys : fallback,
      narrow.length ? narrow : detail,
      detail,
    ].map(aligned);
    items.push({
      ...original,
      home: route.at(-1),
      topics: keys.length ? keys : ["pending"],
      slot: false,
      fields: ancestry.flat(),
      path: route,
      paths,
      plates,
      near: null,
      memberships: unique([...original.memberships, ...inferred]),
    });
  }
  const fieldKeys = Object.keys(domains).filter((k) => domains[k].depth === 1);
  for (const field of fieldKeys) {
    if (occupied.has(field)) continue;
    const { name, parent } = domains[field];
    const route = [parent, field];
    items.push({
      id: "field-" + field,
      label: name,
      title: "",
      home: field,
      path: route,
      paths: [route],
      fields: route,
      plates: [[parent], ...Array(terms.length ? 5 : 1).fill([field])],
      topics: ["pending"],
      members: [],
      memberships: [],
      excluded: [],
      slot: true,
      demoArea: 4,
    });
  }
  // The full taxonomy is a lookup table, never a pre-expanded layer.
  const used = new Set(items.flatMap((t) => t.fields));
  for (const k of Object.keys(domains)) if (!used.has(k)) delete domains[k];
  locate(items);
  // Linear plot size falls with the square root of catalog size. Preserve the
  // overview and ease into a closer reading distance on densely populated maps.
  const density = Math.max(1, Math.sqrt(items.length / 1280));
  const stops = [0.916, 1.56, 2.64, 4.16, 6.3, 9.8, 15.4, 22].map(
    (s, i) => s * density ** Math.min(1, Math.max(0, (i - 3) / 3)),
  );
  return {
    ...data,
    concepts: items,
    domains,
    palette,
    fieldKeys,
    margins: [],
    scales: terms.length ? ["大领域", "学科", "子学科", "分支", "专题", "词条", "细节"] : ["大领域", "学科"],
    stops: terms.length ? stops : [stops[0], stops[1], 3.25],
    density,
  };
}
