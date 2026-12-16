import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { z } from "zod";

export const root = resolve(import.meta.dirname, "..");
export function readJson(path: string): unknown {
  return JSON.parse(readFileSync(resolve(root, path), "utf8"));
}
export const expandHome = (p: string) =>
  /^~([\\/]|$)/.test(p) ? resolve(homedir(), p.slice(2)) : resolve(p);
const positive = z.number().positive();
const count = positive.int();
const text = z.string().min(1);
const app = z.object({
  reviewDays: z
    .object({
      mentioned: count.default(2),
      understood: count.default(7),
      applied: count.default(14),
      analyzed: count.default(14),
      evaluated: count.default(21),
      created: count.default(30),
    })
    .prefault({}),
  dataDir: text,
  minIdleMinutes: z.number().nonnegative(),
  neighborCacheDays: z.number().nonnegative(),
  wikimediaContact: z.string().regex(/^[^\r\n]*$/),
  sources: z.record(text, z.object({ enabled: z.boolean(), root: text })),
  recognizer: z.object({
    model: z.string().regex(/^[^:]+:.+$/),
    maxTokens: count,
    maxCharsPerChunk: count,
    providerOptions: z.record(text, z.record(text, z.json())),
    priceUsdPerMTok: z.object({ input: z.number().nonnegative(), output: z.number().nonnegative() }),
  }),
});
const point = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
const opacity = z.number().min(0).max(1);
const range = z.tuple([z.number().nonnegative(), positive]).refine(([a, b]) => b > a);
const hex = z.string().regex(/^#[0-9a-f]{6}$/i);
const layout = z.object({
  domainCenters: z.record(text, point),
  unclassifiedSeed: point,
  sampleCount: count.min(500).max(50000),
  relaxations: z.number().int().min(0).max(20),
  goldenAngleDeg: positive,
  fieldSpiralDeg: positive,
  subfieldSpiralDeg: positive,
  cellCapDeg: positive,
  conceptCapRatio: positive.max(1),
  projection: z
    .object({ globeUntilZoom: positive, mercatorFromZoom: positive })
    .refine((p) => p.globeUntilZoom < p.mercatorFromZoom),
  zoomRanges: z.object({
    domainLabels: range,
    fieldLabels: range,
    subfieldLabels: range,
    litNodes: range,
    fringeNodes: range,
    nodeLabels: range,
  }),
  colors: z.object({
    domains: z.record(text, hex),
    palettes: z.record(text, z.array(hex).min(5)),
    unclassified: hex,
    fog: hex,
    background: hex,
    litOpacity: opacity,
    fringeOpacity: opacity,
    fogOpacity: opacity,
  }),
});

export type AppConfig = z.infer<typeof app>;
export type LayoutConfig = z.infer<typeof layout>;
export function loadConfig() {
  const config = app.parse(readJson(process.env.FOG_CONFIG || "config/app.json"));
  config.dataDir = expandHome(process.env.FOG_DATA_DIR || config.dataDir);
  for (const source of Object.values(config.sources)) source.root = expandHome(source.root);
  return { config, layout: layout.parse(readJson("config/layout.json")) };
}
