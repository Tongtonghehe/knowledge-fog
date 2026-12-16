import { sphereMath } from "../src/geometry.mjs";
import { createPainter } from "../src/paint.mjs";
import { globeLocator } from "../src/locator.mjs";
import { bindControls } from "../src/controls.mjs";
import shader from "../src/material.frag?raw";
import { assemble, ground } from "./graph.mjs";
import { world as atlas, areaKey } from "./world.mjs";
import { orbit } from "./orbit.mjs";
import TerrainWorker from "./terrain-worker.mjs?worker&inline";
import { esc, dot, sheets, guide } from "./details.mjs";
import { levelLabel, readingFilters, visibleGroups } from "./filters.mjs";
import { finder } from "./finder.mjs";
import { mountWorkspace } from "../../web/src/main.tsx";
import { demo, origin } from "../../web/src/api.ts";
import { labelLayer } from "./names.mjs";
import { recall, recallPersonal, rememberPersonal } from "../src/continuity.mjs";
import { isAtlasId } from "../../src/types.ts";

const $ = (id) => document.getElementById(id);
const { clamp, hit, angles, pose, dot: product } = sphereMath();
const params = new URLSearchParams(location.search);
const oldNode = params.get("node");
const oldPanel = params.get("panel");
const listLink = params.get("tab") === "collection" || oldPanel === "pending";
const surface = $("sphere"),
  stage = $("stage"),
  panel = $("panel"),
  find = $("find");
const key = $("key"),
  status = $("status");
let timer;
function notify(message) {
  status.textContent = message;
  status.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => (status.hidden = true), 3400);
}
async function prepare(data, baseline) {
  // A first import receives a single coherent layout. Thereafter preserve
  // surviving personal sites, even on a reload after an insertion or removal.
  const personal = data.concepts.some((t) => !t.slot);
  const stored = origin === "personal" && personal ? await recallPersonal(data) : null;
  const initial = recall(data, { getItem: () => JSON.stringify(baseline) });
  let previous =
    stored && data.concepts.some((t, i) => !t.slot && stored.sites[i])
      ? stored
      : initial?.geometry && !initial.resized && initial.anchors.length === data.concepts.length
        ? initial
        : null;
  const changed =
    !previous?.geometry ||
    previous.slots?.length !== data.concepts.length ||
    data.concepts.some((t, i) => previous.weights[i] !== t.demoArea);
  let prepared;
  if (changed && typeof Worker === "function") {
    let worker;
    try {
      worker = new TerrainWorker();
      previous = await new Promise((resolve, reject) => {
        worker.onmessage = (e) => resolve(e.data);
        worker.onerror = reject;
        // No names, relation narratives, search or detail records are
        // needed to balance large plots and colour their shared edges.
        const geometry =
          data.fieldKeys && data.concepts.length > 2048
            ? {
                fieldKeys: data.fieldKeys,
                domains: data.domains,
                margins: data.margins,
                scales: data.scales,
                concepts: data.concepts.map(({ id, seed, plates, demoArea, path }) => ({
                  id,
                  seed,
                  plates,
                  demoArea,
                  path,
                })),
                palette: Object.fromEntries(
                  Object.entries(data.palette).map(([id, t]) => [id, { color: t.color, layer: t.layer }]),
                ),
              }
            : data;
        worker.postMessage({ atlas: geometry, previous });
      });
      prepared = previous;
    } catch {
      // File viewers and locked-down browsers may disallow blob workers.
      // The same deterministic fit also runs on the main thread.
    } finally {
      worker?.terminate();
    }
  }
  try {
    const fitted = assemble(data, ground(data, 24000, previous), 2, previous);
    if (prepared && origin === "personal" && data.concepts.length > 2048) fitted.preparedDrawing = prepared;
    return fitted;
  } catch (error) {
    if (!stored) throw error;
    return assemble(data, ground(data), 2);
  }
}
async function readMap(current) {
  const response = await fetch(origin === "demo" ? "/api/demo/relations" : "/api/relations", {
    cache: "no-store",
    headers: current ? { "If-None-Match": current } : undefined,
  });
  if (current && response.status === 304) return null;
  if (!response.ok) throw Error("无法读取知识库");
  const etag = response.headers.get("etag");
  if (etag && current === etag) {
    await response.body?.cancel();
    return null;
  }
  return { ...(await response.json()), etag };
}

