import { it, expect } from "vitest";
import { createHttpClient } from "../../src/external/index.ts";
import { createWikimedia, type KnowledgeBase } from "../../src/knowledge/index.ts";
import { concept } from "../helpers.ts";

export function knowledgeContract(kb: KnowledgeBase) {
  it("解析标题、消歧、中文名称和外链", async () => {
    const termEn = "Critical path method";
    expect(await kb.resolve({ termEn, titleGuess: termEn })).toEqual({
      status: "ok",
      title: termEn,
      id: "Q825377",
    });
    expect((await kb.resolve({ termEn: "Mercury", titleGuess: "Mercury" })).status).toBe("disambiguation");
    expect((await kb.labels(["Q825377"])).get("Q825377")?.zh).toBe("关键路径");
    expect(kb.url({ ...concept("Q825377"), enTitle: termEn })).toContain("Critical_path_method");
  });
  it("只收双向邻居，人物和作品可由类型区分", async () => {
    const neighbors = await kb.neighbors({ ...concept("Q825377"), enTitle: "Critical path method" });
    expect(neighbors).toHaveLength(24);
    expect(neighbors.some((n) => n.title === "Gantt chart")).toBe(true);
    expect(new Set(neighbors.map((n) => n.id)).size).toBe(24);
    expect(Object.fromEntries(await kb.types(["Q825377", "Q172140", "Q7077532", "Q11660"]))).toEqual({
      Q825377: "concept",
      Q172140: "person",
      Q7077532: "work",
      Q11660: "discipline",
    });
  });
}

knowledgeContract(createWikimedia(createHttpClient({ contact: "", mode: "replay" })));

it("合并分页中的标签与反向链接并去除消歧页", async () => {
  const data = [
    {
      query: {
        pages: [
          { title: "B", pageprops: { wikibase_item: "Q2" } },
          { title: "C", pageprops: { disambiguation: "", wikibase_item: "Q3" } },
        ],
      },
      continue: { continue: "next" },
    },
    { query: { pages: ["B", "C", "D"].map((title) => ({ title, links: [{ title: "A" }] })) } },
  ];
  const kb = createWikimedia({
    async getJson<T>() {
      return data.shift() as T;
    },
  });
  expect(await kb.neighbors({ ...concept("Q1"), enTitle: "A" })).toEqual([{ id: "Q2", title: "B" }]);
});
