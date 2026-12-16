// No personal data, model key, external browser destinations or production server.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, readFile } from "node:fs/promises";
import { observed } from "./observed.mjs";
import { publicRelations, relationMap } from "../../src/taxonomy/index.ts";
import { world } from "../relations/world.mjs";
import { assemble, ground } from "../relations/graph.mjs";
import { drawing } from "../src/continuity.mjs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { assets, createApp } from "../../src/app.ts";
import { openStore } from "../../src/store/index.ts";
import { createServer } from "../../src/server.ts";
import { concept, evidence } from "../../test/helpers.ts";

const db = openStore(":memory:");
await db.upsertConcept({
  ...concept("Q825377", "1803"),
  zhLabel: "关键路径法",
  enTitle: "Critical path method",
});
await db.insertUnlock({
  ...evidence("Q825377"),
  quote: "不可传给关系图的私人示例文本",
  learning: { scope: "项目排程", level: "mentioned" },
});
const app = createApp({ store: db });
await app.assignRelations("Q825377", {
  id: "Q825377",
  version: 0,
  claims: [
    { topic: "subfield-1803", kind: "field", strength: 3, reason: "直接的运筹学归属" },
    { topic: "software", kind: "use", strength: 2, reason: "合成的待核对应用", disputed: true },
  ],
});
const service = createServer(() => app);
const http = service.server.listen(0, "127.0.0.1");
await once(http, "listening");
const base = "http://127.0.0.1:" + http.address().port,
  map = base + "/relations.html";
// Multi-membership and deep-link fixtures remain available in this isolated
// browser run. Never publish their sample terms as a default user map.
const fixture = base + "/test-collection";
const single = base + "/test-bezier";
const template = await readFile(assets.relations, "utf8");
function documentFor(ctx) {
  const data = world(ctx);
  const terrain = drawing(assemble(data, ground(data, 24000), 2));
  const payload = JSON.stringify({ ...ctx, terrain }).replaceAll("<", "\\u003c");
  return template.replace(/(id="graph-data">)[\s\S]*?(<\/script>)/, (_, start, end) => start + payload + end);
}
const mounted = documentFor(observed());
const onlyCurve = documentFor(
  relationMap({
    graph: publicRelations(),
    pending: [],
    history: {},
    unplaced: 0,
    personal: { Q214728: { state: "lit", level: "understood" } },
  }),
);
const issues = [];
const out = join(assets.root, "output/relations/qa");
await mkdir(out, { recursive: true });
const pause = (p) =>
  p.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