function projectContext(ctx) {
  const data = atlas(ctx);
  // Once the render model owns the items, the details need only the
  // references, classification history, and grade lookup from the response.
  const { date, profiles, references } = ctx.graph;
  ctx.graph = { date, profiles, references };
  delete ctx.hints;
  delete ctx.branches;
  return data;
}

async function start() {
  const baseline = JSON.parse($("graph-data").textContent);
  let ctx = origin ? await readMap() : baseline;
  if (!origin && ctx.preview) $("mine").querySelector("span").textContent = "示例记录";
  if (origin) {
    const badge = document.querySelector(".r-edition");
    badge.textContent = origin === "demo" ? "示例" : "";
    badge.hidden = origin !== "demo";
    if (origin === "demo") $("mine").querySelector("span").textContent = "示例记录";
    $("help").setAttribute("aria-label", "设置与帮助");
    $("help").title = "设置与帮助";
  }
  const world = { lon: 0, lat: 0, zoom: 0.916 };
  let data = projectContext(ctx);
  let scene = await prepare(data, baseline.terrain);
  let { model, land } = scene;
  let filters, count, hasRecords, byId, locator, openSearch, workspace;
  const number = (n) => n.toLocaleString("zh-CN");
  const fieldsIn = (k) => data.fieldKeys.filter((f) => data.domains[f].parent === k).length;
  const compact = () => stage.clientWidth <= 700;
  const view = {
    ...world,
    active: -1,
    group: null,
    pin: null,
    preview: null,
    pinZoom: null,
    busy: false,
    fog: false,
    levels: [],
    contextOpacity: 0.13,
  };
  const hash = location.hash.slice(1);
  const create = () => createPainter(surface, land, model, sphereMath(), shader);
  let painter, nav, rotation;
  const selector = $("level-filter");
  let groups, ids, labels, card;
  let patch = 0,
    save = null,
    trail = [],
    tag = "",
    footprints = [],
    previousBoxes = "";
  const position = (i, zoom) => {
    const [lon, lat] = angles(land.anchors[i]);
    return { lon, lat, zoom };
  };
  // Ink, labels, the directory and search all refer to the same site indices.
  // Replacing this projection never runs the layout or changes the evidence.
  function display(entry) {
    view.filterId = stage.dataset.filter = entry.id;
    view.matches = entry.id === "map" ? null : entry.indices;
    // A handful of matches can be captioned directly, even at globe scale.
    view.sparse = !!view.matches && view.matches.size <= 16;
    stage.classList.toggle("sparse", view.sparse);
    // Home and re-opening a link must not show an empty hemisphere.
    world.lon = world.lat = 0;
    if (view.matches) {
      const point = land.anchors[nearest([0, 0, 1])];
      if (view.matches.size === 1 || point[2] < 0.65) [world.lon, world.lat] = angles(point);
    }
    stage.dataset.showing = entry.indices.size;
    groups = visibleGroups(scene.groups, view.matches);
    ids = Object.keys(groups).sort((a, b) => groups[b].articles.length - groups[a].articles.length);
    const projection = { ...scene, groups, matches: view.matches };
    labels = labelLayer($, projection, view, ctx.personal);
    card = sheets(projection, ctx, "hybrid", origin);
    selector.value = entry.id;
    $("filter-control").classList.toggle("filtered", !!view.matches);
    $("filter-label").textContent = !view.matches ? "认知筛选" : entry.label.split("（")[0];
    $("mine").querySelector("b").textContent = number(count + ctx.unplaced);
    $("mine").title =
      (view.matches ? "符合筛选 " + entry.indices.size + " 个，" : "") +
      "已定位 " +
      count +
      " 个，未定位 " +
      ctx.unplaced +
      " 个";
    tag = previousBoxes = "";
  }
  function nearest(front, visible = false) {
    let best = -1,
      distance = -Infinity;
    for (const i of view.matches) {
      const point = land.anchors[i];
      const score = product(front, point);
      if (score <= distance) continue;
      if (visible) {
        if (score < 0.22) continue;
        const x = view.cx + product(view.frame[0], point) * view.r;
        const y = view.cy - product(view.frame[1], point) * view.r;
        if (x < 0 || x > view.roomW || y < 0 || y > view.roomH) continue;
      }
      distance = score;
      best = i;
    }
    return best;
  }
  function focus(level) {
    const i = hit(0, 0, view.frame, land);
    if (!level || !view.matches || view.matches.has(i)) return i;
    return nearest(view.frame[2], true);
  }
  function rememberLocation() {
    if (!["http:", "https:"].includes(location.protocol)) return;
    const url = new URL(location.href);
    url.searchParams.delete("mode");
    url.searchParams.delete("size");
    if (view.matches) url.searchParams.set("level", view.filterId);
    else url.searchParams.delete("level");
    if (view.group && patch > 0) url.searchParams.set("part", String(patch));
    else url.searchParams.delete("part");
    url.hash = view.group ? "area-" + view.group : view.active >= 0 ? scene.items[view.active].id : "";
    history.replaceState(null, "", url);
  }
  function dimensions() {
    const w = (view.width = stage.clientWidth),
      h = (view.height = stage.clientHeight);
    const open = !panel.hidden,
      mobile = compact();
    const rw = (view.roomW = open && !mobile ? panel.offsetLeft : w);
    const rh = (view.roomH = open && mobile ? panel.offsetTop : h);
    const top = open ? 5 : mobile ? 75 : 16,
      bottom = open ? 6 : mobile ? 135 : 29;
    const left = open ? 12 : mobile ? 8 : Math.min(264, w * 0.21) + 20;
    const right = mobile ? 8 : 64;
    view.base = Math.max(55, Math.min((rw - left - right) * 0.484, (rh - top - bottom) * 0.466));
    view.cx = Math.round(left + (rw - left - right) * 0.5);
    view.cy = Math.round(top + (rh - top - bottom) * 0.5);
    $("camera").style.setProperty("--cx", view.cx + "px");
    $("camera").style.setProperty("--cy", view.cy + "px");
    stage.style.setProperty("--focus-x", view.cx + "px");
    stage.style.setProperty("--mapright", w - rw + "px");
    stage.style.setProperty("--mapbottom", h - rh + "px");
    labels.measure();
    tag = previousBoxes = "";
  }
  function identify(spot, x, y) {
    const tip = $("ink-hint");
    if (
      !spot ||
      (!spot.region && model.scale(view.zoom) === 0 && !view.group && !view.sparse) ||
      scene.items[spot.item]?.hidden
    ) {
      tip.hidden = true;
      return;
    }
    const t = scene.items[spot.item],
      k = spot.key;
    tip.hidden = false;
    tip.querySelector("b").textContent = spot.from
      ? model.title(spot.from) + " → " + model.title(spot.to)
      : model.title(k);
    const label = tip.querySelector("span");
    if (spot.region) {
      const g = groups[k];
      const depth = data.domains[k]?.depth ?? (data.palette[k]?.layer === "分支" ? 3 : 4);
      const n = g.articles.filter((i) => ctx.personal[scene.items[i].id]?.state === "lit").length;
      label.textContent = !g.articles.length
        ? depth === 0
          ? fieldsIn(k) + " 门学科 · 点击展开学科"
          : "学科位置 · 暂无个人记录"
        : (view.matches
            ? g.articles.length + " 个符合筛选 · "
            : n + " 已点亮 · " + (g.articles.length - n) + " 仅提及 · ") +
          "点击展开" +
          model.scales[depth + 1];
    } else
      label.textContent = t.slot
        ? "学科位置"
        : model.scale(view.zoom) < 3
          ? t.path.map(model.title).at(-1)
          : t.label;
    if (!spot.region && label.textContent === tip.querySelector("b").textContent)
      label.textContent = model.scale(view.zoom) < 3 ? t.label : t.title;
    tip.style.setProperty("--pigment", spot.color ?? model.colors[k]);
    tip.style.left = clamp(x + 14, 6, view.roomW - tip.offsetWidth - 6) + "px";
    tip.style.top = clamp(y + 15, 6, view.roomH - tip.offsetHeight - 6) + "px";
  }
  function legend(level) {
    const v = model.plate(view),
      id = focus(level),
      here = scene.items[id];
    const levelKeys = here?.plates[v] ?? [];
    const steps = $("scale-steps");
    $("scale-value").textContent = (view.zoom / model.stops[0]).toFixed(1) + "×";
    steps.style.setProperty(
      "--needle",
      ((model.position(view.zoom) + 0.5) * 100) / model.scales.length + "%",
    );
    const next = [level === 0 ? -1 : id, level, v, view.pin, compact()].join();
    if (next === tag) return;
    tag = next;
    const first = here?.plates[Math.min(level, model.detail)]?.[0];
    const title =
      !level || !here
        ? "知识版图"
        : level >= 5 || (level >= 3 && data.domains[first] && !here.slot)
          ? here.label
          : model.title(first);
    const path = (here?.path ?? [])
      .slice(0, level)
      .map(model.title)
      .filter((s) => s !== title);
    $("area").textContent = title;
    $("path").textContent =
      path.slice(-2).join("  /  ") ||
      (origin === "demo" || ctx.preview ? "合成示例" : hasRecords ? "个人地图" : "世界知识地图");
    let caption =
      number(data.fieldKeys.length) +
      " 门学科" +
      (count
        ? " · 已定位 " + number(count) + " 个知识点"
        : ctx.unplaced
          ? " · " + number(ctx.unplaced) + " 个知识点待定位"
          : " · 暂无个人记录");
    if (view.matches) caption = "符合筛选 " + number(view.matches.size) + " · 已定位 " + number(count);
    if (level && !here && view.matches) caption = "此处没有匹配，缩小或搜索查看";
    else if (level && here?.slot)
      caption = groups[here.path[1]]?.articles.length
        ? "学科位置 · 可查看跨学科记录"
        : "学科位置 · 暂无个人记录";
    else if (level >= 5 && here)
      caption = ctx.personal[here.id] ? levelLabel(ctx.personal[here.id]) : here.title;
    else if (level && groups[first]) caption = groups[first].articles.length + " 个相关词条";
    $("where").textContent = caption;
    $("scale-level").textContent = model.scales[here?.slot && level ? 1 : level];
    [...steps.children].forEach((b, i) => {
      b.setAttribute("aria-pressed", String(i === level));
      b.classList.toggle("passed", i < level);
    });
    const siblings =
      v < 3
        ? ids.filter(
            (k) => data.domains[k]?.depth === v && (!v || data.domains[k].parent === here?.path[v - 1]),
          )
        : [];
    const cols = compact() || view.height < 470 ? 4 : 6;
    let keys = [...new Set(v ? [...levelKeys, ...siblings] : siblings)]
      .filter((k) => !view.matches || groups[k] || k === "other")
      .slice(0, cols);
    if (view.pin && !keys.includes(view.pin)) keys = [view.pin, ...keys.slice(0, cols - 1)];
    $("key-title").textContent =
      (v >= 3 && !here?.slot ? "本地块归属" : v ? "同级分类" : view.matches ? "大领域" : "四大领域") +
      (view.matches
        ? " · 筛选 / 全部"
        : count
          ? demo
            ? " · 示例记录"
            : " · 个人记录"
          : v
            ? ""
            : " · 学科数");
    $("ink-reset").hidden = !view.pin;
    $("key-title").hidden = !!view.pin;
    key.innerHTML = keys
      .map((k) => {
        const g = groups[k];
        if (!g)
          return (
            '<button class="r-leftover" ' +
            (here && !here.slot ? 'data-term="' + here.id + '"' : "disabled") +
            ">" +
            dot(model.colors[k]) +
            esc(model.title(k)) +
            "</button>"
          );
        const ink = v ? model.ink(k, id, v) : model.colors[k];
        return (
          '<div data-k="' +
          esc(k) +
          '"><button class="r-solo" data-pin="' +
          esc(k) +
          '" aria-pressed="' +
          (k === view.pin) +
          '" aria-label="只看' +
          esc(g.name) +
          '的原有网点">' +
          dot(ink) +
          '</button><button class="r-list" data-group="' +
          esc(k) +
          '"><span>' +
          esc(g.name) +
          "</span><b>" +
          (view.matches
            ? "<strong>" + g.articles.length + "</strong> / " + scene.groups[k].articles.length
            : count
              ? g.articles.length
              : v
                ? ""
                : fieldsIn(k)) +
          "</b></button></div>"
        );
      })
      .join("");
    $("note").textContent = view.pin
      ? "再次点色标恢复全色"
      : view.matches
        ? "彩色为筛选结果。跨领域词条会分别计数。"
        : !level
          ? count
            ? "跨领域的知识点会在各自领域计数。"
            : "点地名展开学科，点图例查看目录。"
          : v >= 3 && levelKeys.includes("other")
            ? "灰点合并更多归属。"
            : "点色标看单色，点名称看成员。";
    previousBoxes = "";
  }
  function draw() {
    identify(null);
    const { cx, cy, zoom, lon, lat } = view;
    view.frame = pose(lon, lat);
    const radius = (view.r = view.base * zoom);
    const level = model.scale(zoom);
    stage.dataset.level = level;
    stage.classList.toggle("map-near", zoom > 1.19);
    stage.dataset.bearing = lon.toFixed(3);
    $("orbit").hidden = level !== 0 || view.active >= 0 || !!view.pin || view.matches?.size === 1;
    rotation?.();
    $("camera").style.setProperty("--diam", 2 * radius + "px");
    $("camera").style.setProperty("--extra", Math.min(64, radius * 0.12) + "px");
    $("camera").style.setProperty("--rim", clamp(4.6 - zoom * 3.8, 0, 1));
    $("plus").disabled = zoom >= model.stops.at(-1) - 0.0001;
    $("minus").disabled = zoom <= model.stops[0] + 0.0001;
    if (view.active < 0) legend(level);
    locator(view);
    const boxes = [level, cx, cy, tag, $("locator").hidden, stage.className].join();
    if (previousBoxes !== boxes) {
      previousBoxes = boxes;
      const rect = stage.getBoundingClientRect();
      footprints = ["place", "legend", "orbit", "locator", "tools"]
        .map($)
        .filter((el) => el.offsetWidth)
        .map((el) => {
          const b = el.getBoundingClientRect();
          return {
            x: b.left - rect.left + b.width / 2,
            y: b.top - rect.top + b.height / 2,
            a: b.width / 2,
            b: b.height / 2,
          };
        });
    }
    painter.render(view, labels.draw(level, footprints));
  }
  function unpin() {
    view.pin = view.pinZoom = view.preview = null;
    draw();
  }
  function pin(k) {
    hover = null;
    if (view.pin === k) return unpin();
    view.preview = null;
    view.pin = k;
    view.pinZoom = view.zoom;
    draw();
  }
  function close(restore = true) {
    if (view.active < 0) return;
    panel.hidden = true;
    card.pages.reset();
    panel.replaceChildren();
    view.active = -1;
    view.group = null;
    view.patchIds = null;
    stage.classList.remove("detail");
    view.pin = restore ? save?.pin : null;
    view.pinZoom = restore ? save?.pinZoom : null;
    view.preview = null;
    trail = [];
    dimensions();
    surface.focus({ preventScroll: true });
    if (restore && save) nav.fly(save.position);
    else draw();
    save = null;
    rememberLocation();
  }
  function open(i, key = null, part = 0, remember = true, move = true) {
    if (scene.items[i]?.slot && !key) key = scene.items[i].path[1];
    if (key) key = areaKey(key);
    const g = key ? groups[key] : null;
    if (!key && view.matches && !view.matches.has(i)) return;
    if ((key && !g) || (!g && !scene.items[i])) return;
    if (find.open) find.close();
    if (view.active < 0) save = { position: nav.current(), pin: view.pin, pinZoom: view.pinZoom };
    else if (remember) trail.push([view.active, view.group, patch]);
    view.group = key;
    view.active = g ? scene.items.length : i;
    view.pin = view.pinZoom = view.preview = null;
    patch = g ? clamp(Math.trunc(part), 0, g.patches.length - 1) : 0;
    view.patchIds = g ? new Set(g.patches[patch].ids) : null;
    stage.classList.add("detail");
    panel.hidden = false;
    card.pages.reset();
    panel.innerHTML = g ? card.region(key, patch) : card.entry(i);
    panel.querySelector("[data-back]").hidden = !trail.length;
    panel.scrollTop = 0;
    if (move) $("close-panel").focus({ preventScroll: true });
    dimensions();
    draw();
    const p = g?.patches[patch];
    const fit = 17 * data.density;
    const z = !g
      ? model.stops[5]
      : !g.articles.length
        ? data.domains[key].depth
          ? 2.5
          : 1.32
        : clamp(fit / Math.sqrt(p.ids.length), 1.02, model.stops[5]);
    if (move) nav.fly(position(p?.i ?? i, z), 500);
    rememberLocation();
  }
  function dive(key, i) {
    const region = groups[key];
    if (!region) return;
    const d = data.domains[key]?.depth ?? (data.palette[key]?.layer === "分支" ? 3 : 4);
    const center =
      region.members.includes(i) && (!d || !scene.items[i].slot)
        ? i
        : d && scene.items[region.patches[0].i].slot
          ? region.articles[0]
          : region.patches[0].i;
    if (center == null || !model.stops[d + 1]) return;
    if (view.active >= 0) close(false);
    view.pin = view.pinZoom = view.preview = null;
    nav.fly(position(center, model.stops[d + 1]));
  }
  async function request(id) {
    if (origin !== "personal" || !byId.has(id)) return;
    try {
      const service = await fetch("/api/agent", { cache: "no-store" });
      if (!service.ok) throw Error();
      const { project, dataDir } = await service.json();
      const task =
        "请在本机 " +
        JSON.stringify(project) +
        " 读取 dist/plugins/knowledge-fog/SKILL.md。将 FOG_DATA_DIR 设为 " +
        JSON.stringify(dataDir) +
        "，用 ./fog relations --concept " +
        id +
        " 离线更新这个词条的归属与其他联系。保留仍成立的关系，先预检再提交完整版本并回查。不要读取任何会话或更改个人等级。";
      try {
        await navigator.clipboard.writeText(task);
        notify("已复制请求，含本机路径。交给本机 Codex 后刷新查看。");
      } catch {
        window.prompt("请复制这段本机请求", task);
      }
    } catch {
      notify("暂时无法读取项目位置，请确认本机服务正在运行。");
    }
  }
  function applyFilter(key) {
    const entry = filters.get(key);
    if (!entry?.indices.size || view.filterId === key) return;
    const saved = save?.position ?? nav.current();
    nav.stop();
    if (view.active >= 0) {
      close(false);
      if (!find.open) selector.focus({ preventScroll: true });
    }
    Object.assign(view, saved);
    hover = view.preview = view.pin = view.pinZoom = null;
    display(entry);
    rememberLocation();
    draw();
    // A rare grade may only occur on the far hemisphere. Turn to an actual
    // result if the current view is empty, retaining the same magnification.
    if (view.matches) {
      const j = nearest(view.frame[2]);
      const reach = Math.min(0.8, (Math.min(view.roomH, view.roomW) * 0.4) / view.r);
      if (view.matches.size === 1 || product(view.frame[2], land.anchors[j]) < Math.sqrt(1 - reach ** 2))
        nav.fly(position(j, view.zoom));
    }
  }
  function installScene(level) {
    if (origin === "personal") void rememberPersonal(scene);
    filters = readingFilters(scene.items, ctx.personal);
    count = filters.get("map").indices.size;
    hasRecords = count > 0 || ctx.unplaced > 0;
    stage.dataset.articles = stage.dataset.personal = count;
    stage.dataset.fields = data.fieldKeys.length;
    byId = new Map(scene.items.flatMap((t, i) => (t.slot ? [] : [[t.id, i]])));
    const pickInks = model.focusInks;
    model.focusInks = (k) => (view.group ? null : pickInks(k));
    view.scene = model.full;
    painter?.dispose();
    painter = create();
    locator = globeLocator($("locator"), land, model, sphereMath());
    nav?.setScene(scene);
    openSearch = finder({
      $,
      scene,
      ctx,
      filters,
      applyFilter,
      current: () => ({ id: view.filterId, ids, card }),
    });
    const initial = filters.get(level);
    display(initial?.indices.size ? initial : filters.get("map"));
    if (initial && !initial.indices.size && initial.id !== "map") notify("该筛选暂无匹配，已恢复全图。");
    $("mine").hidden = !origin && !hasRecords;
    $("mine").querySelector("b").hidden = !hasRecords;
    $("scale-steps").innerHTML = model.scales
      .map((s, i) => '<button title="' + s + '" data-step="' + i + '" aria-label="跳至' + s + '层"></button>')
      .join("");
  }
  // A legacy collection level is a historical scope filter, not a map filter.
  installScene(listLink ? null : params.get("level"));
  Object.assign(view, world);
  $("rim").innerHTML =
    '<circle cx="500" cy="500" r="496" opacity=".22"/>' +
    Array.from(
      { length: 144 },
      (_, i) =>
        '<path d="M500 4v' +
        (i % 12 === 0 ? 18 : i % 4 === 0 ? 9 : 5) +
        '" opacity=".54" transform="rotate(' +
        i * 2.5 +
        ' 500 500)"/>',
    ).join("");
  nav = bindControls({
    $,
    geo: sphereMath(),
    view,
    render: draw,
    land,
    poses: { world },
    model,
    enter: (i, key) => {
      if (view.matches && !view.matches.has(i)) return;
      const t = scene.items[i];
      const z = model.scale(view.zoom);
      if (!key && !view.sparse && z < 3 && view.active < 0 && t) key = t.path[z];
      if (key && view.active < 0 && z < 5 && (groups[key]?.articles.length || data.domains[key]?.depth === 0))
        return dive(key, i);
      if (key)
        return open(
          -1,
          key,
          groups[key].patches.findIndex((p) => p.ids.includes(i)),
        );
      if (i >= 0) open(i);
    },
    exitDemo: () => {},
    unpin,
    closePanel: close,
    openSearch: () => openSearch(),
    pick: (x, y) => painter.pick(x, y),
    identify,
    reduced: () => matchMedia("(prefers-reduced-motion:reduce)").matches,
  });
  $("camera").addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch" || e.buttons || view.busy || view.active >= 0) return;
    const name = e.target.closest(".name[data-topic]");
    if (!name) return;
    const box = stage.getBoundingClientRect();
    identify(
      { region: true, key: name.dataset.topic, item: Number(name.dataset.i) },
      e.clientX - box.left,
      e.clientY - box.top,
    );
  });
  $("search").onclick = () => openSearch();
  function showGuide() {
    $("guide").innerHTML = guide(ctx, data, origin);
    $("guide").showModal();
  }
  function index() {
    return {
      fields: data.fieldKeys.map((id) => ({ id, name: model.title(id) })),
      places: new Map(
        [...byId].map(([id, i]) => {
          const t = scene.items[i];
          return [id, { fields: t.fields, color: model.colors[t.path[0]] }];
        }),
      ),
      lit: filters.get("lit").indices.size,
      pending: ctx.unplaced,
      visible: view.matches && new Set([...view.matches].map((i) => scene.items[i].id)),
    };
  }
  // Read and fit before swapping anything. Keep one canvas and restore the
  // selected concept by stable ID even if its site index has changed.
  let generation = 0;
  async function refresh() {
    const ticket = ++generation;
    const next = await readMap(ctx.etag);
    if (ticket !== generation) return;
    if (!next) return notify("已是最新地图");
    const nextData = projectContext(next);
    const fitted = await prepare(nextData, baseline.terrain);
    if (ticket !== generation) return;
    const previous = {
      id: scene.items[view.active]?.id,
      group: view.group,
      patch,
      save,
      scroll: panel.scrollTop,
    };
    const oldLevel = view.filterId;
    const previousView = nav.current();
    if (view.active >= 0) close(false);
    hover = view.preview = null;
    ctx = next;
    data = nextData;
    scene = fitted;
    ({ model, land } = scene);
    installScene(oldLevel);
    if (!model.colors[view.pin]) view.pin = view.pinZoom = null;
    const i = byId.get(previous.id);
    const survives = previous.group
      ? groups[previous.group]
      : i != null && (!view.matches || view.matches.has(i));
    const position = !survives && previous.save ? previous.save.position : previousView;
    Object.assign(view, position, { zoom: clamp(position.zoom, world.zoom, model.stops.at(-1)) });
    if (survives) {
      open(i ?? -1, previous.group, previous.patch, false, false);
      save = previous.save;
      panel.scrollTop = previous.scroll;
    }
    dimensions();
    draw();
    rememberLocation();
    notify("已更新 · " + count + " 个已定位，" + ctx.unplaced + " 个未定位");
  }
  function locate(id) {
    const i = byId.get(id);
    if (i == null) return notify("此记录尚未定位。");
    if (view.matches && !view.matches.has(i)) applyFilter("map");
    open(i);
  }
  if (origin)
    workspace = mountWorkspace($("workspace"), { index, locate, refresh, guide: showGuide, notify });
  $("mine").onclick = () => (workspace ? workspace.records() : openSearch("mine"));
  $("help").onclick = () => (workspace ? workspace.configure() : showGuide());
  $("brand").onclick = () => {
    if (view.matches) applyFilter("map");
    $("home").click();
  };
  function showCatalog() {
    if (count && view.matches) applyFilter("map");
    openSearch();
  }
  $("locator").onclick = () => nav.fly({ ...nav.current(), zoom: model.stops[2] });
  $("ink-reset").onclick = unpin;
  let hover = null;
  const preview = (e) => {
    if (e.pointerType === "touch" || view.pin || view.busy || view.active >= 0) return;
    const k = e.target.closest("[data-k]")?.dataset.k ?? null;
    if (k !== hover) {
      hover = k;
      view.preview = k;
      draw();
    }
  };
  key.onpointermove = preview;
  key.onfocusin = preview;
  key.onfocusout = key.onpointerleave = () => {
    hover = null;
    if (view.preview) {
      view.preview = null;
      draw();
    }
  };
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const d = b.dataset;
    if ("page" in d && panel.contains(b)) card.pages.turn(b);
    else if ("dismiss" in d) b.closest("dialog").close();
    else if ("evidence" in d && workspace && byId.get(d.evidence) === view.active)
      workspace.choose({ id: d.evidence, label: $("term").textContent });
    else if ("catalog" in d) {
      $("guide").close();
      showCatalog();
    } else if ("request" in d) void request(d.request);
    else if ("pin" in d) pin(d.pin);
    else if ("back" in d) {
      const prev = trail.pop();
      if (prev) open(...prev, false);
      else close();
    } else if ("close" in d) close();
    else if ("term" in d) open(byId.get(d.term));
    else if ("group" in d) open(-1, d.group, Number(d.part ?? 0));
    else if ("patch" in d) open(-1, view.group, +d.patch, false);
    else if ("dive" in d) dive(d.dive);
    else if ("overflow" in d) {
      const rest = $("r-rest");
      if (rest) {
        rest.scrollIntoView({ block: "nearest" });
        rest.classList.toggle("called");
      }
    }
  });
  for (const dialog of document.querySelectorAll("dialog"))
    dialog.addEventListener("click", (e) => {
      if (e.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (e.clientX < r.x || e.clientX > r.right || e.clientY < r.y || e.clientY > r.bottom) dialog.close();
    });
  new ResizeObserver(() => {
    dimensions();
    draw();
  }).observe(stage);
  surface.addEventListener("webglcontextlost", (e) => e.preventDefault());
  surface.addEventListener("webglcontextrestored", () => {
    painter.dispose();
    painter = create();
    dimensions();
    draw();
  });
  rotation = orbit($, view, { scale: (zoom) => model.scale(zoom) }, draw);
  dimensions();
  draw();
  $("loading").hidden = true;
  const aliases = { spline: "Q2083109", rag: "Q121362277", prompt: "Q108941486", nerf: "Q121362472" };
  function visit(key) {
    const wanted = Object.hasOwn(aliases, key) ? aliases[key] : key;
    if (byId.has(wanted)) {
      const i = byId.get(wanted);
      if (view.matches && !view.matches.has(i)) {
        notify("该词条不在当前筛选范围内。选择全图可查看。");
        rememberLocation();
      } else open(i);
    } else if (key === "ai" || key === "topics") dive("1702");
    else if (key === "graphics" || key === "modeling") dive("1704");
    else if (Object.hasOwn(groups, areaKey(key.replace(/^area-/, ""))))
      open(-1, areaKey(key.replace(/^area-/, "")), Number(params.get("part")) || 0);
    else if (key === "guide") showGuide();
    else if (key === "catalog") showCatalog();
    else if (key === "mine" && (workspace || hasRecords)) $("mine").click();
    else if (isAtlasId(key)) notify("当前词条尚未定位，请从搜索查看已有词条。");
  }
  // Bookmarks from the collection and footprints UI resolve to this same globe.
  if (workspace && (listLink || oldNode || oldPanel || hash === "mine")) {
    const url = new URL(location.href);
    for (const k of [
      "tab",
      "panel",
      "region",
      "node",
      "due",
      "offset",
      "filter",
      "from",
      "to",
      "fringe",
      "mentions",
    ])
      url.searchParams.delete(k);
    if (listLink || !filters.has(url.searchParams.get("level"))) url.searchParams.delete("level");
    url.hash = "";
    history.replaceState(null, "", url);
    if (listLink || (oldNode && !byId.has(oldNode))) workspace.records(params);
    else if (oldNode) locate(oldNode);
    else visit(oldPanel === "legend" ? "guide" : oldPanel === "catalog" ? "catalog" : hash);
  } else visit(hash);
  // Internal navigation uses replaceState. An incoming personal-list link
  // can follow additions or corrections made in a different tab.
  addEventListener("hashchange", () => {
    workspace?.clear();
    const key = location.hash.slice(1);
    if (origin === "personal" && (key === "mine" || (isAtlasId(key) && !byId.has(key)))) location.reload();
    else visit(key);
  });
}
start().catch((e) => {
  $("loading").hidden = true;
  console.error(e);
  status.textContent =
    "地图载入失败。" + (origin ? "请检查本机服务，重试或打开公开样本。" : "请重新打开离线文件。");
  status.hidden = false;
});
