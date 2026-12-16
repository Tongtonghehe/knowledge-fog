import { sphereMath } from "../src/geometry.mjs";
import { esc, dot } from "./details.mjs";
import { levelLabel } from "./filters.mjs";
const { hit, dot: product } = sphereMath();

// Keep a single name for each region, anchored inside its visible part.
// Names and obstacles change with zoom. The underlying sites never move.
export function labelLayer($, scene, view, personal) {
  const { items, groups, model, land, data } = scene;
  const layer = $("names"),
    labels = [],
    shown = new Set();
  layer.replaceChildren();
  function create(i, key, depth, kind, title, html) {
    labels.push({ i, key, depth, kind, title, html });
  }
  function element({ i, key, kind, title, html }) {
    if (!key) {
      const t = items[i],
        record = personal[t.id];
      const bars = t.plates
        .at(-1)
        .map((k) => '<i style="--ink:' + model.ink(k, i) + '"></i>')
        .join("");
      const extra = (record ? levelLabel(record) + " · " : "") + t.title;
      html = '<span class="pips">' + bars + '</span><span class="r-sub">' + esc(extra) + "</span>";
    }
    const el = document.createElement("button");
    el.className = "name r-label " + kind;
    el.dataset.i = i;
    if (key) el.dataset.topic = key;
    el.setAttribute("aria-label", title);
    el.innerHTML = '<span class="name-text">' + esc(title) + "</span>" + html;
    return el;
  }
  for (const [key, g] of Object.entries(groups)) {
    const d = data.domains[key]?.depth ?? (data.palette[key].layer === "分支" ? 3 : 4);
    const kind = d <= 2 ? "region depth-" + d : d === 3 ? "branch" : "subject";
    const note = g.articles.length
      ? g.articles.length + " 个知识点"
      : model.scales.length > 2
        ? "暂无记录"
        : d === 0
          ? data.fieldKeys.filter((f) => data.domains[f].parent === key).length + " 门学科"
          : "";
    create(
      g.patches[0].i,
      key,
      d,
      kind,
      g.name,
      note ? '<span class="r-mini">' + dot(model.colors[key]) + note + "</span>" : "",
    );
  }
  for (const [i, t] of items.entries()) {
    if (t.hidden || t.slot || (view.matches && !view.matches.has(i))) continue;
    const small = t.id === "Q734737" ? "NURBS" : t.id === "Q2083109" ? "B 样条" : t.label;
    const record = personal[t.id];
    create(i, null, 5, record ? "cell r-mine r-" + record.state : "cell", small, null);
  }
  // Keep numeric projections, never a detached DOM tree for each past view.
  const projected = new Float64Array(land.anchors.length * 3);
  function detach(o) {
    o.el?.remove();
    o.el = null;
  }
  let last = "",
    visible = [];
  function measure() {
    last = "";
  }
  function update(level) {
    const { group, active, patchIds } = view;
    const child = data.domains[group]?.depth;
    const emptyField = child === 1 && !groups[group].articles.length;
    const depth = emptyField ? 1 : child < 2 ? child + 1 : active >= 0 ? 5 : Math.min(level, 5);
    const key = [depth, level === 6, active, group, patchIds?.values().next().value, view.width].join();
    if (last === key) return;
    last = key;
    for (const o of shown) detach(o);
    shown.clear();
    visible = labels.filter((o) => {
      if (view.sparse && active < 0) return !o.key;
      if (o.key) {
        if (emptyField) return o.key === group;
        if (!group && active < 0 && o.depth === 1 && depth > 1 && !groups[o.key].articles.length) return true;
        if (depth === 5) return false;
        if (group && data.domains[o.key]?.parent !== group) return false;
        return o.depth === depth;
      }
      if (group && !patchIds.has(o.i)) return false;
      if (depth >= 5) return true;
      if (depth < 3) return false;
      // A short branch ends with its article, never a made-up intermediate.
      return !items[o.i].plates[depth].some(
        (k) => data.palette[k]?.layer === (depth === 3 ? "分支" : "专题"),
      );
    });
    for (const o of visible) o.w = null;
  }
  const over = (box, x, y, a, b) =>
    Math.abs(box.x - x) < box.a + a + 7 && Math.abs(box.y - y) < box.b + b + 6;
  return {
    measure,
    draw(level, obstacles) {
      update(level);
      const { width, height, cx, cy, r, frame, roomW, roomH, group, active } = view;
      const focus = hit(0, 0, frame, land);
      const used = [],
        ranked = [];
      const filter = view.pin || view.preview;
      const masked = filter && view.scene.members(filter);
      for (let i = 0; i < land.anchors.length; i++) {
        const p = land.anchors[i];
        projected[i * 3] = product(frame[0], p);
        projected[i * 3 + 1] = product(frame[1], p);
        projected[i * 3 + 2] = product(frame[2], p);
      }
      // Cull offscreen anchors before creating text or measuring elements.
      // For very crowded views one candidate per screen tile is sufficient
      // for the final collision test, which retains at most twenty names.
      const onScreen = (i) => {
        const x = cx + projected[i * 3] * r,
          y = cy - projected[i * 3 + 1] * r;
        return projected[i * 3 + 2] >= 0.22 && x >= 0 && x <= roomW && y >= 0 && y <= roomH;
      };
      const inView = [],
        buckets = new Map();
      const crowded = visible.length > 512;
      const tile = Math.max(44, Math.sqrt((roomW * roomH) / 180));
      for (const o of visible) {
        if (!crowded) {
          if (o.key || onScreen(o.i)) inView.push(o);
          continue;
        }
        const j = onScreen(o.i) ? o.i : o.key ? groups[o.key].members.find(onScreen) : -1;
        if (j == null || j < 0) continue;
        if (o.i === active || o.i === focus || (o.key && o.depth < 3)) {
          inView.push(o);
          continue;
        }
        const key =
          Math.floor((cx + projected[3 * j] * r) / tile) +
          65536 * Math.floor((cy - projected[3 * j + 1] * r) / tile);
        const priority =
          projected[3 * j + 2] +
          (o.key ? 2 + Math.min(groups[o.key].members.length, 16) * 0.035 : 0) +
          (masked?.has(j) ? 0.3 : 0);
        const current = buckets.get(key);
        if (!current || current.priority < priority) buckets.set(key, { o, priority });
      }
      for (const { o } of buckets.values()) inView.push(o);
      const unmeasured = inView.filter((o) => o.w == null);
      for (const o of unmeasured) layer.append((o.el ??= element(o)));
      for (const o of unmeasured) {
        o.w = o.el.offsetWidth / 2;
        o.h = o.el.offsetHeight / 2;
      }
      // Keep one best anchor per name. If a higher-ranked name covers it,
      // find the best remaining anchor for that name only. This reproduces
      // greedy placement without creating a box for every article per frame.
      function blocked(x, y, a, b) {
        for (let k = 0; k < used.length; k++) if (over(used[k], x, y, a, b)) return true;
        for (let k = 0; k < obstacles.length; k++) if (over(obstacles[k], x, y, a, b)) return true;
        return false;
      }
      function best(o, order) {
        const { key, i, w: a, h: b } = o;
        const candidates = key ? groups[key].members : [i];
        const pinned = Number(o.el?.dataset.i);
        let score = -Infinity,
          id = -1,
          left,
          top;
        for (const j of candidates) {
          if (group && !view.patchIds.has(j)) continue;
          const u = projected[j * 3],
            v = projected[j * 3 + 1],
            z = projected[j * 3 + 2];
          if (z < 0.22) continue;
          const x = Math.round(cx + u * r),
            // Keep the few coloured plots visible under their captions.
            y = Math.round(cy - v * r - (view.sparse && active < 0 && level < 2 ? b + 12 : 0));
          if (x - a < 6 || x + a > roomW - 6 || y - b < 6 || y + b > roomH - 6) continue;
          const margin = width < 360 || height < 395 ? 0 : 6;
          if (Math.hypot(Math.abs(x - cx) + a, Math.abs(y - cy) + b) > r - margin) continue;
          let priority = z;
          if (key) {
            // Prefer a representative on the main path over a cross-listed
            // article. Allow a secondary home when the main path is offscreen.
            priority +=
              2 +
              Math.min(candidates.length, 16) * 0.035 +
              (o.depth === 0 ? 0.86 : 1.35) * product(land.anchors[i], land.anchors[j]);
            if (!o.depth) priority -= 2.75 * Math.abs(z - 0.81);
            if (items[j].plates[o.depth][0] === key) priority += 0.75;
            if (items[j].plates[o.depth].length === 1) priority += 0.28;
            if (j === i && o.depth) priority += 0.18;
            if (pinned === j) priority += 0.12;
          } else {
            if (active === i || i === focus) priority += 6;
            if (personal[items[i].id]) priority += 0.18;
          }
          if (masked?.has(j)) priority += 0.3;
          if (priority <= score || blocked(x, y, a, b)) continue;
          score = priority;
          id = j;
          left = x;
          top = y;
        }
        if (id >= 0) ranked.push({ o, j: id, x: left, y: top, a, b, priority: score, order });
      }
      for (let order = 0; order < inView.length; order++) best(inView[order], order);
      const compare = (a, b) => a.priority - b.priority || b.order - a.order;
      ranked.sort(compare);
      const next = new Set();
      const total = active >= 0 && !group ? 6 : level < 3 ? (width < 540 ? 6 : 12) : height < 530 ? 8 : 20;
      while (ranked.length) {
        const box = ranked.pop();
        const { o, j, x, y, a, b } = box;
        if (blocked(x, y, a, b)) {
          if (o.key && groups[o.key].members.length > 1) {
            best(o, box.order);
            ranked.sort(compare);
          }
          continue;
        }
        used.push(box);
        next.add(o);
        if (!o.el?.isConnected) layer.append((o.el ??= element(o)));
        if (o.el.dataset.i !== String(j)) o.el.dataset.i = j;
        o.el.style.left = x + "px";
        o.el.style.top = y + "px";
        const muted = masked && !(o.key === filter || masked.has(j));
        o.el.style.opacity = muted ? "0.22" : "";
        if (used.length >= total) break;
      }
      for (const o of unmeasured) if (!next.has(o)) detach(o);
      for (const o of shown) if (!next.has(o)) detach(o);
      shown.clear();
      for (const o of next) shown.add(o);
      return used;
    },
  };
}
