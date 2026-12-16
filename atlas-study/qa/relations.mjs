// The old curated memberships are held out until scoring. Agreement measures
// continuity with this atlas, not factual accuracy or generalisation.
import assert from "node:assert/strict";
import { publicRelations } from "../../src/taxonomy/index.ts";
import { readAtlas } from "../src/catalog.mjs";
import { sphereMath } from "../src/geometry.mjs";
import { drawing, recall, remember } from "../src/continuity.mjs";
import { sample } from "../src/layout.mjs";
import { paperLab, difference } from "../src/contrast.mjs";
import { screenPrint } from "../src/halftone.mjs";
import { project, ground, assemble, compare, paints, splitRegions } from "../relations/graph.mjs";
import { sheets } from "../relations/details.mjs";
import { readingFilters, visibleGroups } from "../relations/filters.mjs";

const graph = publicRelations(),
  ctx = { graph, history: {}, personal: {} };
const geo = sphereMath(),
  terrain = ground(project(ctx), 64000);
const first = graph.terms.slice(0, 32);
const reference = readAtlas();
const old = new Set(reference.concepts.map((t) => t.id));
assert.equal(old.size, 32);
assert.deepEqual(old, new Set(first.map((t) => t.id)));
const flags = reference.evidence;
const blind = publicRelations({ reviewed: false });
assert.deepEqual(blind.profiles.agent, graph.profiles.agent);
assert.deepEqual(blind.profiles.wiki, graph.profiles.wiki);
const initial = new Set(
  first.flatMap((t) => blind.profiles.hybrid[t.id].filter(paints).map((r) => t.id + "/" + r.topic)),
);
const positive = new Set(flags.filter((row) => row[2]).map(([id, k]) => id + "/" + k));
assert.equal(initial.size, 78);
assert.equal(positive.size, 55);
assert.equal(initial.intersection(positive).size, 51);
assert.deepEqual(new Set(Object.keys(graph.references)), initial.symmetricDifference(positive));
assert.equal(
  Object.values(blind.profiles.hybrid)
    .flat()
    .filter((r) => r.status === "documented").length,
  99,
);
const rows = {};
for (const [mode, profile] of Object.entries(graph.profiles)) {
  const entries = Object.values(profile).flat();

  const visible = first.map((t) => profile[t.id].filter(paints));
  const matched = flags.filter(([id, k]) => profile[id].some((r) => paints(r) && r.topic === k));
  const score = {
    coverage: visible.filter((r) => r.length).length,
    claims: visible.flat().length,
    multiple: visible.filter((r) => r.length > 1).length,
    agree: matched.filter((v) => v[2]).length,
    contradict: matched.filter((v) => !v[2]).length,
    full: entries.length,
    painted: entries.filter(paints).length,
  };
  rows[mode] = score;
  assert.equal(score.contradict, 0);
  const folded = project(ctx, mode, false),
    full = project(ctx, mode, true);
  assert.equal(folded.concepts.filter((t) => t.hidden).length, 16);
  assert.deepEqual(folded.concepts.slice(0, 32), full.concepts.slice(0, 32));
  assert.deepEqual(
    full.concepts.map((t) => t.demoArea),
    project(ctx).concepts.map((t) => t.demoArea),
  );
  const scene = assemble(full, terrain, 6),
    { land, items, groups, model } = scene;
  const view = sheets(scene, ctx, mode);
  for (const [i, t] of items.entries()) {
    assert.equal(geo.owner(land.anchors[i], land), i, t.label);
    assert.ok(t.plates.every((a) => a.length > 0 && a.length <= 4));
    assert.ok(!view.entry(i).includes("undefined"));
    for (const k of t.fields) assert.ok(model.full.members(k).has(i));
  }
  for (const [k, g] of Object.entries(groups)) {
    assert.deepEqual(
      g.patches.flatMap((p) => p.ids).sort((a, b) => a - b),
      g.members,
    );
    for (const [part, p] of g.patches.entries()) {
      assert.equal(splitRegions(p.ids, land.edges).length, 1);
      assert.ok(!view.region(k, part).includes("undefined"));
    }
  }
  if (mode !== "hybrid") continue;
  assert.equal(entries.filter((r) => r.status === "documented").length, 92);
  assert.equal(score.claims, 81);
  assert.equal(score.painted, 122);
  for (const [target, ref] of Object.entries(graph.references)) {
    const [id] = target.split("/");
    assert.ok(view.entry(items.findIndex((t) => t.id === id)).includes(ref.url), target);
  }
  assert.deepEqual(
    groups.math.patches.map((p) => p.ids.length),
    [10, 5],
  );
  const find = (id) => items.findIndex((t) => t.id === id);
  const spline = find("Q2083109"),
    prompt = find("Q108941486"),
    rag = find("Q121362277"),
    tune = find("Q117286419");
  assert.equal(items[spline].memberships.length, 7);
  assert.equal(items[spline].plates[3].at(-1), "other");
  assert.ok(groups.math.patches[1].ids.includes(spline));
  assert.ok(!groups.parametric.members.includes(spline));
  assert.ok(groups.math.members.some((i) => items[i].fields.length === 1));
  assert.deepEqual(compare(groups, "prompt", "rag").shared, [prompt]);
  assert.ok(!groups.prompt.members.includes(rag));
  assert.deepEqual(
    ["1704", "1702", "physics", "economics"].map((k) => compare(groups, "math", k).shared.length),
    [9, 5, 4, 2],
  );
  const lab = land.shades.slice(0, items.length).map((p) => p.map(paperLab));
  const gap = (i, j, l = 3) => difference(lab[i][l], lab[j][l]);
  const gaps = [0, 1, 2, 3].map((l) =>
    Math.min(
      ...land.edges
        .filter(([a, b]) => l === 3 || items[a].plates[l].join() !== items[b].plates[l].join())
        .map(([a, b]) => gap(a, b, l)),
    ),
  );
  const peak = Math.max(...lab.flatMap((p) => p.slice(1).map((c, i) => difference(c, p[i]))));
  console.log(
    "混合版相邻色差下限",
    gaps.map((n) => n.toFixed(2)),
    "提示工程与微调、RAG",
    [gap(prompt, tune), gap(prompt, rag)].map((n) => n.toFixed(2)),
    "最大层间色差",
    peak.toFixed(2),
  );
  assert.ok(Math.min(...gaps) > 2.6 && peak < 4.3 && Math.min(gap(prompt, tune), gap(prompt, rag)) > 5);
  const plate = screenPrint(land, model, geo);
  const [lon, lat] = geo.angles(land.anchors[spline]);
  const camera = {
    width: 410,
    height: 360,
    cx: 205,
    cy: 180,
    r: 350,
    lon,
    lat,
    frame: geo.pose(lon, lat),
    active: -1,
    zoom: 2,
    scene: model.full,
  };
  const fullDots = plate.paint(camera).dots.slice();
  // Do not let a public neighbour, a mention or an assistant reply inherit
  // a personal grade. The neutral background must never be a click target.
  const personal = {
    [items[spline].id]: { state: "lit", level: "understood" },
    [items[rag].id]: { state: "mentioned", level: null },
    [items[prompt].id]: { state: "mentioned", level: "mentioned" },
    [items[tune].id]: { state: "lit", level: "applied" },
  };
  const filters = readingFilters(items, personal);
  const picked = (key) => filters.get(key).indices;
  assert.deepEqual(picked("l2"), new Set([spline]));
  assert.deepEqual(picked("l1"), new Set([prompt]));
  assert.deepEqual(picked("unrated"), new Set([rag]));
  assert.deepEqual(picked("lit"), new Set([spline, tune]));
  assert.deepEqual(picked("practice"), new Set([tune]));
  assert.deepEqual(picked("personal"), picked("lit").union(picked("mentioned")));
  assert.deepEqual(picked("map"), picked("personal"));
  assert.equal(picked("map").size, 4);
  assert.equal(filters.has("reference"), false);
  const single = visibleGroups(groups, picked("l2"));
  assert.deepEqual(single.math.articles, [spline]);
  assert.equal(single.math.patches[0].i, spline);
  assert.equal(groups.math.patches.length, 2);
  const mask = plate.paint({ ...camera, matches: picked("l2") }).dots;
  assert.equal(mask.length, fullDots.length);
  let preserved = 0,
    quiet = 0;
  for (let j = 0; j < mask.length; j += 4) {
    const spot = plate.pick(mask[j], mask[j + 1]);
    if (spot) {
      assert.equal(spot.item, spline);
      assert.deepEqual(mask.subarray(j, j + 4), fullDots.subarray(j, j + 4));
      preserved++;
    } else if (mask[j + 3] < 0.3) quiet++;
  }
  assert.ok(preserved > 0 && quiet > 0);
  assert.deepEqual(plate.paint(camera).dots, fullDots);
  for (const key of items[spline].plates[3].filter((k) => k !== "other")) {
    const alone = plate.paint({ ...camera, pin: key, pinZoom: 2 }).dots;
    const matching = [];
    for (let i = 0; i < fullDots.length; i += 4)
      if (plate.names[fullDots[i + 2]] === key) matching.push(...fullDots.slice(i, i + 4));
    assert.ok(matching.length > 0);
    assert.deepEqual([...alone], matching);
  }
}
console.table(rows);
assert.deepEqual(
  Object.values(rows).map((s) => s.agree),
  [24, 49, 54],
);
const invented = structuredClone(ctx);
const t = graph.terms[0];
invented.history[t.id] = [
  {
    at: "2026-12-15",
    claims: Array.from({ length: 80 }, (_, j) => {
      const topic = "custom" + j,
        domain = "new" + j;
      invented.graph.domains[domain] = { name: domain, focus: [0, 0], color: "#647d98" };
      invented.graph.topics[topic] = { name: topic, layer: "专题", scope: "范围", domain };
      return { topic, status: "inferred", kind: "use", strength: 1, reason: "合成压力样本" };
    }),
  },
];
const stress = assemble(project(invented), terrain, 1);
assert.ok(stress.items[0].plates.every((p) => p.length <= 4));
assert.ok(stress.groups.new79.members.includes(0) && stress.groups.custom79.members.includes(0));
assert.equal(stress.items[0].memberships.length, 80);
assert.ok(sheets(stress, invented, "hybrid").entry(0).includes("custom79"));
const fake = {
  x: { members: [1, 2] },
  a: { members: [2, 3] },
  b: { members: [1, 2, 3] },
  c: { members: [1, 2] },
  d: { members: [3] },
};
assert.deepEqual(
  ["d", "a", "b", "c"].map((k) => compare(fake, "x", k).grade),
  [0, 1, 2, 3],
);
console.log("48 词条、三来源、实际相邻边、飞地、交集、单色与 80 重归属检查通过");

