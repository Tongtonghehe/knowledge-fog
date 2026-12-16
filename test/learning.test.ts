import { expect, it } from "vitest";
import { loadConfig, readJson } from "../src/config.ts";
import { parsePacket } from "../src/record/index.ts";
import { assessments } from "../src/record/learning.ts";
import { createApp } from "../src/app.ts";
import { openStore } from "../src/store/index.ts";
import { LEVELS, qualifies, type Review, type Unlock } from "../src/types.ts";
import { evidence } from "./helpers.ts";

const days = loadConfig().config.reviewDays;
const scenarios: [string, string, number][] = [
  ["", "A", 0],
  ["A1a", "A", 0],
  ["A1 A1", "A", 1],
  ["A1 A3", "A", 3],
  ["A2 A1", "A", 2],
  ["A3 A2", "A", 3],
  ["A3 A1f", "A", 3],
  ["A3 B1", "B", 1],
  ["A3 B1", "A", 3],
  ["A5", "B", 0],
  ["A6 B1a", "B", 0],
  ["A2 A5r", "A", 2],
  ["A3r", "A", 0],
  ["A1a A3", "A", 3],
  ["A2 B5 A1", "A", 2],
  ["A2 A2", "A", 2],
];

function event(code: string, index: number): Unlock {
  const createdAt = new Date((1 + index) * 86400000).toISOString();
  return {
    ...evidence("test", "s" + index),
    id: index + 1,
    createdAt,
    observedAt: createdAt,
    speaker: code.endsWith("a") ? "assistant" : "user",
    status: code.endsWith("r") ? "rejected" : "active",
    learning: {
      scope: code[0],
      level: LEVELS[Number(code[1]) - 1],
      reason: "样本证据",
      activity: code.endsWith("f") ? "forgotten" : undefined,
    },
  };
}

it("第三轮 16 组对照，合并不向其他范围继承，输入反序也相同", () => {
  for (const [events, scope, expected] of scenarios) {
    const rows = events.split(" ").filter(Boolean).map(event);
    for (const input of [rows, rows.toReversed()]) {
      const state = assessments(input, [], days).get("test");
      const summary = state?.summaries.find((s) => s.scope === scope);
      expect(summary?.observedLevel ?? null, events).toBe(LEVELS[expected - 1] ?? null);
      if (events.endsWith("f")) expect(summary?.lastActivity).toBe("forgotten");
      if (events === "A1a") expect(summary?.evidenceId).toBeNull();
    }
  }
});

it("低置信对应不能抬高同一范围的历史表现", () => {
  const clear = event("A2", 0),
    doubt = { ...event("A6", 1), confidence: "low" as const };
  const state = assessments([clear, doubt], [], days).get("test")!;
  expect(state.focus).toEqual(clear);
  expect(state.summaries[0]).toMatchObject({ observedLevel: "understood", evidenceId: clear.id });
});

it("自评与冲突不改写历史，缺失发言时间时不伪造日期", () => {
  const u = event("A3", 0),
    question = event("A1", 1);
  u.observedAt = null;
  question.learning!.activity = "conflict";
  const review: Review = {
    conceptId: "test",
    scope: "A",
    level: "evaluated",
    note: "个人说明",
    reviewedAt: question.createdAt,
  };
  const summary = assessments([u, question], [review], days).get("test")?.summaries[0];
  expect(summary).toMatchObject({ review, observedLevel: "applied", asOf: null, lastActivity: "conflict" });
  expect(assessments([question], [review], days).get("test")?.focus.learning?.level).toBe("mentioned");
  expect(qualifies(question)).toBe(false);
  expect(qualifies({ ...u, confidence: "low" })).toBe(false);
  expect(qualifies({ ...u, conceptId: "local:x" })).toBe(false);
  expect(qualifies({ ...u, speaker: "assistant" })).toBe(false);
  expect(qualifies({ ...u, learning: null })).toBe(false);
});

it("原话必须来自正确消息和角色，不能照抄、拼接或假造第二段", async () => {
  const input = parsePacket(readJson("examples/studio.json"));
  const [mention, understanding] = input.candidates;
  const conv = input.conversation!;
  const app = createApp({ store: openStore(":memory:") });
  const reply = conv.turns.find((t) => t.role === "assistant")!;
  const assistant = { ...mention, speaker: "assistant" as const, turnUuid: reply.uuid, quote: reply.text };
  const forged = [
    { ...understanding, speaker: "assistant" as const },
    { ...assistant, learning: understanding.learning },
    { ...assistant, learning: { ...mention.learning, activity: "explore" as const } },
    { ...mention, learning: { ...mention.learning, ideaOrigin: "user_first" as const } },
    { ...understanding, learning: { ...understanding.learning, reason: undefined } },
    {
      ...understanding,
      learning: { ...understanding.learning, support: { turnUuid: "a1", userQuote: reply.text } },
    },
    {
      ...understanding,
      learning: { ...understanding.learning, support: { turnUuid: "u2", userQuote: understanding.quote } },
    },
    {
      ...understanding,
      learning: { ...understanding.learning, support: { turnUuid: "u1", userQuote: "没有说过" } },
    },
    { ...understanding, quote: understanding.quote.replace("天", " 天") },
  ];
  try {
    const report = await app.runIngest({
      dryRun: true,
      agent: { conversation: conv, candidates: [...forged, assistant] },
    });
    expect(report.candidates).toBe(1);
    expect(report.inspection?.candidates[0]).toMatchObject({ speaker: "assistant", supported: null });
    expect(report.dropped.reduce((n, d) => n + d.count, 0)).toBe(forged.length);
    // Only the speaker order changes. Quoting the assistant in a second
    // excerpt cannot upgrade a generic request to understanding.
    const first = { uuid: "first", role: "user" as const, text: "我想试一下。", at: "" };
    const second = { ...first, uuid: "second", text: " " + reply.text + " " };
    const pair = {
      ...understanding,
      turnUuid: first.uuid,
      quote: first.text,
      learning: { ...understanding.learning, support: { turnUuid: second.uuid, userQuote: second.text } },
    };
    for (const dryRun of [true, false]) {
      const copied = await app.runIngest({
        dryRun,
        agent: { conversation: { ...conv, turns: [first, reply, second] }, candidates: [pair] },
      });
      expect(copied.dropped).toEqual([{ reason: "invalid_observation", count: 1 }]);
      expect(copied.newlyLit).toEqual([]);
    }
    const original = await app.runIngest({
      dryRun: true,
      agent: { conversation: { ...conv, turns: [second, reply, first] }, candidates: [pair] },
    });
    expect(original.candidates).toBe(1);
    const copy = {
      ...understanding,
      quote: reply.text,
      learning: { ...understanding.learning, support: undefined },
    };
    conv.turns.find((t) => t.uuid === copy.turnUuid)!.text = reply.text;
    expect(
      (await app.runIngest({ dryRun: true, agent: { conversation: conv, candidates: [copy] } })).candidates,
    ).toBe(0);
    expect(() =>
      parsePacket({ candidates: [{ ...mention, learning: { ...mention.learning, level: "mastered" } }] }),
    ).toThrow();
  } finally {
    await app.close();
  }
});
