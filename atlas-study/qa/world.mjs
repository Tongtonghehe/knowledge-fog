// Public titles only, no session files or external calls. Use the same
// ingestion, classification and geographic adapters as a local host.
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { createApp, parsePacket, assets } from "../../src/app.ts";
import library from "../../data/relations/library.json" with { type: "json" };
import { createOffline } from "../../src/knowledge/index.ts";
import { openStore } from "../../src/store/index.ts";
import { assemble, ground } from "../relations/graph.mjs";
import { world } from "../relations/world.mjs";
import { drawing, recall } from "../src/continuity.mjs";
import { difference, paperLab } from "../src/contrast.mjs";
import { sphereMath } from "../src/geometry.mjs";
import { sample } from "../src/layout.mjs";
import taxonomy from "../../data/taxonomy.json" with { type: "json" };
import { observed } from "./observed.mjs";

const html = await readFile(assets.relations, "utf8");
const base = JSON.parse(html.match(/id="graph-data">([\s\S]+?)<\/script>/)[1]);
const geo = sphereMath();
assert.equal(base.library, undefined);
assert.deepEqual(base.graph.terms, []);
assert.deepEqual(base.hints, {});
assert.deepEqual(base.personal, {});
const root = world(base);
const depth = (n) => Object.keys(root.domains).filter((k) => root.domains[k].depth === n);
assert.deepEqual(
  [0, 1, 2].map((d) => depth(d).length),
  [4, 26, 0],
);
assert.equal(root.concepts.length, 26);
assert.ok(root.concepts.every((t) => t.slot && t.path.length === 2));
assert.deepEqual(root.scales, ["大领域", "学科"]);
assert.deepEqual(new Set(root.fieldKeys), new Set(taxonomy.fields.map((t) => "f" + t.id)));
assert.equal(taxonomy.subfields.length, 252);
const populated = world(observed());
const scales = populated.scales;
assert.deepEqual(scales, ["大领域", "学科", "子学科", "分支", "专题", "词条", "细节"]);
assert.equal(new Set(library.terms.map((t) => t[0])).size, library.terms.length);
assert.equal(populated.concepts.length, library.terms.length);
const fields = new Set(taxonomy.subfields.map((t) => t.id));
for (const [id, english, label, subs, topics] of library.terms) {
  assert.ok(/^Q[1-9]\d*$/.test(id) && english && label && subs.length, id);
  assert.ok(
    subs.every((k) => fields.has(k)),
    id,
  );
  assert.ok(
    topics.every((k) => populated.palette[k] && (!library.groups[k] || subs.includes(library.groups[k][1]))),
    id,
  );
}
const table = new Map(library.terms.map((t) => [t[0], t]));
const previous = (d, chart) => recall(d, { getItem: () => JSON.stringify(chart) });
const snapshot = (d, before) => {
  const old = before ? previous(d, before) : null;
  if (before) assert.ok(old);
  const scene = assemble(d, ground(d, old ? 24000 : 47000, old), 2, old);
  const { groups, items, land, model } = scene;
  assert.equal(new Set(items.map((t) => t.id)).size, items.length);
  assert.ok(
    items.every(
      (t) =>
        t.path.length === (t.slot ? 2 : 3) &&
        t.plates.length === (d.scales.length === 2 ? 2 : 6) &&
        t.plates.every((ks) => ks.length > 0 && ks.length <= 4 && ks.every((k) => model.colors[k])),
    ),
  );
  assert.deepEqual(new Set(items.map((t) => t.path[1])), new Set(root.fieldKeys));
  assert.deepEqual(
    new Set(items.flatMap((t) => t.paths.map((p) => p[2]).filter(Boolean))),
    new Set(Object.keys(groups).filter((k) => d.domains[k]?.depth === 2)),
  );
  for (const t of items.filter((t) => t.slot))
    assert.ok(!items.some((x) => !x.slot && x.path[1] === t.path[1]));
  for (const k of depth(0)) assert.ok(groups[k].articles.every((i) => !items[i].slot));
  assert.equal(
    new Set(depth(0).flatMap((k) => groups[k].articles)).size,
    items.filter((t) => !t.slot).length,
  );
  const index = geo.rasterOwner(land);
  assert.ok(
    land.anchors.every((p, i) => geo.owner(p, land) === i && index(...p) === i),
    "每个地块的锚点都应命中自己",
  );
  for (let i = 0; i < 16000; i++) {
    const p = sample(i, 16000, 0.61);
    assert.equal(index(...p), geo.owner(p, land));
  }
  for (const [i, t] of items.entries()) {
    if (!old?.sites[i]) continue;
    assert.deepEqual(land.sites[i].slice(0, 3), old.sites[i].slice(0, 3), t.id);
  }
  const minima = [];
  let prior,
    peak = 0;
  for (let l = 0; l <= model.detail; l++) {
    const labs = land.shades.map((scene) => paperLab(scene[l]));
    const distances = land.edges.flatMap(([a, b]) =>
      l === model.detail || items[a].plates[l].join() !== items[b].plates[l].join()
        ? [difference(labs[a], labs[b])]
        : [],
    );
    minima.push(distances.reduce((lo, d) => Math.min(lo, d), Infinity));
    if (prior) for (const [i, c] of labs.entries()) peak = Math.max(peak, difference(prior[i], c));
    prior = labs;
  }
  console.log(
    "地块",
    items.length,
    "实际邻边",
    land.edges.length,
    "各层最小色差",
    minima.map((n) => n.toFixed(2)).join("/"),
    "最大层间变化",
    peak.toFixed(2),
  );
  assert.ok(Math.min(...minima) > 2.6 && peak < 4.3, "需复核相邻色差或缩放跳变");
  const ink = (id) => prior[items.findIndex((t) => t.id === id)];
  for (const id of ["Q121362277", "Q117286419"])
    if (ink(id) && ink("Q108941486"))
      assert.ok(difference(ink(id), ink("Q108941486")) > 5, "小专题内的多色词条应能分辨");
  return drawing(scene);
};
assert.deepEqual(snapshot(root, base.terrain), base.terrain);
const empty = root.concepts.filter((t) => t.slot).length;
console.log("公共底图", empty, "门学科，0 个具体知识点");
snapshot(populated);
const bezier = library.terms.find((t) => t[0] === "Q214728");
const one = world(observed([bezier]));
assert.equal(one.concepts.length, 26);
assert.equal(one.concepts.filter((t) => !t.slot).length, 1);
assert.equal(one.concepts.find((t) => !t.slot).descendants, 0);
assert.equal(one.concepts.find((t) => !t.slot).path[1], "f17");
assert.ok(!one.concepts.some((t) => t.id === "Q2083109"));
snapshot(one);
// A field-level link must not create a spurious, more specific child.
const heat = populated.concepts.find((t) => t.id === "Q6510488");
assert.ok(heat.fields.includes("2610") && heat.fields.includes("f31"));
const integral = populated.concepts.find((t) => t.label === "数值积分");
assert.ok(integral.fields.includes("f31"));
assert.ok(!integral.fields.includes("2610"));
assert.ok(integral.paths.some((p) => p.length === 2 && p[1] === "f31"));

