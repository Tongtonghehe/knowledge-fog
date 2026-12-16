// End-to-end smoke test with a disposable on-disk database. No source adapters.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { concept, evidence, taxonomy } from "../../test/helpers.ts";
import { createApp } from "../../src/app.ts";
import { createServer } from "../../src/server.ts";
import { openWorkspace } from "../../src/store/index.ts";
import { relationFiles } from "../../src/store/relations.ts";

const count = Number(process.argv[2] || 50000);
assert(Number.isInteger(count) && count >= 100 && count <= 100000);
const folder = await mkdtemp(join(tmpdir(), "knowledge-fog-qa-"));
process.env.FOG_DATA_DIR = folder;
process.env.FOG_HTTP = "replay";
const id = (i) => "Q99000000" + String(i).padStart(6, "0");
const start = Date.now();
const metrics = { count };
let service, http, browser;
async function fill() {
  const store = openWorkspace(folder);
  try {
    await store.transaction(async () => {
      for (let i = 0; i < count; i++) {
        const title = "Test concept " + i;
        const field = taxonomy.subfields[i % taxonomy.subfields.length].id;
        await store.upsertConcept({
          ...concept(id(i), field),
          enLabel: title,
          enTitle: title,
          zhLabel: "模拟知识点 " + i,
        });
        const u = evidence(id(i), "session-" + Math.floor(i / 5));
        await store.insertUnlock({
          ...u,
          quote: "合成证据编号 " + i,
          turnUuid: "turn-" + i,
          learning: { ...u.learning, level: i % 2 ? "understood" : "applied" },
        });
      }
    });
  } finally {
    await store.close();
  }
  // Exercise both recorded revisions and the common case of absent sidecars.
  const files = relationFiles(folder);
  for (let i = 0; i < count; i += 100) {
    await files.append(id(i), 0, {
      at: "2026-01-01T00:00:00Z",
      claims: [
        {
          topic: id((i + 1) % count),
          kind: "related",
          status: "inferred",
          strength: 1,
          reason: "模拟的普通关联",
        },
      ],
    });
  }
}
try {
  await fill();
  metrics.seedMs = Date.now() - start;
  console.log(JSON.stringify(metrics));
  service = createServer(() => createApp({ offline: true, sources: [] }));
  http = service.server.listen(0, "127.0.0.1");
  await once(http, "listening");
  const base = "http://127.0.0.1:" + http.address().port;
  browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ reducedMotion: "reduce", viewport: { width: 1360, height: 850 } });
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  if (process.env.FOG_QA_TRACE)
    page.on("response", (r) => console.log(r.status(), new URL(r.url()).pathname));
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.status() + " " + new URL(r.url()).pathname);
  });
  await page.route("**/*", (r) => (new URL(r.request().url()).origin === base ? r.continue() : r.abort()));
  let t = Date.now();
  const mapResponse = page.waitForResponse(base + "/api/relations");
  await page.goto(base + "/#" + id(count - 1));
  await page.locator("#sphere[data-backend]").waitFor();
  await page.locator("#panel [data-evidence]").waitFor();
  metrics.openMs = Date.now() - t;
  assert.equal(await page.locator("#stage").getAttribute("data-articles"), String(count));
  const graph = await mapResponse;
  metrics.bytes = Number(graph.headers()["content-length"]);
  // Large responses can be evicted by Chromium's inspector even after a successful render.
  const snapshot = await fetch(base + "/api/relations");
  assert.equal(snapshot.status, 200);
  assert.equal(snapshot.headers.get("etag"), graph.headers().etag);
  assert.equal((await snapshot.text()).includes("合成证据编号"), false);
  t = Date.now();
  await page.locator("#panel [data-evidence]").click();
  await page
    .locator("#evidence")
    .getByText("合成证据编号 " + (count - 1), { exact: true })
    .waitFor();
  metrics.evidenceMs = Date.now() - t;
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.locator("#level-filter").selectOption("personal");
  t = Date.now();
  await page.locator("#mine").click();
  await page.locator("#records [data-record]").first().waitFor();
  metrics.listMs = Date.now() - t;
  metrics.mounted = await page.locator("#records [data-record]").count();
  assert(metrics.mounted <= 50);
  t = Date.now();
  await page.getByRole("searchbox", { name: "搜索我的记录" }).fill("合成证据编号 " + (count - 2));
  await page.waitForFunction(
    (target) => {
      const records = document.querySelectorAll("#records [data-record]");
      return records.length === 1 && records[0].dataset.record === target;
    },
    id(count - 2),
  );
  metrics.searchMs = Date.now() - t;
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.locator("#help").click();
  const updated = page.waitForResponse(base + "/api/relations");
  await page.getByRole("button", { name: "刷新数据", exact: true }).click();
  await page.locator("#settings").waitFor({ state: "hidden" });
  metrics.refresh = (await updated).status();
  assert.equal(metrics.refresh, 304);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify(metrics));
} finally {
  if (browser) await browser.close();
  if (http) await new Promise((resolve) => http.close(resolve));
  if (service) await service.close();
  await rm(folder, { recursive: true, force: true });
}