// Compare consecutive full maps, independently of the larger cold-start test.
// In particular a small new ID must not travel to the front of the layout.
{
  const before = assemble(project(ctx), terrain, 6);
  let value;
  const storage = {
    getItem: () => value,
    setItem: (_, s) => {
      value = s;
    },
  };
  remember(before, storage);
  assert.ok(!value.includes("Q2083109") && !value.includes("样条"));
  const more = structuredClone(ctx);
  more.graph.terms.push({
    id: "K1",
    home: "1712",
    title: "State-driven UI",
    label: "状态驱动界面",
    revision: 0,
    categories: [],
  });
  more.graph.profiles.hybrid.K1 = [
    { topic: "software", kind: "use", status: "inferred", strength: 2, reason: "合成增量" },
  ];
  const data = project(more);
  const old = recall(data, storage);
  assert.deepEqual(old, drawing(before));
  const next = assemble(data, ground(data, undefined, old), 6, old);
  const saved = drawing(next);
  let changed = 0;
  for (const [i, p] of terrain.anchors.entries()) {
    assert.deepEqual(saved.sites[i].slice(0, 3), old.sites[i].slice(0, 3));
    if (geo.owner(p, next.land) === i) assert.deepEqual(saved.anchors[i], p);
    assert.equal(geo.owner(saved.anchors[i], next.land), i);
    if (before.land.shades[i][3].join() !== next.land.shades[i][3].join()) changed++;
  }
  const count = 160000;
  const area = (land) => {
    const counts = new Uint32Array(land.sites.length);
    for (let i = 0; i < count; i++) counts[geo.owner(sample(i, count, 0.731), land)]++;
    return counts;
  };
  const last = area(terrain),
    now = area(next.land);
  const drift = Math.max(...terrain.anchors.map((_, i) => Math.abs(1 - now[i] / last[i])));
  assert.ok(drift < 0.065 && changed <= 4, "unexpected jumps " + [drift, changed]);
  const replay = assemble(data, ground(data, undefined, saved), 6, saved);
  assert.deepEqual(drawing(replay), saved);
  assert.deepEqual(replay.land.shades, next.land.shades);
  remember(next, storage);
  const less = project(ctx);
  const withdrawn = recall(less, storage);
  assert.equal(withdrawn.resized, true);
  const smaller = ground(less, undefined, withdrawn);
  assert.equal(smaller.sites.length, terrain.sites.length);
  for (const [i, a] of smaller.anchors.entries()) {
    assert.equal(geo.owner(a, smaller), i);
    assert.deepEqual(smaller.sites[i].slice(0, 3), saved.sites[i].slice(0, 3));
  }
  // A late alignment inserts before a newer record. Preserve later seeds
  // and associate their tone with the correct article in the new ordering.
  const linked = structuredClone(more);
  linked.graph.terms.splice(48, 0, {
    id: "K5",
    home: "1710",
    title: "Web cache",
    label: "网页缓存",
    revision: 0,
    categories: [],
  });
  linked.graph.profiles.hybrid.K5 = [
    { topic: "software", kind: "use", strength: 1, status: "inferred", reason: "合成样本" },
  ];
  const after = project(linked),
    oldDrawing = recall(after, storage);
  assert.deepEqual(oldDrawing.from.slice(-2), [-1, 48]);
  const inserted = ground(after, undefined, oldDrawing);
  assert.equal(geo.owner(inserted.anchors[48], inserted), 48);
  assert.deepEqual(inserted.sites[49].slice(0, 3), saved.sites[48].slice(0, 3));
  data.concepts.reverse();
  const flipped = recall(data, storage);
  const restored = assemble(data, ground(data, undefined, flipped), 6, flipped);
  assert.deepEqual(restored.land.anchors, saved.anchors.slice().reverse());
  assert.deepEqual(restored.land.shades, [
    ...next.land.shades.slice(0, next.items.length).reverse(),
    ...next.land.shades.slice(next.items.length),
  ]);
  const corrupt = structuredClone(saved);
  corrupt.slots[0]++;
  assert.equal(recall(data, { getItem: () => JSON.stringify(corrupt) }), null);
  console.log("单次新增后原有细节改色", changed, "块，独立采样最大面积变化", (drift * 100).toFixed(2) + "%");
}

