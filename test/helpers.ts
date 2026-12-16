import { readJson, root } from "../src/config.ts";
import { join } from "node:path";
import type { Concept, TaxonomyFile } from "../src/types.ts";
import type { NewUnlock } from "../src/store/index.ts";

export const fixture = (name: string) => join(root, "test/fixtures/sources", name);
export const taxonomy = readJson("data/taxonomy.json") as TaxonomyFile;
export const concept = (id = "test", subfieldId: string | null = "1702"): Concept => ({
  id,
  enTitle: "Test",
  enLabel: "Test",
  zhLabel: "实验",
  type: "concept",
  subfieldId,
  regionSource: "recognizer",
  neighborsFetchedAt: null,
});
export const evidence = (id: string, sessionId = "e1"): NewUnlock => ({
  conceptId: id,
  sourceId: "host",
  sessionId,
  turnUuid: "u1",
  project: "studio",
  quote: "模拟做法",
  speaker: "user",
  why: null,
  difference: null,
  confidence: "high",
  observedAt: "2026-01-01T00:00:00.000Z",
  learning: { scope: "实验方法", level: "understood", reason: "说清条件和结果" },
});
