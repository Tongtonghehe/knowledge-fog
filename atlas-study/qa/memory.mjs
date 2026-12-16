// Real Chromium, one isolated browser per run. No transcript adapter is invoked.
// Use --local only on your own loopback server. Nothing except counters is reported.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import { chromium } from "playwright";
import library from "../../data/relations/library.json" with { type: "json" };
import { observed } from "./observed.mjs";

const timeout = Number(process.env.FOG_BENCH_TIMEOUT || 120000);
const width = Number(process.env.FOG_BENCH_WIDTH || 1360);
const args = process.argv.slice(2);
const local = args.includes("--local");
const spin = args.includes("--spin");
const seconds = Number(process.env.FOG_BENCH_SECONDS || 30);
if (spin)
  assert(
    Number.isInteger(seconds) && seconds >= 5 && seconds <= 600 && seconds % 5 === 0,
    "Set FOG_BENCH_SECONDS to a multiple of 5, from 5 to 600",
  );
const counts = local ? [0] : args.filter((v) => /^\d+$/.test(v)).map(Number);
const url = "http://127.0.0.1:" + Number(process.env.FOG_BENCH_PORT || 4175);
const mb = (n) => Math.round((n / 1048576) * 10) / 10;
const idFor = (i) => "Q99000000" + String(i).padStart(6, "0");

// Match the shape of a personal graph, including a classification history,
// overlapping affiliations, weak links, and one addressable topic per term.
export function fixture(n) {
  const rows = Array.from({ length: n }, (_, i) => {
    const base = library.terms[i % library.terms.length];
    return [idFor(i), "Scale sample " + i, "模拟知识点 " + i, base[3], base[4]];
  });
  const ctx = observed(rows);
  const { topics, profiles } = ctx.graph;
  const sub = (k) => {
    ctx.graph.domains[k] ??= { name: k, color: "#507897", focus: [0, 0] };
    const key = "subfield-" + k;
    topics[key] ??= { name: "模拟子学科 " + k, domain: k, layer: "分支", scope: "容量测试" };
    return key;
  };
  const claim = (topic, kind) => ({
    topic,
    kind,
    status: "inferred",
    strength: 2,
    reason: "仅用于模拟多重归属和分析界面的浏览器内存占用。",
  });
  for (const [i, [id, , name, fields]] of rows.entries()) {
    if (i % 2 === 0) ctx.personal[id] = { state: "lit", level: i % 4 === 0 ? "understood" : "applied" };
    const primary = sub(fields[0]);
    topics[id] = { subject: id, layer: "专题", domain: fields[0], name, scope: "由词条关系生成的专题" };
    profiles.hybrid[id] = [claim(primary, "field")];
    const claims = [claim(primary, "field")];
    if (i % 3 !== 0) claims.push(claim(sub(fields[1] ?? rows[(i + 3) % n][3][0]), "use"));
    if (i > 0) claims.push(claim(idFor(i - 1), i % 17 === 1 ? "kind" : "related"));
    ctx.history[id] = [{ at: "2026-01-01T00:00:00.000Z", claims }];
  }
  return ctx;
}

