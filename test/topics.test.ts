import { it, expect } from "vitest";
import { createDemo } from "../src/app.ts";
import { membership } from "../web/src/sets.ts";
import { graph, related, pathBetween, recordPaths } from "../web/src/graph.ts";
import type { Topic } from "../src/types.ts";

function make(id: string, yes: string, no: string): Topic {
  return {
    id,
    name: id,
    description: "模拟",
    subfieldId: "test",
    claims: [
      ...[...yes].map((conceptId) => ({ conceptId, member: true, source: "x" })),
      ...[...no].map((conceptId) => ({ conceptId, member: false, source: "y" })),
    ],
  };
}

it("主题依据保留明确归属、排除和未知，重复申明不多计", () => {
  const a = make("A", "甲乙丁甲", "丙丁");
  expect(membership(a, "甲")).toBe("yes");
  expect(membership(a, "丙")).toBe("no");
  expect(membership(a, "丁")).toBe("unknown");
  expect(membership(a, "戊")).toBe("unknown");
});

it("公开样例有出处，跨学科路径可经过灰点，查阅不新增证据或进度", async () => {
  const app = await createDemo();
  try {
    const before = await app.rewards(),
      view = await app.map(),
      atlas = app.atlas;
    const g = graph(view, atlas);
    const topics = (id: string) => g.topics.get(id)?.map((t) => t.id);
    expect(topics("Q214728")).toEqual(expect.arrayContaining(["graphics", "cad", "curve"]));
    expect(topics("Q214728")).not.toContain("surface");
    expect(topics("Q108941486")).toEqual(expect.arrayContaining(["ml", "nlp", "llm", "adapt"]));
    expect((await app.detail("Q48769818"))?.unlocks).toEqual([]);
    expect(related(g, "Q108941486").other.length).toBeGreaterThan(200);
    expect(related(g, "Q18386598").sourced.map((n) => n.id)).toContain("Q184793");
    expect(pathBetween(g, "Q108941486", "Q653137").map((n) => [n.id, n.state])).toEqual([
      ["Q108941486", "lit"],
      ["Q676880", "fringe"],
      ["Q653137", "lit"],
    ]);
    const personalLinks = recordPaths(g, atlas.tree, true);
    expect(personalLinks.direct).toHaveLength(25);
    expect(
      new Set(
        personalLinks.direct.map((pair) =>
          pair
            .map((n) => n.id)
            .sort()
            .join("/"),
        ),
      ).size,
    ).toBe(25);
    expect(personalLinks.across).toHaveLength(6);
    for (const { from, to, start, end, steps } of personalLinks.across) {
      expect(from.id).not.toBe(to.id);
      expect(pathBetween(g, start.id, end.id)).toHaveLength(steps + 1);
    }
    const litOnly = recordPaths(g, atlas.tree, false);
    expect(litOnly.direct.flat().every((n) => n.state === "lit")).toBe(true);
    expect(litOnly.across.every((p) => p.start.state === "lit" && p.end.state === "lit")).toBe(true);
    expect(pathBetween(g, "Q108941486", "Q48769818")).toEqual([]);
    expect((await app.detail("Q108941486"))?.summaries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ observedLevel: "evaluated", lastActivity: "forgotten" }),
        expect.objectContaining({ observedLevel: "mentioned", lastActivity: "explore" }),
      ]),
    );
    expect(await app.map()).toEqual(view);
    expect(await app.rewards()).toEqual(before);
  } finally {
    await app.close();
  }
});

it("精选问题只能来自已有互链。空列表可清除建议，原网络、证据、路径和进度保留", async () => {
  const app = await createDemo();
  const id = "Q108941486";
  try {
    const view = await app.map(),
      rewards = await app.rewards();
    const { guides, ...before } = view;
    const row = guides!.find((x) => x.id === id)!;
    expect(row.picks).toHaveLength(6);
    expect(await app.savedGuide(id)).toMatchObject({ source: "bundled", picks: row.picks });
    const pool = await app.neighbors(id);
    expect(Object.keys(pool).sort()).toEqual(["candidates", "id", "title"]);
    await expect(app.neighbors(id, { id, picks: [{ id: "Q99999999999", reason: "bad" }] })).rejects.toThrow(
      "互链",
    );
    await expect(app.neighbors(id, { id, picks: [row.picks[0], row.picks[0]] })).rejects.toThrow("重复");
    await expect(app.neighbors("Q676880")).rejects.toThrow("已点亮");
    const picked = { id, picks: [row.picks[0]] };
    expect(await app.neighbors(id, picked, true)).toMatchObject({ valid: 1, saved: false });
    expect(await app.map()).toEqual(view);
    expect(await app.neighbors(id, picked)).toMatchObject({ valid: 1, saved: true });
    expect(await app.savedGuide(id)).toMatchObject({ source: "local", picks: picked.picks });
    expect(related(graph(await app.map(), app.atlas), id).picks.map((n) => n.id)).toEqual([
      row.picks[0].id,
    ]);
    await app.neighbors(id, { id, picks: [] });
    const { guides: next, ...after } = await app.map();
    expect(next?.some((r) => r.id === id)).toBe(false);
    expect(await app.savedGuide(id)).toMatchObject({ source: "local", picks: [] });
    expect(after).toEqual(before);
    expect(await app.rewards()).toEqual(rewards);
  } finally {
    await app.close();
  }
});
