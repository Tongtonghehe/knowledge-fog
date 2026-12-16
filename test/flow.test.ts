import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { it, expect, vi } from "vitest";
import { createApp, parsePacket } from "../src/app.ts";
import { loadConfig, readJson } from "../src/config.ts";
import type { KnowledgeBase } from "../src/knowledge/index.ts";
import type { SourceAdapter } from "../src/record/index.ts";
import { concept, evidence } from "./helpers.ts";
import { openStore } from "../src/store/index.ts";
import type { Candidate, MapView } from "../src/types.ts";

const trial = () => parsePacket(readJson("examples/studio.json"));
const config = { ...loadConfig().config, wikimediaContact: "test@example.test" };
const lit = (view: MapView) => view.nodes.filter((n) => n.state === "lit");
it("子 Agent 结果经公开响应回放落库，重开、复核和纠错后各视图保持一致", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fog-flow-"));
  const warn = vi.fn(),
    progress = vi.fn();
  const open = () => createApp({ store: openStore(join(dir, "fog.db")), config, warn, offline: false });
  let app = open();
  try {
    const agent = trial();
    const result = await app.runIngest({ agent, progress });
    expect(result).toMatchObject({
      sessions: { processed: 1, failed: 0 },
      linked: { ok: 3 },
      usage: { inputTokens: 0, outputTokens: 0, estimatedUsd: 0 },
    });
    expect(result.newlyLit).toEqual(["Q232207", "Q825377"]);
    expect(progress.mock.calls.flat().filter((s) => s.includes("双向关联"))).toHaveLength(2);
    const view = await app.map();
    expect(lit(view).map((n) => n.level)).toEqual(["applied", "understood"]);
    expect(view.nodes.filter((n) => n.state === "fringe")).toHaveLength(101);
    expect((await app.rewards()).subfields).toHaveLength(2);
    const path = (await app.detail("Q825377"))!;
    expect(path.neighbors.some((n) => n.id === "Q192847")).toBe(true);
    const scope = "并列关键路径与总工期";
    expect(path.summaries[0]).toMatchObject({ scope, observedLevel: "understood", review: null });
    expect(view.nodes.find((n) => n.id === "Q192847")).toMatchObject({
      state: "mentioned",
      unlockCount: 0,
    });
    await expect(app.review("Q825377", { scope, level: "mastered", note: " " })).rejects.toThrow();
    expect(
      await app.review("Q825377", { scope, level: "applied", note: "隔周重排项目并复核并列关键路径。" }),
    ).toBe(true);
    await app.close();
    app = open();
    expect((await app.detail("Q825377"))?.summaries[0]).toMatchObject({
      observedLevel: "understood",
      review: { level: "applied", scope },
      due: false,
    });
    expect((await app.runIngest({ agent })).sessions.skipped).toBe(1);
    expect(await app.review("Q825377", null, scope)).toBe(true);
    expect((await app.detail("Q825377"))?.summaries[0].review).toBeNull();
    const gantt = (await app.detail("Q192847"))!;
    await app.review("Q192847", { scope: "甘特图的画法", level: "mentioned", note: "想再练习" });
    expect(await app.reject(gantt.unlocks[0].id)).toBe(true);
    expect(await app.reject(gantt.unlocks[0].id)).toBe(false);
    const remaining = await app.detail("Q192847");
    expect(remaining).toMatchObject({ unlocks: [], summaries: [] });
    expect(await app.review("Q192847", { scope: "甘特图的画法", level: "mentioned", note: "" })).toBe(
      false,
    );
    expect((await app.collection()).total).toBe(2);
    expect((await app.rewards()).subfields.every((f) => f.litConcepts === 1)).toBe(true);
    agent.conversation!.project = "后续会话";
    expect((await app.runIngest({ agent })).newlyLit).toEqual([]);
    expect(lit(await app.map())).toEqual(lit(view).filter((n) => n.id !== "Q192847"));
    expect(await app.reject(path.unlocks[0].id)).toBe(true);
    expect((await app.rewards()).subfields).toHaveLength(1);
    expect(await app.detail("Q192847")).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

function fakeKB(): KnowledgeBase {
  return {
    async resolve({ termEn }) {
      if (termEn === "Unknown") return { status: "missing" };
      if (termEn === "Mercury") return { status: "disambiguation" };
      return { status: "ok", id: termEn, title: termEn };
    },
    async labels() {
      return new Map();
    },
    async types(ids) {
      return new Map(ids.map((id) => [id, id === "writer" ? "person" : "concept"]));
    },
    async neighbors() {
      return [
        { id: "writer", title: "A writer" },
        { id: "next", title: "A neighbor" },
      ];
    },
    url: () => null,
  };
}
it("宿主预检指出降级和未引用的发言，不调词库且不输出原话", async () => {
  const agent = trial(),
    kb = fakeKB();
  const lookup = vi.spyOn(kb, "resolve");
  const [first, second] = agent.candidates;
  agent.candidates = [
    { ...first, turnUuid: "a1" },
    { ...first, quote: "伪造" },
    { ...second, subfieldId: "invalid", learning: { ...second.learning!, support: undefined } },
    { ...second, wikiTitleGuess: "Critical_path_method", confidence: "low" },
  ];
  const app = createApp({ config, store: openStore(":memory:"), kb });
  try {
    const result = await app.runIngest({ agent, dryRun: true });
    expect(result.dropped.map((r) => r.reason)).toEqual(["bad_turn", "quote_not_found", "duplicate"]);
    expect(result.inspection).toMatchObject({
      userTurns: 4,
      unquotedTurnIds: ["u1", "u3", "u4"],
      candidates: [
        { proposed: "understood", supported: "understood", supportTurnUuid: null, subfieldId: null },
      ],
    });
    expect(JSON.stringify(result)).not.toContain(second.quote);
    expect(lookup).not.toHaveBeenCalled();
    expect((await app.collection()).total).toBe(0);
  } finally {
    await app.close();
  }
});
it("不同标题对齐到同一编号，只统计一次并保留更完整的同置信度证据", async () => {
  const agent = trial();
  const [, discussion] = agent.candidates;
  agent.candidates = [
    {
      ...discussion,
      wikiTitleGuess: "Critical path analysis",
      learning: { scope: discussion.learning.scope, level: "mentioned" },
      subfieldId: "1702",
    },
    discussion,
  ];
  const app = createApp({ config, store: openStore(":memory:"), kb: fakeKB() });
  try {
    expect((await app.runIngest({ agent, dryRun: true })).candidates).toBe(2);
    expect(await app.runIngest({ agent })).toMatchObject({
      candidates: 1,
      linked: { ok: 1 },
      dropped: [{ reason: "duplicate", count: 1 }],
    });
    const detail = await app.detail(discussion.termEn);
    expect(detail?.summaries[0].observedLevel).toBe("understood");
    expect(detail?.concept.subfieldId).toBe(discussion.subfieldId);
    expect(detail?.unlocks).toHaveLength(1);
  } finally {
    await app.close();
  }
});
it("批量任务遇到坏会话会继续，复跑只重试失败项，过滤助手、伪造和重复的引文", async () => {
  const input = trial();
  const ids = ["good", "broken", "empty"];
  const source: SourceAdapter = {
    id: "synthetic",
    refFromPath: () => null,
    async listSessions() {
      return ids.map((id, i) => ({
        sourceId: this.id,
        sessionId: id,
        mtime: new Date(i * 1000),
        path: id,
      }));
    },
    async readSession(ref) {
      if (ref.sessionId === "broken" && broken) throw new Error("read error");
      const conv = input.conversation!;
      return {
        ...conv,
        sessionId: ref.sessionId,
        sourceId: this.id,
        turns: ref.sessionId === "good" ? conv.turns : conv.turns.filter((t) => t.role === "assistant"),
      };
    },
  };
  let broken = true;
  const c = input.candidates[1];
  const candidate = (name: string): Candidate => ({
    ...c,
    termEn: name,
    wikiTitleGuess: name,
    subfieldId: "invalid",
  });
  const recognize = vi.fn(async () => ({
    usage: { inputTokens: 500, outputTokens: 100 },
    candidates: [
      c,
      { ...c, turnUuid: "a1" },
      { ...c, quote: "未说过" },
      { ...c, confidence: "low" as const, wikiTitleGuess: c.wikiTitleGuess.toUpperCase() },
      candidate("Unknown"),
      candidate("Mercury"),
    ],
  }));
  const warn = vi.fn();
  const store = openStore(":memory:");
  const app = createApp({
    config,
    store,
    sources: [source],
    recognizer: { recognize },
    kb: fakeKB(),
    warn,
  });
  try {
    const preview = vi.fn();
    await app.runIngest({ dryRun: true, limit: 1, preview });
    expect(preview).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "empty" }));
    expect(recognize).not.toHaveBeenCalled();
    expect(await store.session("synthetic", "empty")).toBeNull();
    const first = await app.runIngest();
    expect(first.sessions).toEqual({ scanned: 3, processed: 2, failed: 1, skipped: 0 });
    expect(first.dropped).toEqual(
      ["bad_turn", "quote_not_found", "duplicate"].map((reason) => ({ reason, count: 1 })),
    );
    expect(first.linked).toEqual({ ok: 1, missing: 1, disambiguation: 1 });
    expect(first.usage).toEqual({ inputTokens: 500, outputTokens: 100, estimatedUsd: 0.004 });
    expect((await app.collection()).total).toBe(3);
    expect(await app.detail("local:unknown")).toMatchObject({ region: null, lngLat: null, url: null });
    expect((await app.map()).nodes.map((n) => n.id)).toEqual([c.termEn, "next"]);
    expect((await app.rewards()).subfields).toMatchObject([{ litConcepts: 1 }]);
    broken = false;
    expect((await app.runIngest()).sessions).toEqual({ scanned: 3, processed: 1, failed: 0, skipped: 2 });
    expect((await app.runIngest()).sessions.skipped).toBe(3);
    expect(recognize).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledOnce();
  } finally {
    await app.close();
  }
});
it("同一会话追加证据可提升等级，新增点不会挪动旧点，邻居失败在下一次重试", async () => {
  const agent = trial();
  const [a, b] = agent.candidates;
  const mention: Candidate = {
    ...b,
    turnUuid: "u1",
    quote: "最费时的链会决定最后交付日吗？",
    learning: { scope: b.learning.scope, level: "mentioned", activity: "explore" },
  };
  agent.candidates = [mention];
  const kb = fakeKB(),
    warn = vi.fn();
  const neighbors = vi.spyOn(kb, "neighbors").mockRejectedValueOnce(new Error("offline"));
  const app = createApp({ store: openStore(":memory:"), config, kb, warn });
  try {
    await app.runIngest({ agent });
    const before = (await app.detail(b.termEn))!;
    expect(before.summaries[0].observedLevel).toBe("mentioned");
    expect(before.neighbors).toHaveLength(0);
    expect((await app.runIngest({ agent })).sessions.skipped).toBe(1);
    expect(neighbors).not.toHaveBeenCalled();
    agent.candidates = [a, { ...b, subfieldId: "1702" }];
    await app.runIngest({ agent });
    expect(neighbors).toHaveBeenCalledTimes(1);
    expect((await app.runIngest({ agent })).sessions.skipped).toBe(1);
    expect(neighbors).toHaveBeenCalledTimes(2);
    const after = (await app.detail(b.termEn))!;
    expect(after.lngLat).toEqual(before.lngLat);
    expect(after.summaries[0].observedLevel).toBe("understood");
    expect(after.unlocks).toHaveLength(2);
    expect(after.neighbors).toHaveLength(1);
    expect((await app.collection()).total).toBe(2);
    expect(warn).toHaveBeenCalledOnce();
  } finally {
    await app.close();
  }
});

it("预载的空位置不能把边缘词条全部挤进未归类，导入顺序不影响灰点归属", async () => {
  const points = async (reverse: boolean) => {
    const store = openStore(":memory:");
    const app = createApp({ store });
    try {
      await store.upsertConcept({ ...concept("outer", null), regionSource: null });
      const anchors = [concept("a", "1702"), concept("b", "1704")];
      for (const c of reverse ? anchors.reverse() : anchors) {
        await store.upsertConcept(c);
        await store.insertUnlock(evidence(c.id));
        await store.insertEdge(c.id, "outer");
      }
      const v = await app.map(),
        node = v.nodes.find((n) => n.id === "outer");
      expect(node).toMatchObject({ state: "fringe", subfieldId: "1702" });
      expect((await app.detail("outer"))?.concept).toMatchObject({
        regionSource: "inherited",
        subfieldId: "1702",
      });
      expect((await store.concept("outer"))?.subfieldId).toBeNull();
      return node;
    } finally {
      await app.close();
    }
  };
  expect(await points(false)).toEqual(await points(true));
});
