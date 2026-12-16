import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { publicRelations, relationMap } from "../../src/taxonomy/index.ts";
import { ground, assemble } from "./graph.mjs";
import { world } from "./world.mjs";
import { drawing } from "../src/continuity.mjs";

const path = (name) => new URL(name, import.meta.url);
const read = (name) => readFile(path(name), "utf8");
const graph = publicRelations();
const ctx = relationMap({ graph, history: {}, personal: {}, unplaced: 0, pending: [] });
const atlas = world(ctx);
const terrain = drawing(assemble(atlas, ground(atlas, 47000), 2));
const result = await build({
  configFile: false,
  publicDir: false,
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "error",
  build: {
    write: false,
    minify: true,
    license: { fileName: "licenses.md" },
    target: "es2022",
    lib: { entry: fileURLToPath(path("client.mjs")), formats: ["iife"], name: "RelationshipAtlas" },
  },
});
const outputs = [result].flat().flatMap((x) => x.output);
const script = outputs.find((o) => o.type === "chunk").code;
const license = outputs.find((o) => o.fileName === "licenses.md");
await mkdir(path("../../dist"), { recursive: true });
if (license) await writeFile(path("../../dist/licenses.md"), license.source);
const template = await read("../src/page.html");
const html = (await read("page.html"))
  .replace("<!-- SYMBOLS -->", () => template.match(/<svg[^>]*>[\s\S]*?<\/defs>\s*<\/svg>/)[0])
  .replace("<!-- BRAND -->", () => template.match(/<svg class="brand-mark"[\s\S]*?<\/svg>/)[0])
  .replace(
    "/* STYLES */",
    (await read("../src/page.css")) +
      "\n" +
      (await read("page.css")) +
      "\n" +
      (await read("../../web/src/style.css")),
  )
  .replace("/* DATA */", () => JSON.stringify({ ...ctx, terrain }).replaceAll("<", "\\u003c"))
  .replace("/* APP */", () => script.replace(/<\/script/gi, "<\\/script"));
await writeFile(path("../关系地图.html"), html);
console.log(
  "公共底图",
  atlas.fieldKeys.length,
  "门学科",
  ctx.graph.terms.length,
  "个个人知识点",
  html.length,
  "字符",
);
