// Standalone, offline HTML. Build from the in-memory teaching example only.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { createDemo, assets } from "../src/app.ts";
import { ground, assemble } from "../atlas-study/relations/graph.mjs";
import { world } from "../atlas-study/relations/world.mjs";
import { drawing } from "../atlas-study/src/continuity.mjs";
import pkg from "../package.json" with { type: "json" };

const demo = await createDemo();
const context = await demo.relationMap().finally(() => demo.close());
const atlas = world(context);
const terrain = drawing(assemble(atlas, ground(atlas, 47000), 2));
const inline = (value) => JSON.stringify(value).replaceAll("<", "\\u003c");
const html = await readFile(assets.relations, "utf8");
const licenses = await readFile(new URL("../dist/licenses.md", import.meta.url), "utf8");
const sources = await readFile(new URL("../THIRD_PARTY_NOTICES.md", import.meta.url), "utf8");
const snapshot = inline({ ...context, terrain, preview: true });
const marker = /(<script type="application\/json" id="graph-data">)[\s\S]*?(<\/script>)/;
assert(marker.test(html) && context.graph.terms.length > 1);
const preview = html
  .replace(marker, (_, open, close) => open + snapshot + close)
  .replace('<span class="r-edition">知识球</span>', '<span class="r-edition">合成示例</span>')
  .replace("<title>知识迷雾 · 知识球</title>", "<title>知识迷雾 · 离线示例</title>")
  .replace(
    "</body>",
    () =>
      '<script type="text/plain" id="third-party-notices">' +
      (licenses + "\n" + sources).replace(/<\/script/gi, "<\\/script") +
      "</script>\n</body>",
  );
assert(preview.includes('id="third-party-notices"') && preview.includes("合成示例"));
const file = "Knowledge-Fog-Preview-" + pkg.version + ".html";
await writeFile(new URL("../dist/" + file, import.meta.url), preview);
console.log(file, context.graph.terms.length, "个合成示例词条");
