// The real conversation trial stops at the first issue. This larger, separate
// exercise uses only public labels and numbered fixtures in an in-memory store.
import assert from "node:assert/strict";
import { createApp, parsePacket } from "../../src/app.ts";
import { readJson } from "../../src/config.ts";
import { createOffline } from "../../src/knowledge/index.ts";
import { openStore } from "../../src/store/index.ts";
import { project, ground, assemble, compare } from "../relations/graph.mjs";
import { recall, remember } from "../src/continuity.mjs";
import { sphereMath } from "../src/geometry.mjs";
import { difference, paperLab } from "../src/contrast.mjs";
import { sample } from "../src/layout.mjs";
import { sheets } from "../relations/details.mjs";

const publicData = readJson("data/public.json");
const subjects = [
  ["Q16346", "1711"], ["Q189436", "1711"], ["Q4349497", "3310"],
  ["Q2266173", "1711"], ["Q2350070", "1709"], ["Q109973683", "1702"],
].map(([id, field]) => ({ ...publicData.concepts.find(t => t.id === id), field }));
const fields = ["1702", "1711", "1704", "1712", "1709", "1710", "2613", "1803", "3310", "3102"];
const terms = subjects.slice();
for (let i = subjects.length; i < 170; i++)
  terms.push({ id: "Q8000000" + i, enTitle: "Stress sample " + i,
    zhLabel: "增量样本 " + i, type: "concept", field: fields[i % fields.length] });
const store = openStore(":memory:");
const kb = createOffline({ concepts: terms, edges: [] }, async () => []);
const app = createApp({ store, kb, sources: [] });
const geo = sphereMath();
let value;
const browser = { getItem: () => value, setItem: (_, next) => { value = next; } };
async function submit(start, end) {
  const group = terms.slice(start, end);
  const turns = group.map(t => ({
    uuid: "question-" + t.id, role: "user", text: "合成提问 · " + t.zhLabel + " 的定义是什么？",
  }));
  const agent = parsePacket({
    conversation: { sessionId: "test-" + start, turns },
    candidates: group.map((t, i) => ({
      termEn: t.enTitle, wikiTitleGuess: t.enTitle, termZh: t.zhLabel, subfieldId: t.field,
      basis: "subject", speaker: "user", quote: turns[i].text, turnUuid: turns[i].uuid,
      why: "合成数据仅用于验证导入、分类和增长。", difference: null, confidence: "high",
      learning: { level: "mentioned", nameSource: "user", scope: "定义" },
    })),
  });
  const preview = await app.runIngest({ agent, dryRun: true });
  assert.equal(preview.candidates, group.length);
  assert.equal(await store.activeCount(), start);
  const result = await app.runIngest({ agent });
  assert.equal(result.linked.ok, group.length);
  assert.deepEqual(result.newlyLit, []);
  assert.equal((await app.runIngest({ agent })).sessions.skipped, 1);
  assert.equal(await store.activeCount(), end);
}
async function speechTrial() {
  const links = {
    Q16346: [["subfield-1711", "field", "研究合成语音信号的生成。"]],
    Q109973683: [["Q16346", "kind", "用深度神经网络合成语音。"], ["ml", "field", "从语音数据学习合成模型。"]],
    Q4349497: [["subfield-3310", "field", "口语材料的采集与标注。"], ["Q189436", "use", "训练和检验识别器。"], ["Q16346", "use", "为合成模型提供训练材料。"]],
    Q2266173: [["subfield-1711", "field", "从语音信号中识别分段边界。"], ["Q189436", "use", "按语段划分录音再识别。"]],
    Q2350070: [["subfield-1709", "field", "以语音支持人与系统交互。"], ["Q189436", "requires", "识别口语指令需要语音识别。"]],
    Q189436: [["subfield-1711", "field", "将输入语音信号转换为符号序列。"]],
  };
  for (const [id, items] of Object.entries(links)) {
    const draft = { id, version: 0, claims: items.map(([topic, kind, reason]) => ({ topic, kind, reason, strength: 2 })) };
    const preview = await app.assignRelations(id, draft, true);
    assert.equal(preview.saved, false);
    assert.equal((await app.assignRelations(id, draft)).saved, true);
    assert.equal((await app.assignRelations(id, draft)).saved, false);
  }
}
function areas(land) {
  const bins = new Uint32Array(land.anchors.length);
  for (let i = 0; i < 180000; i++) {
    const j = geo.owner(sample(i, 180000, 0.717), land);
    if (j >= 0) bins[j]++;
  }
  return bins;
}
let last;
try {
  let total = 0;
  for (const end of [17, 20, 40, 80, 130, 170]) {
    for (let start = total; start < end; start += 10) await submit(start, Math.min(end, start + 10));
    if (!total) await speechTrial();
    total = end;
    const ctx = await app.relationView();
    assert.equal(Object.keys(ctx.personal).length, total);
    assert.equal(ctx.unplaced, 0);
    assert.equal(ctx.pending.length, total - subjects.length);
    assert.ok(!JSON.stringify(ctx).includes("合成提问"));
    const data = project(ctx);
    const old = recall(data, browser);
    if (last) assert.ok(old);
    const t0 = performance.now();
    const next = assemble(data, ground(data, undefined, old), 6, old);
    const ms = Math.round(performance.now() - t0);
    const { land, groups, items } = next;
    assert.equal(items.length, 48 + end);
    assert.equal(compare(groups, "Q16346", "Q189436").shared.length, 1);
    const parent = items.findIndex(t => t.id === "Q16346");
    assert.equal(items[parent].descendants, 1);
    assert.ok(sheets(next, ctx, "hybrid").entry(parent).includes('data-term="Q109973683"'));
    for (const [i, t] of items.entries()) {
      assert.equal(geo.owner(land.anchors[i], land), i);
      assert.ok(t.plates.every(p => p.length >= 1 && p.length <= 4));
      if (old && i < old.weights.length)
        assert.deepEqual(land.sites[i].slice(0, 3), old.sites[i].slice(0, 3));
    }
    if (end === 20) {
      const a = areas(last.land), b = areas(land);
      const delta = Math.max(...Array.from(a, (v, i) => Math.abs(1 - b[i] / v)));
      console.log("小批量新增 3 地块最大面积变化", (delta * 100).toFixed(2) + "%");
      assert.ok(delta < 0.065);
    }
    const shades = land.shades.map(p => p.map(paperLab));
    const gaps = land.edges.map(([i,j]) => difference(shades[i][3], shades[j][3])).sort((a,b) => a-b);
    assert.ok(gaps[0] > 2.6, "细节色差不足 " + gaps[0]);
    console.log("合成记录", end, "地块", items.length, "邻边", gaps.length, "细节层最低色差", gaps[0].toFixed(2),
      "低于 2.6 的邻边", gaps.filter(n => n < 2.6).length, "绘图准备", ms, "ms");
    remember(next, browser);
    assert.ok(!value.includes("合成提问") && !value.includes("增量样本"));
    last = next;
  }
  assert.equal((await app.rewards()).subfields.length, 0);
} finally {
  await app.close();
}
