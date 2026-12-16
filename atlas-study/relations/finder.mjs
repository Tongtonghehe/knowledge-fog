import { pager } from "./pages.mjs";
import { esc } from "./details.mjs";
import { levelLabel } from "./filters.mjs";
import { nameQuery, normalizeName as normal } from "../../src/term-search.ts";

// Browsing starts with the shared subject directory. A text search, or the
// personal list, can only reveal areas and records already on this map.
export function finder({ $, scene, ctx, filters, applyFilter, current }) {
  const { model, data } = scene;
  const input = $("query"),
    find = $("find");
  const selector = $("level-filter"),
    listSelector = $("find-filter"),
    directory = $("catalog-field");
  const pages = pager();
  const resultsBox = $("results");
  resultsBox.onclick = (event) => {
    const page = event.target.closest("button[data-page]");
    if (page) pages.turn(page);
  };
  find.onclose = () => {
    if (!find.open) {
      resultsBox.replaceChildren();
      pages.reset();
    }
  };
  const count = filters.get("map").indices.size;
  const candidates = scene.items.map((t, i) => ({ t, i })).filter(({ t }) => !t.slot);
  $("filter-control").hidden = listSelector.hidden = !count;
  selector.replaceChildren();
  delete directory.dataset.source;
  let section;
  for (const entry of filters.values()) {
    if (entry.section !== section?.label) {
      section = document.createElement("optgroup");
      section.label = entry.section;
      selector.append(section);
    }
    const n = entry.indices.size;
    const display = entry.id === "map" ? data.fieldKeys.length + " 门学科" : n.toLocaleString("zh-CN");
    const option = new Option(entry.label + " · " + display, entry.id);
    option.disabled = !n;
    section.append(option);
  }
  listSelector.replaceChildren(...[...selector.children].map((el) => el.cloneNode(true)));
  selector.onchange = () => applyFilter(selector.value);
  listSelector.onchange = () => {
    applyFilter(listSelector.value);
    lookup();
  };
  input.oninput = directory.onchange = lookup;

  function fields(selection, visible) {
    directory.hidden = !visible;
    if (!visible) {
      directory.value = "";
      return;
    }
    if (directory.dataset.source === selection.id) return;
    directory.dataset.source = selection.id;
    directory.replaceChildren(new Option("全部学科", ""));
    for (const key of data.fieldKeys) {
      const n = scene.groups[key].articles.filter((i) => selection.indices.has(i)).length;
      if (n) directory.add(new Option(model.title(key) + " · " + n, key));
    }
  }
  function lookup() {
    pages.reset();
    const { ids, card } = current();
    const match = nameQuery(input.value);
    const selection = filters.get(listSelector.value);
    const mine = find.dataset.mine === "true" || selection.id !== "map";
    fields(selection, mine && count > 0);
    const found = $("found"),
      results = $("results");
    results.scrollTop = 0;
    if (!mine && !match) {
      const roots = ids.filter((k) => data.domains[k]?.depth === 0);
      found.textContent = roots.length + " 个大领域 · " + data.fieldKeys.length + " 门学科";
      results.innerHTML = roots
        .map((k) => {
          const children = data.fieldKeys.filter((f) => data.domains[f].parent === k);
          return (
            '<h3 class="r-directory">' +
            esc(model.title(k)) +
            " · " +
            children.length +
            "</h3>" +
            children.map((f) => card.groupLink(f, count ? "" : "学科")).join("")
          );
        })
        .join("");
      return;
    }
    const rows = candidates.filter(({ t, i }) => {
      if (!selection.indices.has(i)) return false;
      if (directory.value && !t.fields.includes(directory.value)) return false;
      return !match || [t.label, t.title, t.id].some((n) => n && normal(n).includes(match));
    });
    const exact = (t) => !!match && [t.label, t.title, t.id].some((s) => s && normal(s) === match);
    if (match) rows.sort(({ t: a }, { t: b }) => Number(exact(b)) - Number(exact(a)));
    const matchedIds = new Set(rows.map(({ t }) => t.id));
    const destinations = mine
      ? []
      : ids.filter(
          (k) =>
            !matchedIds.has(k) &&
            [model.title(k), data.domains[k]?.english, k].some((s) => s && normal(s).includes(match)),
        );
    found.textContent = mine
      ? rows.length + " 个已定位词条"
      : destinations.length + " 个区域 · " + rows.length + " 个知识点";
    if (mine && ["personal", "map"].includes(selection.id) && !match && !directory.value && ctx.unplaced) {
      found.append(" · " + ctx.unplaced + " 项未定位");
    }
    const afterMatches = rows.findIndex((row) => !exact(row.t));
    const order = rows.slice();
    if (destinations.length) {
      const cut = afterMatches < 0 ? rows.length : afterMatches;
      order.splice(cut, 0, ...destinations);
    }
    results.innerHTML =
      pages.rows(order, (row) =>
        typeof row === "string"
          ? card.groupLink(
              row,
              data.domains[row] ? model.scales[data.domains[row].depth] : data.palette[row].layer,
            )
          : card.termLink(row.i, levelLabel(ctx.personal[row.t.id])),
      ) ||
      '<p class="empty">' +
        (mine && !count
          ? "目前还没有可放到地图上的记录。"
          : !count
            ? "没有匹配的学科。加入个人记录后，可以搜索具体知识点。"
            : "没有找到匹配的名称。") +
        "</p>";
  }
  find.onkeydown = (e) => {
    if (e.target.closest("select")) return;
    const results = [input, ...$("results").querySelectorAll("button")],
      i = results.indexOf(e.target);
    if (e.key === "Enter" && i === 0) {
      e.preventDefault();
      results[1]?.click();
    }
    if (["ArrowDown", "ArrowUp"].includes(e.key)) {
      e.preventDefault();
      results[(i + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length]?.focus();
    }
  };
  return (mode) => {
    const { id } = current();
    find.dataset.mine = String(mode === "mine");
    listSelector.value = id;
    directory.value = "";
    input.value = "";
    input.placeholder =
      mode === "mine" ? "搜索我的知识点…" : count ? "搜索学科或知识点…" : "搜索学科，例如数学、心理学…";
    lookup();
    find.showModal();
    input.focus();
  };
}