async function screen(browser, width, height) {
  const p = await browser.newPage({ viewport: { width, height }, locale: "zh-CN", reducedMotion: "reduce" });
  p.setDefaultTimeout(17500);
  p.on("pageerror", (e) => issues.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error") issues.push(m.text().slice(0, 240));
  });
  await p.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.origin === base && u.pathname.startsWith("/test-"))
      return r.fulfill({
        body: u.pathname === "/test-bezier" ? onlyCurve : mounted,
        contentType: "text/html; charset=utf-8",
      });
    if (u.origin === base || ["file:", "data:", "blob:"].includes(u.protocol)) return r.continue();
    issues.push("Unexpected request " + u.hostname);
    return r.abort();
  });
  return p;
}
async function shot(p, id) {
  await pause(p);
  const errors = await p.evaluate(() => {
    const failures = [];
    const rect = (selector) => document.querySelector(selector)?.getBoundingClientRect();
    for (const el of document.querySelectorAll(
      "header,body,#stage,#panel,dialog[open],#evidence-body,.r-section,.tabs,.tools",
    )) {
      if (el.scrollWidth > el.clientWidth + 3)
        failures.push("overflow " + (el.id || el.tagName + " " + el.className));
    }
    const controls = ["#legend", "#orbit", "#tools", "#place", "#panel", "#locator"]
      .map(rect)
      .filter((r) => r?.width);
    for (const [i, a] of controls.entries()) {
      if (a.x < -0.5 || a.y < -0.5 || a.right > innerWidth + 0.5 || a.bottom > innerHeight + 0.5)
        failures.push("outside " + JSON.stringify(a));
      for (const b of controls.slice(i + 1))
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)
          failures.push("collision " + JSON.stringify([a, b]));
    }
    return failures;
  });
  const image = await p.screenshot({ path: join(out, id + ".png") });
  assert.deepEqual(errors, [], id);
  return image;
}
async function checkCanvas(p, id) {
  const screenshot = await shot(p, id);
  // A compositing regression on phones cleared exactly the mirrored rectangle
  // of an opaque scrolling sheet. A canvas readback alone missed that bug.
  const count = await p.evaluate(async (text) => {
    const pic = new Image();
    pic.src = "data:image/png;base64," + text;
    await pic.decode();
    const canvas = document.createElement("canvas");
    canvas.width = pic.width;
    canvas.height = pic.height;
    const c = canvas.getContext("2d");
    c.drawImage(pic, 0, 0);
    const pixels = c.getImageData(48, 151, 246, 188).data;
    let found = 0;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 1] - pixels[i] > 18) found++;
    return found;
  }, screenshot.toString("base64"));
  assert.ok(count > 1000, "mobile ink missing " + count);
}
const title = (p) => p.locator("#term").innerText();
const locate = async (p, url) => {
  await p.goto(url);
  await p.locator("#sphere[data-backend]").waitFor();
  await pause(p);
};
async function motion(browser) {
  const p = await screen(browser, 1220, 830);
  await p.emulateMedia({ reducedMotion: "no-preference" });
  await locate(p, map);
  const state = (expected) =>
    p.waitForFunction((s) => document.querySelector("#stage").dataset.spin === s, expected);
  const bearing = () => p.locator("#stage").getAttribute("data-bearing");
  const still = async (reason) => {
    await state(reason);
    const before = await bearing();
    await p.waitForTimeout(410);
    assert.equal(await bearing(), before, "应静止 " + reason);
  };
  const moving = async () => {
    await state("running");
    const before = await bearing();
    await p.waitForFunction(
      (b) => Math.abs(+document.querySelector("#stage").dataset.bearing - b) > 0.2,
      Number(before),
    );
  };
  await p.mouse.move(685, 423);
  await moving();
  await p.locator("#names [data-topic=d3]").hover();
  await still("reading");
  assert.match(await p.locator("#ink-hint").innerText(), /点击展开学科/);
  await p.mouse.move(678, 465);
  await moving();
  await p.locator("#pause").click();
  await still("paused");
  await p.locator("#pause").click();
  await moving();
  await p.locator("[data-pin=d3]").click();
  await still("locked");
  await p.mouse.move(515, 251);
  await still("locked");
  await p.keyboard.press("Escape");
  await moving();
  await p.locator("#search").click();
  await still("locked");
  await p.keyboard.press("Escape");
  await moving();
  await p.mouse.move(680, 451);
  await p.mouse.down();
  await p.mouse.move(750, 437, { steps: 4 });
  await p.mouse.up();
  await still("idle");
  await moving();
  await p.mouse.wheel(0, -100);
  await p.waitForFunction(() => document.querySelector("#camera").style.getPropertyValue("--diam") !== "");
  await p.waitForTimeout(350);
  await p.mouse.wheel(0, -100);
  await still("zoom");
  await p.locator("#home").click();
  await moving();
  await p.emulateMedia({ reducedMotion: "reduce" });
  await still("paused");
  await p.close();
  console.log("通过空闲自转、悬停、拖动、滚轮、锁色、搜索、手动暂停与减少动态效果");
}
try {
  const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
  try {
    const p = await screen(browser, 1320, 845);
    await locate(p, map);
    await shot(p, "world");
    assert.equal(await p.locator("#sphere").getAttribute("data-backend"), "WebGL 2");
    assert.equal(await p.locator("#stage").getAttribute("data-articles"), "0");
    assert.equal(await p.locator("#stage").getAttribute("data-fields"), "26");
    assert.equal(await p.locator("#mine").isVisible(), false);
    assert.equal(await p.locator("#filter-control").isVisible(), false);
    assert.equal(await p.locator("#places,#flip,#grow,#modes,[data-mode]").count(), 0);
    assert.equal(await p.locator("#scale-steps button").count(), 2);
    assert.deepEqual(
      (await p.locator(".name:visible .name-text").allInnerTexts()).sort(),
      ["生命科学", "社会科学", "物质科学", "健康科学"].sort(),
    );
    await p.locator("#names [data-topic=d3]").click();
    await pause(p);
    assert.equal(await p.locator("#stage").getAttribute("data-level"), "1");
    await shot(p, "fields");
    await p.locator("#key [data-group=f17]").click();
    assert.equal(await title(p), "计算机科学");
    assert.equal(await p.locator("#panel [data-term],#panel [data-dive]").count(), 0);
    assert.equal(await p.locator('#panel [data-group="1702"]').count(), 0);
    await p.keyboard.press("Escape");
    await p.locator("#help").click();
    await shot(p, "guide");
    await p.locator("[data-catalog]").click();
    assert.equal(await p.locator("#results [data-term]").count(), 0);
    assert.equal(await p.locator("#results [data-group]").count(), 26);
    assert.equal(await p.locator("#results h3").count(), 4);
    await shot(p, "field-directory");
    for (const value of ["贝塞尔曲线", "B 样条", "人工智能", "Q214728", "热力学", "光学"]) {
      await p.locator("#query").fill(value);
      assert.equal(await p.locator("#results button").count(), 0, value);
    }
    for (const [q, k] of [
      ["物理", "f31"],
      ["Psychology", "f32"],
      ["数学", "f26"],
      ["化学", "f16"],
    ]) {
      await p.locator("#query").fill(q);
      assert.equal(await p.locator('#results [data-group="' + k + '"]').count(), 1, q);
    }
    await p.locator("#find [data-dismiss]").click();
    await locate(p, single + "#Q214728");
    assert.match(await title(p), /贝塞尔曲线/);
    assert.equal(await p.locator("#stage").getAttribute("data-articles"), "1");
    assert.match(await p.locator("#panel").innerText(), /L2 理解.*离线快照不含对话原文/);
    assert.equal(await p.locator("[data-evidence]").count(), 0);
    assert.doesNotMatch(await p.locator("#panel").innerText(), /公共词条/);
    await p.keyboard.press("Escape");
    await p.locator("#search").click();
    await p.locator("#query").fill("B 样条");
    assert.equal(await p.locator("#results [data-term]").count(), 0);
    await p.locator("#query").fill("Bezier curve");
    assert.equal(await p.locator("#results [data-term=Q214728]").count(), 1);
    await p.locator("#find [data-dismiss]").click();
    await locate(p, fixture + "#area-f17");
    assert.equal(await p.locator("#scale-steps button").count(), 7);
    assert.equal(await title(p), "计算机科学");
    await p.locator('#panel [data-group="1702"]').first().click();
    assert.equal(await title(p), "人工智能");
    await p.locator('[data-dive="1702"]').click();
    await pause(p);
    assert.equal(await p.locator("#stage").getAttribute("data-level"), "3");
    await p.locator('[data-step="2"]').click();
    await pause(p);
    await p.locator('#names [data-topic="1702"]').hover();
    assert.match(await p.locator("#ink-hint").innerText(), /人工智能.*点击展开分支/s);
    await shot(p, "ai-hover");
    await p.locator("#home").click();
    await pause(p);
    await locate(p, fixture + "?mode=wiki&size=32#area-math");
    assert.match(await title(p), /数学/);
    assert.ok((await p.locator(".r-match").count()) > 0);
    await shot(p, "math");
    await p.locator(".r-match:has([data-term=Q2083109]) > summary").first().click();
    await p.locator(".r-match[open] [data-term=Q2083109]").first().click();
    await pause(p);
    assert.equal(await title(p), "B 样条");
    assert.equal(await p.locator("#panel .r-statement").count(), 7);
    assert.ok((await p.locator("#names").innerText()).includes("B 样条"));
    await p.locator("#panel .r-proof summary").first().click();
    assert.match(
      await p.locator("#panel .r-proof[open] a").first().getAttribute("href"),
      /w\/index.php\?oldid=\d+/,
    );
    assert.equal(await p.locator('#panel .r-proof[open] a[href^="https://web.mit.edu/"]').count(), 1);
    await shot(p, "spline");
    await p.locator("#plus").click();
    await pause(p);
    assert.equal(await title(p), "B 样条");
    await p.locator("[data-back]").click();
    assert.match(await title(p), /数学/);
    await p.locator("#home").click();
    await pause(p);
    await p.locator("[data-pin=d3]").click();
    assert.equal(await p.locator("[data-pin=d3]").getAttribute("aria-pressed"), "true");
    await p.keyboard.press("Escape");
    await p.keyboard.press("/");
    await p.locator("#query").fill("多项式");
    await p.locator("#query").press("Enter");
    await pause(p);
    assert.equal(await title(p), "多项式");
    assert.equal(await p.locator("#stage").getAttribute("data-articles"), "861");
    await p.keyboard.press("Escape");
    await p.locator("#mine").click();
    const listed = new Set();
    for (let step = 0; step < 11; step++) {
      const ids = await p
        .locator("#results [data-term]")
        .evaluateAll((rows) => rows.map((row) => row.dataset.term));
      assert.ok(ids.length <= 80);
      ids.forEach((id) => listed.add(id));
      if (step < 10) await p.getByRole("button", { name: "下一页", exact: true }).click();
    }
    assert.equal(listed.size, 861);
    await p.getByRole("button", { name: "上一页", exact: true }).click();
    await p.locator("#catalog-field").selectOption("f17");
    await p.locator("#query").fill("Q121362277");
    assert.equal(await p.locator("#results [data-term=Q121362277]").count(), 1);
    await p.locator("#find [data-dismiss]").click();
    for (let i = 0; i < 7; i++) {
      await p.locator('[data-step="' + i + '"]').click();
      await pause(p);
      assert.equal(await p.locator("#stage").getAttribute("data-level"), String(i));
      await shot(p, "layer-" + i);
    }
    await locate(p, fixture + "#Q7600677");
    await p.locator("#panel .r-members summary").click();
    const member = p.locator("#panel .r-members [data-term]").first();
    const memberId = await member.getAttribute("data-term");
    await member.click();
    assert.equal(new URL(p.url()).hash, "#" + memberId);
    await p.locator("[data-back]").click();
    assert.equal(await title(p), "计算机图形学");
    const requests = [];
    p.on("request", (req) => {
      const path = new URL(req.url()).pathname;
      if (path.includes("/concepts/")) requests.push(req.method() + " " + path);
    });
    await locate(p, map + "?source=personal#Q825377");
    assert.equal(await title(p), "关键路径法");
    assert.match(await p.locator("#panel").innerText(), /有争议/);
    const body = await p.evaluate(async () => JSON.stringify(await (await fetch("/api/relations")).json()));
    assert.ok(!body.includes("私人示例文本"));
    await shot(p, "private-synthetic");
    assert.deepEqual(requests, []);
    assert.equal(await p.locator('a[href*="tab=collection"]').count(), 0);
    const trigger = p.locator("#panel [data-evidence]");
    const modal = p.locator("#evidence");
    const place = () =>
      p.evaluate(() => [
        location.href,
        document.querySelector("#term").textContent,
        document.querySelector("#level-filter").value,
        document.querySelector("#scale-value").textContent,
        document.querySelector("#panel").scrollTop,
      ]);
    await trigger.focus();
    const initialPlace = await place();
    await trigger.press("Enter");
    await modal.getByText("不可传给关系图的私人示例文本", { exact: true }).waitFor();
    assert.deepEqual(requests, ["GET /api/concepts/Q825377"]);
    assert.equal(await modal.locator(".scope-line button").count(), 1);
    assert.match(await modal.innerText(), /对应错了/);
    assert.match(await modal.innerText(), /地图依据/);
    await p.keyboard.press("Escape");
    await modal.locator("blockquote").waitFor({ state: "detached" });
    assert.equal(await trigger.evaluate((b) => b === document.activeElement), true);
    assert.deepEqual(await place(), initialPlace);
    assert.ok(!(await p.content()).includes("不可传给关系图的私人示例文本"));
    await p.route("**/api/concepts/Q825377", (route) => route.fulfill({ json: {} }), { times: 1 });
    await trigger.click();
    await modal.getByRole("button", { name: "重试" }).click();
    await modal.locator("blockquote").waitFor();
    await p.mouse.click(5, 5);
    await modal.waitFor({ state: "hidden" });
    assert.deepEqual(await place(), initialPlace);
    assert.deepEqual(requests, Array(3).fill("GET /api/concepts/Q825377"));
    const drawing = () => p.evaluate(() => localStorage.getItem("knowledge-fog:terrain:1"));
    const initial = await drawing();
    assert.ok(initial && !initial.includes("关键路径法") && !initial.includes("私人示例文本"));
    const quote = "提交前显示按钮，审核通过后只读，用审核状态决定视图。";
    const candidate = {
      basis: "principle",
      termEn: "State-driven UI",
      termZh: null,
      wikiTitleGuess: "State-driven UI",
      speaker: "user",
      turnUuid: "u",
      quote,
      confidence: "high",
      subfieldId: null,
      why: "审核状态决定界面当前可用的操作。",
      difference: null,
      learning: { scope: "按状态更新界面", level: "understood", reason: "解释两种状态下的操作差异。" },
    };
    const result = await app.runIngest({
      agent: {
        conversation: {
          sourceId: "host",
          sessionId: "ui",
          project: null,
          turns: [{ role: "user", uuid: "u", text: quote, at: "" }],
        },
        candidates: [candidate],
      },
    });
    assert.deepEqual(result.newlyLit, ["K1"]);
    await p.evaluate(() => {
      location.hash = "K1";
    });
    await p.locator("#term").filter({ hasText: "状态驱动界面" }).waitFor();
    const grown = await drawing();
    assert.ok(!grown.includes(quote) && !grown.includes("状态驱动界面"));
    const old = JSON.parse(initial),
      next = JSON.parse(grown);
    // The first record in another field replaces the empty field position.
    assert.equal(next.anchors.length, 26);
    assert.equal(old.anchors.length, 26);
    for (const [i, k] of old.slots.entries()) {
      const j = next.slots.indexOf(k);
      if (j >= 0) assert.deepEqual(next.sites[j].slice(0, 3), old.sites[i].slice(0, 3));
    }
    assert.equal(await p.locator('#panel a[href^="https://react.dev/"]').count(), 1);
    await trigger.click();
    await modal.getByText(quote, { exact: true }).waitFor();
    assert.equal(requests.at(-1), "GET /api/concepts/K1");
    assert.equal(await p.locator('a[href^="https://react.dev/"]').count(), 1);
    await modal.getByRole("button", { name: "关闭证据" }).click();
    await modal.waitFor({ state: "hidden" });
    assert.equal(await title(p), "状态驱动界面");
    // A slow local read must never replace the next concept's evidence.
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    await p.route(
      "**/api/concepts/K1",
      async (route) => {
        await gate;
        await route.fulfill({ json: { concept: { id: "K1" }, unlocks: [], summaries: [] } });
      },
      { times: 1 },
    );
    await Promise.all([p.waitForRequest("**/api/concepts/K1"), trigger.click()]);
    await modal.getByRole("status").waitFor();
    await p.keyboard.press("Escape");
    await p.evaluate(() => {
      location.hash = "Q825377";
    });
    await p.locator('[data-evidence="Q825377"]').click();
    await modal.locator("blockquote").waitFor();
    release();
    await pause(p);
    assert.match(await modal.innerText(), /不可传给关系图的私人示例文本/);
    await p.keyboard.press("Escape");
    await p.evaluate(() => {
      location.hash = "K1";
    });
    await p.locator('[data-evidence="K1"]').waitFor();
    assert.equal(await drawing(), grown);
    await p.locator("#level-filter").selectOption("l2");
    await pause(p);
    assert.equal(await p.locator("#panel").isVisible(), false);
    assert.equal(await p.locator("#stage").getAttribute("data-showing"), "1");
    assert.equal(new URL(p.url()).searchParams.get("level"), "l2");
    await p.reload();
    await p.locator("#names .name-text").filter({ hasText: "状态驱动界面" }).waitFor();
    assert.equal(await p.locator("#level-filter").inputValue(), "l2");
    const emptyGrade = p.locator("#level-filter option[value=l6]");
    assert.match(await emptyGrade.textContent(), /L6 创造 · 0/);
    assert.equal(await emptyGrade.evaluate((o) => o.disabled), true);
    await p.locator("#mine").click();
    await p.locator("#records [data-record=K1]").waitFor();
    assert.equal(await p.locator("#records [data-record]").count(), 1);
    assert.equal(await p.locator("#records select").first().inputValue(), "visible");
    await p.keyboard.press("Escape");
    await p.locator("#level-filter").selectOption("map");
    assert.equal(await drawing(), grown);
    await locate(p, map + "?source=personal&mode=wiki#K1");
    assert.equal(await drawing(), grown);
    await p.evaluate(() => localStorage.setItem("knowledge-fog:terrain:1", "broken"));
    await p.reload();
    await p.locator("#sphere[data-backend]").waitFor();
    assert.equal(await title(p), "状态驱动界面");
    assert.equal(JSON.parse(await drawing()).anchors.length, next.anchors.length);
    // A first import may leave only unresolved observations. Their text
    // belongs in the evidence view, never in the relation graph.
    for (const row of await db.activeUnlocks()) await app.reject(row.id);
    await db.upsertConcept({ ...concept("local:pending"), enTitle: null, zhLabel: "示例待核术语" });
    await db.insertUnlock(evidence("local:pending", "pending-only"));
    const pending = await app.relationView();
    assert.equal(Object.keys(pending.personal).length, 0);
    assert.equal(pending.unplaced, 1);
    assert.ok(!JSON.stringify(pending).includes("示例待核术语"));
    await locate(p, map + "?source=personal#mine");
    await p.locator("#records[open]").waitFor();
    assert.equal(await p.locator("#filter-control").isVisible(), false);
    assert.equal(await p.locator("#scale-steps button").count(), 2);
    assert.equal(await p.locator("#stage").getAttribute("data-articles"), "0");
    assert.equal(await p.locator("#stage").getAttribute("data-fields"), "26");
    const pendingUrl = p.url();
    await p.locator("#records .sheet-caption button").click();
    const unplaced = p.locator("#records .record-read");
    await unplaced.getByText("尚未对齐公开词条").waitFor();
    assert.match(await unplaced.innerText(), /示例待核术语/);
    await unplaced.click();
    await modal.locator("blockquote").waitFor();
    assert.match(await modal.innerText(), /未定位/);
    assert.doesNotMatch(await modal.innerText(), /地图依据/);
    await p.keyboard.press("Escape");
    await modal.waitFor({ state: "detached" });
    assert.equal(await unplaced.isVisible(), true);
    await p.keyboard.press("Escape");
    await unplaced.waitFor({ state: "detached" });
    assert.equal(p.url(), pendingUrl);
    assert.equal(await p.locator("#stage").getAttribute("data-articles"), "0");
    await p.close();
    await motion(browser);
    for (const [w, h] of [
      [765, 665],
      [390, 844],
      [320, 568],
    ]) {
      const m = await screen(browser, w, h);
      await locate(m, pathToFileURL(assets.relations).href);
      await shot(m, w + "-overview");
      await m.locator("#search").click();
      assert.equal(await m.locator("#results [data-group]").count(), 26);
      await shot(m, w + "-field-directory");
      await locate(m, fixture + "#rag");
      await pause(m);
      assert.equal(await title(m), "检索增强生成");
      assert.match(await m.locator("#panel").innerText(), /与提示工程的交集/);
      if (w === 390) await checkCanvas(m, "phone");
      else await shot(m, w + "-rag");
      await m.keyboard.press("Escape");
      await locate(m, fixture + "#spline");
      await pause(m);
      await shot(m, w + "-spline");
      await locate(m, base + "/?demo=1");
      await shot(m, w + "-home");
      assert.equal(await m.locator(".tabs").count(), 0);
      await m.locator("#mine").click();
      await m.locator("#records .sheet-caption button").click();
      await m.locator('#records [data-record="local:wall-signal"] .record-read').click();
      await m.locator("#evidence blockquote").first().waitFor();
      assert.match(await m.locator("#evidence").innerText(), /未定位/);
      assert.equal(await m.locator("#evidence a").count(), 0);
      await m.keyboard.press("Escape");
      await m.locator("#evidence").waitFor({ state: "detached" });
      await m.locator("#records .sheet-caption button").click();
      await m.locator('#records [data-record="Q825377"]').waitFor();
      assert.equal(await m.locator("#records input").inputValue(), "");
      await shot(m, w + "-mine");
      await m.keyboard.press("Escape");
      await m.locator("#search").click();
      let counted = 0;
      for (const subset of ["lit", "mentioned"]) {
        await m.locator("#find-filter").selectOption(subset);
        assert.equal(await m.locator("#level-filter").inputValue(), subset);
        const total = Number((await m.locator("#find-filter option:checked").innerText()).match(/\d+$/)[0]);
        assert.equal(await m.locator("#results [data-term]").count(), total);
        assert.equal(await m.locator("#stage").getAttribute("data-showing"), String(total));
        counted += total;
      }
      assert.equal(counted, 52);
      await m.locator("#find-filter").selectOption("personal");
      await m.locator("#query").fill("RAG");
      await m.locator("#results [data-term=Q121362277]").click();
      assert.equal(await title(m), "检索增强生成");
      await m.locator("[data-evidence]").click();
      await m.locator("#evidence blockquote").first().waitFor();
      assert.equal(await m.locator("#evidence footer a").count(), 0);
      assert.match(await m.locator("#evidence").innerText(), /本人表现未知/);
      assert.equal(await m.locator("#evidence-title").innerText(), "检索增强生成");
      await shot(m, w + "-evidence");
      await m.keyboard.press("Escape");
      assert.equal(await title(m), "检索增强生成");
      assert.equal(await m.locator("#level-filter").inputValue(), "personal");
      await m.close();
    }
  } finally {
    await browser.close();
  }
  const cpu = await chromium.launch({ args: ["--disable-webgl"] });
  try {
    const c = await screen(cpu, 390, 844);
    await locate(c, fixture + "#rag");
    assert.equal(await c.locator("#sphere").getAttribute("data-backend"), "Canvas 2D");
    await checkCanvas(c, "phone-canvas");
  } finally {
    await cpu.close();
  }
  assert.deepEqual(issues, []);
  console.log(
    "通过离线和本机 API、原位回看证据、GPU/Canvas、七档缩放、四大领域、逐级目录与搜索，截图在",
    out,
  );
} finally {
  http.close();
  http.closeAllConnections();
  await service.close();
  if (issues.length) console.error(issues);
}