// Walk across the catalog instead of exercising one discipline only.
const sampleRows = Array.from(
  { length: 290 },
  (_, i) => library.terms[(i * 173 + 17) % library.terms.length],
);
assert.equal(new Set(sampleRows).size, 290);
async function add(app, store, rows, start, end) {
  const batch = rows.slice(start, end);
  const turns = batch.map(([id, , zh]) => ({
    uuid: "u-" + id,
    role: "user",
    text: "仅供压力测试，请解释" + zh + "。",
  }));
  const agent = parsePacket({
    conversation: { sessionId: "sample-" + start, turns },
    candidates: batch.map(([, en, zh, subs], i) => ({
      termEn: en,
      termZh: zh,
      wikiTitleGuess: en,
      subfieldId: subs[0],
      basis: "subject",
      speaker: "user",
      quote: turns[i].text,
      turnUuid: turns[i].uuid,
      why: "使用公开名称核对位置与去重。",
      confidence: "high",
      difference: null,
      learning: { level: "mentioned", nameSource: "user", scope: "定义" },
    })),
  });
  const preview = await app.runIngest({ agent, dryRun: true });
  assert.equal(preview.candidates, batch.length);
  assert.equal(await store.activeCount(), start);
  const r = await app.runIngest({ agent });
  assert.equal(r.linked.ok, batch.length, "对齐 " + start + " " + JSON.stringify(r.linked));
  assert.deepEqual(r.newlyLit, []);
  assert.equal((await app.runIngest({ agent })).sessions.skipped, 1);
  assert.equal(await store.activeCount(), end);
}
async function simulate(external, concentrated = false) {
  let terrain;
  const rows = external
    ? sampleRows.map((r, i) => [
        "Q900063000" + i,
        "New site " + i,
        "测试新增地块 " + i,
        concentrated ? ["1702"] : r[3],
      ])
    : sampleRows;
  const store = openStore(":memory:");
  const kb = external
    ? createOffline(
        {
          concepts: rows.map(([id, enTitle, zhLabel]) => ({ id, enTitle, zhLabel, type: "concept" })),
          edges: [],
        },
        async () => [],
      )
    : undefined;
  const app = createApp({ store, kb, offline: true, sources: [] });
  try {
    let n = 0;
    for (const end of [29, 87, 174, 290]) {
      const started = performance.now();
      for (; n < end; n = Math.min(n + 10, end)) await add(app, store, rows, n, Math.min(n + 10, end));
      const ctx = await app.relationMap();
      assert.equal(
        ctx.unplaced,
        0,
        "未定位 " +
          end +
          " " +
          rows
            .slice(0, end)
            .filter(([id]) => !ctx.personal[id])
            .map((t) => t[0]),
      );
      assert.equal(Object.keys(ctx.personal).length, end);
      assert.ok(
        Object.entries(ctx.personal).every(
          ([id, r]) =>
            (external ? /^Q900063000/.test(id) : table.has(id)) &&
            r.state === "mentioned" &&
            r.level === "mentioned",
        ),
      );
      assert.ok(!JSON.stringify(ctx).includes("仅供压力测试"));
      assert.equal(ctx.graph.terms.length, end);
      const worldData = world(ctx);
      const actual = worldData.concepts.filter((t) => !t.slot);
      assert.deepEqual(new Set(actual.map((t) => t.id)), new Set(rows.slice(0, end).map((r) => r[0])));
      const represented = new Set(actual.map((t) => t.path[1]));
      assert.equal(worldData.concepts.length, end + root.fieldKeys.length - represented.size);
      if (concentrated) assert.equal(represented.size, 1);
      const before = performance.now();
      terrain = snapshot(worldData, terrain);
      const saved = previous(worldData, terrain);
      assert.deepEqual(drawing(assemble(worldData, ground(worldData, 24000, saved), 2, saved)), terrain);
      console.log(
        concentrated ? "同区新增" : external ? "新增地块" : "已有词条",
        end,
        "重复导入、误点亮及未定位均为 0，导入与读出",
        Math.round(before - started),
        "ms，含全量命中对照",
        Math.round(performance.now() - before),
        "ms",
      );
    }
  } finally {
    await app.close();
  }
}

