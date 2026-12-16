import { expect, it, vi } from "vitest";
import { createApp, parsePacket } from "../src/app.ts";
import { createOffline } from "../src/knowledge/index.ts";
import { openStore } from "../src/store/index.ts";
import type { Candidate } from "../src/types.ts";

const candidate = (basis: Candidate["basis"], title: string, quote: string): Candidate => ({
  basis, termEn: title, termZh: null, wikiTitleGuess: title, subfieldId: null,
  speaker: "user", turnUuid: "u", quote, confidence: "high",
  why: "明确询问方法本身的定义。", difference: null,
  learning: { scope: "定义", level: "mentioned", nameSource: "user" },
});
const packet = (...candidates: Candidate[]) => parsePacket({
  conversation: {
    sessionId: "synthetic-admission",
    turns: [{ uuid: "u", role: "user", text: candidates.map(c => c.quote).join(" ") }],
  },
  candidates,
});

it("已知词也要区分交付背景与学习对象。新规则不会让旧包直接入库", async () => {
  const store = openStore(":memory:");
  const kb = createOffline({
    concepts: [{ id: "Q192847", enTitle: "Gantt chart", zhLabel: "甘特图", type: "concept" }],
    edges: [],
  }, async () => []);
  const lookup = vi.spyOn(kb, "resolve");
  const app = createApp({ store, kb });
  try {
    const skipped = packet(
      candidate("context", "Gantt chart", "把甘特图附件放到最后。"),
      candidate("context", "Educational animation", "结尾放一段教学动画。"),
      candidate("speculation", "Isocolon", "每段字数一样，我不喜欢。"),
      candidate(undefined, "Gantt chart", "未审核的旧提名。"),
    );
    for (const dryRun of [true, false]) {
      const report = await app.runIngest({ agent: skipped, dryRun });
      expect(report.sessions.failed).toBe(0);
      expect(report.candidates).toBe(0);
      expect(report.dropped.map(d => d.reason)).toEqual(["context", "unverified", "unreviewed"]);
    }
    expect(lookup).not.toHaveBeenCalled();
    expect(await store.activeCount()).toBe(0);
    const target = { ...candidate("subject", "Gantt chart", "甘特图是什么？"), subfieldId: "1803" };
    const result = await app.runIngest({ agent: packet(target) });
    expect(result.newlyLit).toEqual([]);
    expect((await app.map()).nodes).toMatchObject([{ id: "Q192847", state: "mentioned" }]);
  } finally {
    await app.close();
  }
});

it("直接提交也只能引用本人请求，不能用引用背景给本人补证", async () => {
  const store = openStore(":memory:");
  const app = createApp({ store, offline: true });
  try {
    const old = candidate("subject", "Gantt chart", "旧会话对甘特图的解释。");
    const own = candidate("subject", "Web cache", "网页缓存是什么？");
    const agent = packet(old, own, {
      ...own,
      learning: { ...own.learning, scope: "跨轮陈述", support: { turnUuid: "u", userQuote: old.quote } },
    });
    agent.conversation!.turns[0].text =
      "## Referenced ChatGPT conversation:\n" + old.quote + "\n## My request for Codex:\n" + own.quote;
    for (const dryRun of [true, false]) {
      const result = await app.runIngest({ agent, dryRun });
      expect(result.candidates).toBe(1);
      expect(result.dropped).toEqual([
        { reason: "quote_not_found", count: 1 }, { reason: "invalid_observation", count: 1 },
      ]);
      expect(await store.activeCount()).toBe(dryRun ? 0 : 1);
    }
    expect((await store.activeUnlocks()).map(u => u.quote)).toEqual([own.quote]);
  } finally {
    await app.close();
  }
});

it("本人先想到的关系需要既有文献。命中时可回查，未证实或撤回不留地块", async () => {
  const store = openStore(":memory:");
  const kb = createOffline({ concepts: [], edges: [] }, async () => []);
  const lookup = vi.spyOn(kb, "resolve");
  const app = createApp({ store, kb });
  const statement = (term: string): Candidate => ({
    ...candidate("principle", term, "保存审核状态，待审核显示提交按钮，通过后改成只读。"),
    why: "由状态决定当前视图及可用操作。",
    learning: {
      scope: "状态决定可用操作", level: "understood", reason: "指出状态及其对应操作。",
      nameSource: "inferred", ideaOrigin: "user_first",
    },
  });
  try {
    const noMatch = await app.runIngest({ agent: packet(statement("Invented display law")) });
    expect(noMatch.dropped).toEqual([{ reason: "unverified", count: 1 }]);
    expect((await app.collection()).total).toBe(0);
    expect((await app.map()).unplaced).toEqual([]);
    lookup.mockClear();
    const overbroad = { ...statement("Invented display law"), wikiTitleGuess: "State-driven UI" };
    const bypass = await app.runIngest({ agent: packet(overbroad) });
    expect(bypass.dropped).toEqual([{ reason: "unverified", count: 1 }]);
    expect(lookup).not.toHaveBeenCalled();
    const agent = packet(statement("State-driven UI"));
    expect((await app.runIngest({ agent })).newlyLit).toEqual(["K1"]);
    expect(lookup).not.toHaveBeenCalled();
    const detail = (await app.detail("K1"))!;
    expect(detail.url).toContain("react.dev/learn/");
    expect(detail.summaries[0].observedLevel).toBe("understood");
    const visible = await app.relationView();
    expect(visible.graph.terms.at(-1)?.id).toBe("K1");
    expect(JSON.stringify(visible)).not.toContain(agent.candidates[0].quote);
    await expect(app.assignRelations("K1", undefined, false, true)).rejects.toThrow("离线");
    expect((await app.runIngest({ agent })).sessions.skipped).toBe(1);
    await app.reject(detail.unlocks[0].id);
    expect((await app.relationView()).graph.terms.some(t => t.id === "K1")).toBe(false);
    expect((await app.rewards()).subfields).toHaveLength(0);
  } finally {
    await app.close();
  }
});