// Stress a single crowded sector. Rebuilding after appending new terms must
// keep the old sites, including when several dozen have the same home.
const growing = structuredClone(ctx);
let prior;
for (const count of [75, 250]) {
  for (let i = growing.graph.terms.length; i < count; i++) {
    const id = "Q33345" + i;
    growing.graph.terms.push({
      id,
      label: "同区增量" + i,
      title: "Test " + i,
      home: "1702",
      revision: 0,
      categories: [],
    });
    growing.personal[id] = { state: "lit", level: "understood" };
    growing.graph.profiles.hybrid[id] = [
      { topic: i % 2 ? "llm" : "nlp", kind: "field", strength: 1, status: "inferred", reason: "压力样本" },
    ];
  }
  const mesh = ground(project(growing));
  for (const [i, point] of mesh.anchors.entries()) assert.equal(geo.owner(point, mesh), i, "lost cell " + i);
  if (count === 250) {
    // A shortlist based on first and second place at the 22,000 sample
    // points missed this short shared arc and 36 others in the fixed trial.
    assert.ok(mesh.edges.some(([a, b]) => a === 7 && b === 10));
    assert.equal(mesh.edges.length, 724);
  }
  const seeds = mesh.sites.slice(0, count).map((s) => s.slice(0, 3));
  if (prior) assert.deepEqual(seeds.slice(0, prior.length), prior);
  prior = seeds;
}
console.log("同区扩展到 250 个地块，原有布点稳定，所有地块可选，724 对共享边");