// Increase density without inventing public facts or personal evidence.
// The temporary catalog exists only inside this test and its intercepted tab.
async function capacity() {
  const { chromium } = await import("playwright");
  let documentHtml, catalog;
  for (const factor of [3, 10]) {
    const extra = Array.from({ length: factor - 1 }, (_, batch) =>
      library.terms.map((row, i) => {
        const id = batch * library.terms.length + i;
        return ["Q910000000" + id, "Scale sample " + id, "纯测试 " + id, row[3], row[4]];
      }),
    ).flat();
    catalog = { ...library, terms: [...library.terms, ...extra] };
    const context = observed(catalog.terms);
    const input = world(context);
    assert.equal(input.concepts.length, library.terms.length * factor);
    const started = performance.now();
    const packed = snapshot(input);
    assert.equal(packed.edges.length, input.concepts.length * 3 - 6);
    const saved = previous(input, packed);
    assert.ok(saved?.geometry);
    assert.deepEqual(drawing(assemble(input, ground(input, 24000, saved), 2, saved)), packed);
    console.log(
      "模拟词表",
      input.concepts.length,
      "构建、命中对照和缓存复用",
      Math.round(performance.now() - started),
      "ms",
    );
    const data = JSON.stringify({
      ...context,
      terrain: packed,
    }).replaceAll("<", "\\u003c");
    documentHtml = html.replace(
      /(id="graph-data">)[\s\S]+?(<\/script>)/,
      (_, start, end) => start + data + end,
    );
  }
  const browser = await chromium.launch();
  try {
    for (const [width, height] of [
      [1220, 845],
      [390, 844],
    ]) {
      const page = await browser.newPage({
        viewport: { width, height },
        reducedMotion: "reduce",
        locale: "zh-CN",
      });
      page.setDefaultTimeout(15000);
      const url = "http://127.0.0.1/capacity";
      const issues = [];
      page.on("pageerror", (err) => issues.push(err.message));
      page.on("console", (msg) => {
        if (msg.type() === "error") issues.push(msg.text());
      });
      await page.route("**/*", (r) =>
        r.request().url() === url
          ? r.fulfill({ body: documentHtml, contentType: "text/html; charset=utf-8" })
          : r.abort(),
      );
      await page.addInitScript((touch) => {
        if (touch) {
          const get = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
            return kind === "webgl2" ? null : get.call(this, kind, ...args);
          };
        } else {
          const gl = WebGL2RenderingContext.prototype;
          const get = gl.getParameter;
          // Exercise wrapping even on drivers allowing wide texture rows.
          gl.getParameter = function (key) {
            return key === this.MAX_TEXTURE_SIZE ? 2048 : get.call(this, key);
          };
        }
      }, width < 500);
      await page.goto(url);
      await page.locator("#sphere[data-backend]").waitFor();
      assert.equal(
        await page.locator("#sphere").getAttribute("data-backend"),
        width < 500 ? "Canvas 2D" : "WebGL 2",
      );
      assert.equal(await page.locator("#stage").getAttribute("data-articles"), String(catalog.terms.length));
      assert.equal(await page.locator("#key .r-list").count(), 4);
      for (let i = 0; i < scales.length; i++) {
        await page.locator('[data-step="' + i + '"]').click();
        await page.waitForFunction(
          (level) => document.getElementById("stage").dataset.level === String(level),
          i,
        );
        assert.equal(await page.locator("#scale-level").innerText(), scales[i]);
        assert.ok((await page.locator("#names button").count()) <= 20);
      }
      if (width > 500)
        assert.equal(await page.locator("#sphere").evaluate((c) => c.getContext("webgl2").getError()), 0);
      await page.locator("#search").click();
      await page.locator("#query").fill(catalog.terms.at(-1)[1]);
      await page.locator("#results button").first().click();
      assert.ok((await page.locator("#panel").innerText()).includes(catalog.terms.at(-1)[2]));
      assert.deepEqual(issues, []);
      await page.close();
      console.log(width, "像素 · 七档缩放、限制可见标签、搜索末条并打开均通过");
    }
  } finally {
    await browser.close();
  }
}