async function measure(n) {
  const browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
  const info = await browser.newBrowserCDPSession();
  const page = await browser.newPage({
    reducedMotion: spin ? "no-preference" : "reduce",
    viewport: { width, height: width < 600 ? 844 : 850 },
  });
  const cdp = await page.context().newCDPSession(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 120)));
  const result = { chromium: browser.version(), width, source: local ? "loopback" : "synthetic" };
  const memory = async (gc = false) => {
    if (gc) await cdp.send("HeapProfiler.collectGarbage");
    const h = await cdp.send("Runtime.getHeapUsage");
    const { nodes } = await cdp.send("Memory.getDOMCounters");
    return { js: mb(h.usedSize), buffers: mb(h.backingStorageSize), nodes, rendererRSS: await rss() };
  };
  let peak = 0,
    stopped = false,
    sampling = false,
    timedOut = false;
  let deadline;
  async function rss() {
    if (!["darwin", "linux"].includes(process.platform)) return null;
    try {
      const ids = (await info.send("SystemInfo.getProcessInfo")).processInfo
        .filter((p) => p.type === "renderer")
        .map((p) => p.id);
      if (!ids.length) return null;
      const raw = execFileSync("ps", ["-p", ids.join(","), "-o", "rss="], {
        encoding: "utf8",
        timeout: 2000,
      });
      const value = mb(
        raw
          .trim()
          .split(/\s+/)
          .reduce((s, k) => s + Number(k) * 1024, 0),
      );
      peak = Math.max(peak, value);
      return value;
    } catch {
      return null;
    }
  }
  const loop = setInterval(async () => {
    if (sampling) return;
    sampling = true;
    await rss();
    sampling = false;
    if (peak > 1850 && !stopped) {
      stopped = true;
      void browser.close();
    }
  }, 250);
  try {
    let body, html;
    let workers = 0;
    page.on("worker", () => {
      workers++;
    });
    if (!local) {
      html = await readFile(
        process.env.FOG_BENCH_HTML || new URL("../关系地图.html", import.meta.url),
        "utf8",
      );
      body = JSON.stringify(fixture(n));
      result.payload = mb(Buffer.byteLength(body));
    }
    await page.route("**/*", (route) => {
      const target = new URL(route.request().url());
      if (target.origin !== url) return route.abort();
      if (local) return route.continue();
      if (target.pathname === "/")
        return route.fulfill({ contentType: "text/html; charset=utf-8", body: html });
      if (target.pathname === "/api/agent")
        return route.fulfill({ json: { project: "/example", dataDir: "/example-data", version: "test" } });
      if (target.pathname === "/api/relations")
        return route.fulfill({ contentType: "application/json", body });
      return route.fulfill({ status: 404, body: "{}" });
    });
    page.on("console", (msg) => {
      if (msg.type() === "error" && !local) errors.push(msg.text().slice(0, 120));
    });
    result.requested = n;
    result.blank = await memory(true);
    const started = Date.now();
    deadline = setTimeout(() => {
      timedOut = true;
      void browser.close();
    }, timeout);
    await page.goto(url + "/", { waitUntil: "commit" });
    await page.waitForFunction(
      () =>
        document.querySelector("#stage")?.dataset.articles &&
        document.querySelector("#sphere")?.dataset.backend &&
        document.querySelector("#scale-steps button"),
      undefined,
      { timeout: timeout + 1000 },
    );
    clearTimeout(deadline);
    result.loadMs = Date.now() - started;
    result.n = Number(await page.locator("#stage").getAttribute("data-articles"));
    if (!local) assert.equal(result.n, n);
    result.backend = await page.locator("#sphere").getAttribute("data-backend");
    result.first = await memory();
    // Let V8 collect garbage naturally throughout the animated test.
    if (spin) {
      await page.waitForFunction(() => document.querySelector("#stage")?.dataset.spin === "running");
      const stage = page.locator("#stage");
      const bearing = await stage.getAttribute("data-bearing");
      result.spin = [];
      const start = Date.now();
      for (let t = 5; t <= seconds; t += 5) {
        await wait(Math.max(0, start + t * 1000 - Date.now()));
        assert.equal(await stage.getAttribute("data-spin"), "running");
        result.spin.push({ seconds: t, ...(await memory()) });
      }
      assert.notEqual(await stage.getAttribute("data-bearing"), bearing);
      await page.keyboard.press("Space");
      await page.waitForFunction(() => document.querySelector("#stage").dataset.spin === "paused");
      await page.emulateMedia({ reducedMotion: "reduce" });
    }
    await wait(600);
    result.settled = await memory(true);
    result.cache = await page.evaluate(() => {
      const record = localStorage.getItem("knowledge-fog:terrain:1");
      return record === "indexed" ? record : Math.round((record?.length || 0) / 1024);
    });
    const steps = await page.locator("#scale-steps [data-step]").count();
    const start = Date.now();
    for (let i = 1; i < steps; i++) {
      await page.locator('[data-step="' + i + '"]').click({ timeout: 15000 });
      await page.waitForFunction(
        (index) => document.querySelector("#stage").dataset.level === String(index),
        i,
        { timeout: 15000 },
      );
    }
    result.zoomMs = Date.now() - start;
    result.zoomed = await memory(true);
    if (n > 0) {
      const started = Date.now();
      await page.locator("#search").click();
      await page.locator("#query").fill(idFor(n - 1));
      await page
        .locator('#results [data-term="' + idFor(n - 1) + '"]')
        .first()
        .click();
      await page.waitForFunction(
        (id) => document.querySelector("#panel").innerText.includes("模拟知识点 " + id),
        n - 1,
      );
      result.lookupMs = Date.now() - started;
      await page.keyboard.press("Escape");
      result.afterLookup = await memory(true);
      if (args.includes("--wide")) {
        await page.locator("#search").click();
        await page.locator("#query").fill("模拟知识点");
        result.mountedMatches = await page.locator("#results [data-term]").count();
        assert.equal(result.mountedMatches, Math.min(80, n));
        result.wide = await memory(true);
        await page.keyboard.press("Escape");
      }
    }
    if (n && args.includes("--repeat")) {
      await page.keyboard.press("Escape");
      result.workers = workers;
      const startReload = Date.now();
      await page.reload();
      await page.waitForFunction(
        (n) =>
          Number(document.querySelector("#stage")?.dataset.articles) === n &&
          document.querySelector("#scale-steps button"),
        n,
      );
      result.reopenMs = Date.now() - startReload;
      result.newWorkers = workers - result.workers;
      result.reopened = await memory(true);
      result.refresh = [];
      for (let i = 0; i < 3; i++) {
        await page.locator("#help").click();
        await page.getByRole("button", { name: "刷新数据", exact: true }).click();
        await page.locator("#settings").waitFor({ state: "hidden", timeout: 30000 });
        assert.equal(Number(await page.locator("#stage").getAttribute("data-articles")), n);
        await wait(220);
        result.refresh.push(await memory(true));
      }
      assert.equal(workers, result.workers, "Warm reloads should reuse the saved geometry");
    }
    result.final = await memory(true);
    assert.deepEqual(errors, []);
    if (result.backend === "WebGL 2")
      assert.equal(await page.locator("#sphere").evaluate((c) => c.getContext("webgl2").getError()), 0);
  } catch (e) {
    result.failure = timedOut
      ? "no map in " + timeout + " ms"
      : stopped
        ? "renderer limit"
        : e.message.slice(0, 190);
    result.errors = errors;
    process.exitCode = 1;
  } finally {
    clearTimeout(deadline);
    clearInterval(loop);
    result.peakRendererRSS = peak || null;
    console.log(JSON.stringify(result));
    await browser.close();
  }
}
if (import.meta.main) for (const n of counts.length ? counts : [1000, 10000]) await measure(n);
