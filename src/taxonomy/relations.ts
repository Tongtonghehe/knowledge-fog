import type { Relation } from "../types.ts";
import { z } from "zod";
import type { Article } from "../knowledge/index.ts";
import { readJson } from "../config.ts";

// A geographical seed is a hint for the renderer. Neither its position nor the
// existence of a Wikipedia link constitutes evidence of topic membership.
type Topic = { name: string; domain: string; layer: string; scope: string; color?: string; subject?: string };
type Domain = { name: string; color: string; focus: [number, number] };
type Reference = { source: string; url: string };
type Term = Omit<Article, "intro"> & {
  label: string;
  home: string;
  seed?: number[];
  parents?: string[][];
  reference?: Reference;
};
export { isPainted, type Relation } from "../types.ts";
export type Profile = Record<string, Relation[]>;
export type RelationGraph = {
  date: string;
  domains: Record<string, Domain>;
  topics: Record<string, Topic>;
  terms: Term[];
  profiles: { wiki: Profile; agent: Profile; hybrid: Profile };
  references?: Record<string, Reference>;
};

const proposal = z.strictObject({
  topic: z.string().min(1).max(48),
  kind: z.enum(["kind", "field", "part", "use", "requires", "related"]),
  strength: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  reason: z.string().trim().min(4).max(240),
  quote: z.string().trim().min(3).max(150).optional(),
  disputed: z.literal(true).optional(),
});
const packet = z.strictObject({ claims: z.array(proposal).max(80) });
export function checkRelations(
  raw: unknown,
  topics: RelationGraph["topics"],
  id: string,
  source?: Article,
): Relation[] {
  const parsed = packet.safeParse(raw);
  if (!parsed.success) throw new Error("关系包无效 " + parsed.error.message);
  const seen = new Set<string>();
  if (source && source.id !== id) throw new Error("百科词条编号不一致");
  return parsed.data.claims.map(({ topic, kind, strength, reason, quote, disputed }) => {
    if (!Object.hasOwn(topics, topic) || topics[topic].subject === id)
      throw new Error("未知或自指专题 " + topic);
    if (seen.has(topic)) throw new Error("同一批次请合并重复专题 " + topic);
    seen.add(topic);
    if (quote && (!source || !(source.categories.includes(quote) || source.intro.includes(quote))))
      throw new Error("没有在该词条的分类或导言中找到引文 " + topic);
    return {
      topic,
      kind,
      strength,
      reason,
      status: disputed ? "disputed" : quote ? "documented" : "inferred",
      ...(quote ? { ref: quote, revision: source!.revision } : {}),
    };
  });
}
// Conservative baseline for the study. Only an exact category match proposes
// membership. One parent step and plain mentions are visible as reading leads.
export function wikiProfile(a: Article, parents: Record<string, string[]>, topics: RelationGraph["topics"]) {
  const lexicon = readJson("data/relations/lexicon.json") as Record<string, string[]>;
  const paths: string[][] = [];
  const rows: Relation[] = [];
  for (const [topic, words] of Object.entries(lexicon)) {
    if (topics[topic].subject === a.id) continue;
    const cat = a.categories.find((c) => words.includes(c));
    const branch = a.categories.find((c) => parents[c]?.some((k) => words.includes(k)));
    const parent = branch && parents[branch].find((p) => words.includes(p));
    const match = words.find((w) =>
      (" " + a.intro.toLowerCase().replace(/[^a-z0-9-]+/g, " ") + " ").includes(" " + w.toLowerCase() + " "),
    );
    if (!cat && !parent && !match) continue;
    if (branch && parent) paths.push([branch, parent]);
    rows.push({
      topic,
      kind: cat ? "field" : "related",
      strength: cat ? 2 : 1,
      status: "documented",
      revision: a.revision,
      reason: cat
        ? "百科分类与专题词表匹配。"
        : parent
          ? "上一级分类提供了查找线索。"
          : "导言中提到相关术语。",
      ref: cat ?? (parent ? branch + " → " + parent : match),
    });
  }
  return { paths, rows };
}
export function topicList(terms: Pick<Term, "id" | "label">[]) {
  const list = readJson("data/relations/topics.json") as Record<
    string,
    [string, string, string, string, string?]
  >;
  const topics: Record<string, Topic> = {};
  for (const [key, [name, domain, layer, scope, color]] of Object.entries(list))
    topics[key] = { name, domain, layer, scope, color, subject: terms.find((c) => c.label === name)?.id };
  return topics;
}
// Keep the three original runs reproducible. These independent reading
// references are for the public edition only, never for a user's later edits.
function applyReview(graph: RelationGraph) {
  type Correction = [Relation["kind"], Relation["strength"], string];
  const review = readJson("data/relations/review.json") as {
    sources: Record<string, Reference>;
    entries: [string, string, string, Correction?][];
  };
  const references: Record<string, Reference> = {};
  for (const [id, topic, key, correction] of review.entries) {
    const target = id + "/" + topic;
    const rows = graph.profiles.hybrid[id];
    const source = review.sources[key];
    const index = rows?.findIndex((r) => r.topic === topic);
    if (!rows || !graph.topics[topic] || (!correction && index < 0) || references[target] ||
        !source?.source || !source.url.startsWith("https://"))
      throw Error("公开复核索引无效 " + target);
    references[target] = source;
    if (!correction) continue;
    const [kind, strength, reason] = correction;
    // Do not transfer a Wikipedia quote to a different interpretation.
    const [next] = checkRelations({ claims: [{ topic, kind, strength, reason }] }, graph.topics, id);
    rows[index < 0 ? rows.length : index] = next;
  }
  graph.references = references;
}
export function publicRelations({ reviewed = true } = {}): RelationGraph {
  const graph = readJson("data/relations/snapshot.json") as RelationGraph;
  graph.topics = topicList(graph.terms);
  graph.domains = readJson("data/relations/domains.json") as Record<string, Domain>;
  if (reviewed) applyReview(graph);
  return graph;
}