if (process.argv.includes("--dense")) {
  const { fixture } = await import("./memory.mjs");
  const input = world(fixture(50000));
  const saved = snapshot(input);
  assert.equal(input.concepts.length, 50000);
  assert.equal(saved.edges.length, input.concepts.length * 3 - 6);
  assert.equal(new Set(saved.slots).size, 50000);
  const cached = previous(input, saved);
  assert.deepEqual(drawing(assemble(input, ground(input, 24000, cached), 2, cached)), saved);
  // Add a batch to the same drawing. Every surviving site must keep its coordinates.
  const grown = world(fixture(50100));
  const base = previous(grown, saved);
  const next = ground(grown, 24000, base);
  assert.equal(next.edges.length, grown.concepts.length * 3 - 6);
  const hit = geo.rasterOwner(next);
  let retained = 0;
  for (const [i, p] of next.anchors.entries()) {
    assert.equal(hit(...p), i);
    if (!base.sites[i]) continue;
    retained++;
    assert.deepEqual(next.sites[i].slice(0, 3), base.sites[i].slice(0, 3));
  }
  assert.equal(retained, 50000);
  console.log("缓存复用与增量定位通过", retained, "→", grown.concepts.length);
} else if (process.argv.includes("--capacity")) await capacity();
else {
  await simulate(false);
  await simulate(true);
  await simulate(true, true);
}
