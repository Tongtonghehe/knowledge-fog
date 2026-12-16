import { once } from "node:events";
import { it, expect } from "vitest";
import { createApp } from "../src/app.ts";
import { createServer } from "../src/server.ts";
import { openStore } from "../src/store/index.ts";
import { concept, evidence } from "./helpers.ts";

it("回环 API 的示例和个人记录互相隔离，复核、撤销、纠错即时反馈", async () => {
  const db = openStore(":memory:");
  await db.upsertConcept(concept("test-a"));
  await db.insertUnlock(evidence("test-a"), "2026-01-01T00:00:00Z");
  await db.insertUnlock(
    { ...evidence("test-a", "second"), observedAt: "2026-01-02T00:00:00Z" },
    "2026-01-02T00:00:00Z",
  );
  const service = createServer(() => createApp({ store: db }));
  const http = service.server.listen(0, "127.0.0.1");
  await once(http, "listening");
  const address = http.address();
  if (!address || typeof address === "string") throw new Error("未能监听本机端口");
  const url = "http://127.0.0.1:" + address.port;
  const get = (path: string, opts?: RequestInit) => fetch(url + "/api" + path, opts);
  const json = async (path: string) => (await get(path)).json();
  const review = "/concepts/test-a/review";
  const save = (input: unknown) =>
    get(review, {
      method: "PUT",
      body: JSON.stringify(input),
      headers: { "Content-Type": "application/json", Origin: url },
    });
  try {
    expect((await get("/map", { headers: { Origin: "https://example.invalid" } })).status).toBe(403);
    expect((await get("/unlocks?limit=0")).status).toBe(400);
    expect((await get("/unlocks?offset=-1")).status).toBe(400);
    expect((await get("/concepts/not-found")).status).toBe(404);
    const layout = await fetch(url + "/layout.geojson");
    expect((await layout.json()).features.length).toBe(536);
    const before = await json("/demo/unlocks");
    expect(before.total).toBeGreaterThan(20);
    const search = (body: unknown, params = "") =>
      get("/demo/unlocks/search" + params, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: url },
        body: JSON.stringify(body),
      });
    const result = await search({ q: "并列关键路径", ids: ["Q825377", "Q108941486"] }, "?limit=1");
    expect(result.headers.get("cache-control")).toBe("no-store");
    expect(await result.json()).toMatchObject({
      total: 1,
      items: [{ conceptId: "Q825377", learning: { scope: "并列关键路径与总工期" } }],
    });
    expect(await (await search({ q: "RAG", ids: ["Q121362277"] })).json()).toMatchObject({ total: 1 });
    expect(await (await search({ ids: [] })).json()).toMatchObject({ total: 0, items: [] });
    expect((await search({ ids: [42] })).status).toBe(400);
    expect((await search({ q: "字".repeat(201) })).status).toBe(400);
    expect((await search({}, "?filter=bogus")).status).toBe(400);
    const created = await json("/demo/unlocks?level=created");
    expect(created.items).toMatchObject([{ learning: { scope: "排期工具的设计", level: "created" } }]);
    const other = await json("/demo/unlocks?level=understood");
    expect(
      other.items.find((i: { conceptId: string }) => i.conceptId === created.items[0].conceptId)?.learning
        ?.scope,
    ).toBe("并列关键路径与总工期");
    const current = await json("/demo/concepts/" + created.items[0].conceptId);
    expect(current.unlocks).toContainEqual(expect.objectContaining({ id: current.focusId }));
    expect(
      current.summaries.find((s: { scope: string }) => s.scope === "并列关键路径与总工期"),
    ).toMatchObject({
      observedLevel: "understood",
      lastActivity: "conflict",
    });
    expect((await get("/unlocks?level=analyzed&filter=assistant")).status).toBe(400);
    expect(await json("/unlocks?limit=1&offset=1")).toMatchObject({ total: 1, items: [] });
    expect((await json("/unlocks?due=1")).total).toBe(1);
    expect((await get("/unlocks?level=bad")).status).toBe(400);
    expect(await json("/unlocks?level=understood")).toMatchObject({
      total: 1,
      levelCounts: { understood: 1, created: 0 },
    });
    expect((await json("/map")).nodes).toMatchObject([
      { id: "test-a", level: "understood", unlockCount: 2, due: true },
    ]);
    expect((await save({ level: "mastered", note: "" })).status).toBe(400);
    expect(
      (await save({ scope: "实验方法", level: "applied", note: "我用两套样本独立验证了结果。" })).status,
    ).toBe(204);
    const reviewed = await json("/concepts/test-a");
    expect(reviewed.focusId).toBe(2);
    expect(reviewed.summaries[0]).toMatchObject({
      observedLevel: "understood",
      review: { level: "applied" },
    });
    expect((await json("/unlocks?due=1")).total).toBe(0);
    expect(await json("/unlocks?level=applied")).toMatchObject({
      total: 0,
      levelCounts: { understood: 1, applied: 0 },
    });
    expect(
      (await get(review + "?scope=" + encodeURIComponent("实验方法"), { method: "DELETE" })).status,
    ).toBe(204);
    expect((await save({ scope: "实验方法", level: "understood", note: "" })).status).toBe(204);
    expect(
      (
        await get(review, {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ scope: "实验方法" }),
        })
      ).status,
    ).toBe(204);
    expect((await json("/concepts/test-a")).summaries[0].review).toBeFalsy();
    const reject = (id: number) => get("/unlocks/" + id + "/reject", { method: "POST" });
    expect((await reject(1)).status).toBe(204);
    expect((await reject(1)).status).toBe(404);
    expect((await json("/rewards")).subfields).toMatchObject([
      { litConcepts: 1, firstLitAt: "2026-01-02T00:00:00Z" },
    ]);
    expect((await reject(2)).status).toBe(204);
    expect((await json("/map")).nodes).toHaveLength(0);
    expect((await json("/rewards")).subfields).toHaveLength(0);
    await db.upsertConcept(concept("local:unmatched"));
    await db.insertUnlock(evidence("local:unmatched"), "2026-01-02T00:00:00Z");
    expect(await json("/map")).toMatchObject({ nodes: [], dueCount: 1 });
    const unplaced = await get("/map/unplaced");
    expect(unplaced.headers.get("cache-control")).toBe("no-store");
    expect(await unplaced.json()).toEqual([
      { id: "local:unmatched", label: expect.any(String), reason: "unresolved" },
    ]);
    expect(JSON.stringify(await json("/demo/map/unplaced"))).not.toContain("local:unmatched");
    expect((await json("/unlocks?due=1")).total).toBe(1);
    expect((await json("/demo/unlocks")).total).toBe(before.total);
    await db.insertUnlock({
      ...evidence("local:unmatched", "question"),
      quote: "这个术语为什么适用？",
      confidence: "low",
      learning: { scope: "实验方法", level: "mentioned", activity: "explore" },
    });
    for (const param of ["filter=uncertain", "filter=explore", "q=为什么"]) {
      expect(await json("/unlocks?" + param)).toMatchObject({
        uncertainCount: 1,
        total: 1,
        items: [{ quote: "这个术语为什么适用？", summaries: [{ observedLevel: "understood" }] }],
      });
    }
  } finally {
    http.close();
    http.closeAllConnections();
    await service.close();
  }
});
