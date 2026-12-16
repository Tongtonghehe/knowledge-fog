import { levels, levelLabel as grade } from "../../web/src/levels.ts";

// The globe has exactly one place per concept. Use the representative
// observation already chosen by the evidence model, never the highest grade
// found in a different scope. An absent grade is not personal L1 evidence.
export const levelLabel = (record) =>
  levels.includes(record.level)
    ? grade(record.level)
    : record.state === "lit"
      ? "已点亮 · 未分级"
      : "提及 · 本人未定级";

export function readingFilters(items, personal) {
  const entries = new Map();
  const add = (id, label, section, accepts) => {
    const indices = new Set();
    for (const [i, item] of items.entries()) {
      if (item.slot || !Object.hasOwn(personal, item.id)) continue;
      if (accepts(personal[item.id])) indices.add(i);
    }
    entries.set(id, { id, label, section, indices });
  };
  add("map", "全图", "显示范围", () => true);
  entries.set("personal", { ...entries.get("map"), id: "personal", label: "仅看我的记录" });
  add("lit", "理解及以上", "显示范围", (r) => levels.indexOf(r?.level) >= 1);
  add("practice", "应用及以上", "显示范围", (r) => levels.indexOf(r?.level) >= 2);
  add("mentioned", "仅提及（含未定级）", "显示范围", (r) => r?.state === "mentioned");
  add("unrated", "本人未定级", "单独查看", (r) => r && !r.level);
  for (const [i, level] of levels.entries())
    add("l" + (i + 1), i ? grade(level) : "L1 本人提及", "单独查看", (r) => r?.level === level);
  return entries;
}

// Only the displayed membership changes. Keep the original site index,
// colour plates and island boundaries, including the positions of hidden land.
export function visibleGroups(groups, matches) {
  if (!matches) return groups;
  const selected = (i) => matches.has(i);
  const result = {};
  for (const [key, group] of Object.entries(groups)) {
    const articles = group.articles.filter(selected);
    if (!articles.length) continue;
    const patches = group.patches.flatMap((patch, original) => {
      const ids = patch.ids.filter(selected);
      if (!ids.length) return [];
      return [{ ids, i: selected(patch.i) ? patch.i : ids[0], original }];
    });
    result[key] = { ...group, members: articles, articles, patches };
  }
  return result;
}
