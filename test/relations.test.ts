import { expect, it } from "vitest";
import { mkdtemp, rm, readdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "../src/app.ts";
import { articleEvidence } from "../src/knowledge/index.ts";
import { assign, checkRelations, explore, publicRelations, wikiProfile } from "../src/taxonomy/index.ts";
import { openStore, relationFiles } from "../src/store/index.ts";
import { concept, evidence } from "./helpers.ts";

const rag = "Q121362277";
const prompt = "Q108941486";
const edge = (topic: string, kind = "use") => ({ topic, kind, strength: 2, reason: "这是合成的关系样本。" });
const empty = { nodes: [], cells: [], edges: [], unplaced: [] };
const reference = {
  id: rag,
  title: "Retrieval-augmented generation",
  revision: 1234,
  categories: ["Information retrieval"],
  intro: "A workflow using external knowledge.",
};

it("百科分页、重定向和分类路径只提供可追溯线索", async () => {
  const requests: string[] = [];
  const page = { title: reference.title, lastrevid: 1234, pageprops: { wikibase_item: rag } };
  const results = [
    {
      query: {
        redirects: [{ from: "Rag", to: reference.title }],
        pages: [
          { ...page, extract: reference.intro, categories: [{ title: "Category:Information retrieval" }] },
        ],
      },
      continue: { clcontinue: "next", continue: "||" },
    },
    { query: { pages: [{ ...page, categories: [{ title: "Category:Natural language processing" }] }] } },
  ];
  const http = {
    async getJson<T>(url: string) {
      requests.push(url);
      return results.shift() as T;
    },
  };
  const [source] = await articleEvidence(http, ["Rag"]);
  expect(requests).toHaveLength(2);
  expect(new URL(requests[1]).searchParams.get("clcontinue")).toBe("next");
  expect(source).toEqual({
    ...reference,
    categories: ["Information retrieval", "Natural language processing"],
  });
  const { rows, paths } = wikiProfile(
    source,
    { "Information retrieval": ["Machine learning"] },
    publicRelations().topics,
  );
  expect(paths).toContainEqual(["Information retrieval", "Machine learning"]);
  expect(rows.find((r) => r.topic === "ml")?.kind).toBe("related");
  expect(rows.find((r) => r.topic === "nlp")?.kind).toBe("field");
  await expect(articleEvidence(http, ["A|B"])).rejects.toThrow();
  expect(requests).toHaveLength(2);
});

it("引文核对词条和版本，AI 可直接着色，冲突、前置和普通相关不能点亮", async () => {
  const files = relationFiles();
  const ctx = await explore(empty, files, () => undefined);
  const packet = {
    id: rag,
    version: 0,
    claims: [
      { ...edge("llm"), quote: "external knowledge" },
      edge("nlp", "field"),
      { ...edge("prompt", "kind"), disputed: true },
      edge("ml", "requires"),
      edge("software", "related"),
    ],
  };
  const result = await assign(ctx, files, rag, packet, true, async () => reference);
  expect(result).toMatchObject({ paint: ["llm", "nlp"], saved: false, version: 0 });
  expect(result.claims?.[0]).toMatchObject({ status: "documented", revision: 1234 });
  expect(result.claims?.map((c) => c.status)).toEqual([
    "documented",
    "inferred",
    "disputed",
    "inferred",
    "inferred",
  ]);
  expect(await files.read(rag)).toEqual([]);
  const original = ctx.graph.profiles.hybrid[rag];
  const keep = original.map(({ kind, topic, strength, reason }) => ({ kind, topic, strength, reason }));
  const offline = await assign(ctx, files, rag, { id: rag, version: 0, claims: keep }, true);
  expect(offline.claims).toEqual(original);
  expect(offline.changed).toBe(false);
  await expect(
    assign(ctx, files, rag, packet, false, async () => ({ ...reference, id: prompt })),
  ).rejects.toThrow(/编号/);
  await expect(
    assign(ctx, files, rag, packet, false, async () => ({ ...reference, intro: "wrong" })),
  ).rejects.toThrow(/引文/);
  for (const claims of [
    [edge("rag")],
    [edge("invented")],
    [edge("ml"), edge("ml")],
    [{ ...edge("ml"), strength: 9 }],
    [{ ...edge("ml"), status: "documented" }],
  ])
    expect(() => checkRelations({ claims }, ctx.graph.topics, rag)).toThrow();
});

it("版本原子提交，重复提交无副作用，旧版本和严格包含环被拒绝", async () => {
  const folder = await mkdtemp(join(tmpdir(), "fog-relations-"));
  try {
    const files = relationFiles(folder);
    const first = await explore(empty, files, () => undefined);
    const draft = { id: rag, version: 0, claims: [edge("prompt", "kind")] };
    await assign(first, files, rag, draft, true);
    expect(await readdir(folder)).toEqual([]);
    const writes = await Promise.allSettled([0, 1].map(() => assign(first, files, rag, draft, false)));
    expect(writes.filter((w) => w.status === "fulfilled")).toHaveLength(1);
    const second = await explore(empty, files, () => undefined);
    expect(await assign(second, files, rag, draft, false)).toMatchObject({
      saved: false,
      changed: false,
      version: 1,
    });
    await expect(assign(second, files, rag, { ...draft, claims: [] }, false)).rejects.toThrow(/版本/);
    await expect(
      assign(second, files, prompt, { id: prompt, version: 0, claims: [edge("rag", "kind")] }, false),
    ).rejects.toThrow(/循环/);
    await assign(second, files, rag, { ...draft, version: 1, claims: [] }, false);
    expect((await explore(empty, files, () => undefined)).history[rag].map((v) => v.claims.length)).toEqual([
      1, 0,
    ]);
    await expect(files.read("../data")).rejects.toThrow();
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

it("个人图只用可见公开词条。新增关系不改变原有认知，撤回证据后隐藏该项", async () => {
  const store = openStore(":memory:");
  const app = createApp({ store });
  try {
    const before = await app.relationMap();
    expect(before.graph.terms).toEqual([]);
    expect(before.graph.domains).toEqual({});
    expect(before.graph.topics).toEqual({});
    expect(before.hints).toEqual({});
    for (const id of ["Q825377", "Q192847", "Q99991", "local:unplaced"]) {
      await store.upsertConcept(concept(id, "1803"));
      if (id === "Q99991") continue;
      await store.insertUnlock({
        ...evidence(id, id),
        quote: "此处是私人的会话原文",
        learning: { scope: "收录测试", level: "mentioned" },
      });
    }
    const records = await app.map();
    const first = await app.relationView();
    expect(first.graph.terms).toHaveLength(50);
    const initial = await app.relationMap();
    expect(initial.graph.terms.map((t) => t.id).sort()).toEqual(["Q192847", "Q825377"]);
    expect(initial.hints.Q825377.subs).toContain("1803");
    expect(JSON.stringify(initial)).not.toContain("贝塞尔曲线");
    expect(first.pending.sort()).toEqual(["Q192847", "Q825377"]);
    expect(first.personal.Q825377).toEqual({ level: "mentioned", state: "mentioned" });
    expect(JSON.stringify(first)).not.toContain("此处是私人的会话原文");
    expect(JSON.stringify(first)).not.toContain("local:unplaced");
    expect(first.graph.profiles.hybrid.Q825377[0].topic).toBe("subfield-1803");
    await app.assignRelations("Q825377", { id: "Q825377", version: 0, claims: [edge("Q192847", "related")] });
    expect((await app.relationView()).pending).toEqual(["Q192847"]);
    await app.assignRelations("Q192847", { id: "Q192847", version: 0, claims: [] });
    expect((await app.relationView()).pending).toEqual([]);
    expect(await app.map()).toEqual(records);
    const [u] = await store.activeUnlocks({ conceptId: "Q192847" });
    await app.reject(u.id);
    const last = await app.relationView();
    expect(last.graph.terms).toHaveLength(49);
    expect(last.history.Q825377[0].claims).toEqual([]);
    expect(JSON.stringify(last)).not.toContain("Q192847");
    const final = await app.relationMap();
    expect(final.graph.terms.map((t) => t.id)).toEqual(["Q825377"]);
    expect(JSON.stringify(final)).not.toContain("Q192847");
  } finally {
    await app.close();
  }
});
