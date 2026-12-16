import { it, expect, vi } from "vitest";
import { createApp, parsePacket } from "../src/app.ts";
import { loadConfig, readJson } from "../src/config.ts";
import { createOffline } from "../src/knowledge/index.ts";
import { openStore } from "../src/store/index.ts";
import { concept, evidence } from "./helpers.ts";

it("离线只接受可核查的词条，用公开标题匹配，重名保持歧义", async () => {
  const kb = createOffline(
    { concepts: [{ ...concept("Q1"), enTitle: "Public title" }, concept("Q3")], edges: [["Q1", "Q2"]] },
    async () => [
      { ...concept("Q2"), enTitle: "Other title" },
      concept("Q4"),
      { ...concept("local:a"), enTitle: "Local title" },
    ],
  );
  const find = (titleGuess: string) => kb.resolve({ titleGuess, termEn: "unused" });
  expect(kb.offline).toBe(true);
  expect(await find("  PUBLIC__title ")).toMatchObject({ status: "ok", id: "Q1" });
  expect(await find("Test")).toEqual({ status: "disambiguation" });
  expect(await find("Local title")).toEqual({ status: "missing" });
  expect(await kb.neighbors(concept("Q1"))).toEqual([{ id: "Q2", title: "Other title" }]);
  expect(await kb.types(["Q2", "Q9"])).toEqual(new Map([["Q2", "concept"]]));
  expect(kb.url({ ...concept(), enTitle: "Public title" })).toContain("Public_title");
});

it("词表更新只在重新提交时核对同一份离线包，保留原证据且不恢复已拒绝项", async () => {
  const store = openStore(":memory:");
  const agent = parsePacket(readJson("examples/studio.json"));
  const terms = ["Catalog A", "Catalog B"];
  agent.candidates = terms.map(termEn => ({ ...agent.candidates[1], termEn, wikiTitleGuess: termEn }));
  const old = createApp({ store, kb: createOffline({ concepts: [], edges: [] }, async () => []) });
  try {
    expect((await old.runIngest({ agent })).linked.missing).toBe(2);
    expect((await old.runIngest({ agent })).sessions.skipped).toBe(1);
    const rows = await store.activeUnlocks();
    const keep = rows.find(u => u.conceptId === "local:catalog-a")!;
    await old.reject(rows.find(u => u.id !== keep.id)!.id);
    const concepts = terms.map((enTitle, i) => ({ ...concept("Q" + (901 + i)), enTitle }));
    const next = createApp({ store, kb: createOffline({ concepts, edges: [] }, async () => []) });
    await next.runIngest({ agent, dryRun: true });
    expect(await store.activeUnlocks()).toEqual([keep]);
    expect((await next.runIngest({ agent })).newlyLit).toEqual(["Q901"]);
    expect(await store.activeUnlocks()).toEqual([{ ...keep, conceptId: "Q901" }]);
    expect((await next.runIngest({ agent })).sessions.skipped).toBe(1);
  } finally {
    await store.close();
  }
});

it("同一原话从离线未对齐到已对齐只升级一次，自评和拒绝跟随证据，重试不触碰其他对话", async () => {
  const store = openStore(":memory:");
  const agent = parsePacket(readJson("examples/studio.json"));
  const idea = { ...agent.candidates[1], termEn: "Path trial", wikiTitleGuess: "Path trial" };
  agent.candidates = [idea];
  const localId = "local:path-trial";
  const local = createApp({ store });
  const scope = idea.learning.scope;
  const kb = {
    ...createOffline(
      { concepts: [{ ...concept("Q900"), enTitle: "Path trial" }], edges: [] },
      async () => [],
    ),
    offline: false,
  };
  const lookup = vi.spyOn(kb, "neighbors");
  const mapped = createApp({
    store,
    kb,
    config: { ...loadConfig().config, wikimediaContact: "test@example.test" },
  });
  const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("No network"));
  try {
    await store.upsertConcept(concept("Q999"));
    await store.insertUnlock(evidence("Q999", "unrelated"));
    expect((await local.runIngest({ agent })).linked.missing).toBe(1);
    const first = (await local.detail(localId))!.unlocks[0];
    await local.review(localId, { scope, level: "applied", note: "本人自评" });
    expect((await mapped.runIngest({ agent })).newlyLit).toEqual(["Q900"]);
    expect(lookup.mock.calls.map(([c]) => c.id)).toEqual(["Q900"]);
    expect((await mapped.detail("Q900"))?.summaries[0]).toMatchObject({
      observedLevel: "understood",
      evidenceId: first.id,
      review: { note: "本人自评" },
    });
    expect(await local.detail(localId)).toBeNull();
    expect(await store.concept(localId)).toBeFalsy();
    await local.runIngest({ agent });
    expect(await store.activeCount()).toBe(2);
    await mapped.reject(first.id);
    await mapped.runIngest({ agent });
    await local.runIngest({ agent });
    expect(await store.activeCount()).toBe(1);
    expect(await store.reviews()).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
    await store.close();
  }
});

it("离线两个术语只差标点仍分开，明确拒绝后即便有了词条也不恢复", async () => {
  const store = openStore(":memory:");
  const agent = parsePacket(readJson("examples/studio.json"));
  agent.candidates = ["C++", "C#", "C"].map((name) => ({
    ...agent.candidates[1],
    termEn: name,
    wikiTitleGuess: name,
  }));
  const kb = createOffline({ concepts: [], edges: [] }, async () => []);
  const app = createApp({ store, kb });
  try {
    await app.runIngest({ agent });
    const rows = await store.activeUnlocks();
    expect(new Set(rows.map((u) => u.conceptId)).size).toBe(3);
    await app.reject(rows.find((u) => u.conceptId === "local:c")!.id);
    const resolved = createApp({
      store,
      kb: createOffline({ concepts: [{ ...concept("Q3"), enTitle: "C" }], edges: [] }, async () => []),
    });
    agent.candidates = agent.candidates.slice(-1);
    await resolved.runIngest({ agent });
    expect(await store.activeCount()).toBe(2);
    expect((await app.rewards()).subfields).toEqual([]);
    expect(
      (
        await app.runIngest({
          agent: parsePacket({ conversation: { sessionId: "empty", turns: [] }, candidates: [] }),
        })
      ).sessions.processed,
    ).toBe(1);
  } finally {
    await app.close();
  }
});
