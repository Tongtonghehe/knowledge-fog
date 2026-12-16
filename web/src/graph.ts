import type { Atlas, MapNode, MapView, Topic } from "../../src/types.ts";
import { membership } from "./sets.ts";

export const personal = (n: MapNode) => n.state === "lit" || n.state === "mentioned";

export function graph(view: MapView, atlas: Atlas) {
  const nodes = new Map([...atlas.references, ...view.nodes].map((n) => [n.id, n]));
  const adjacent = new Map<string, string[]>();
  for (const [a, b] of view.edges) {
    if (!adjacent.has(a)) adjacent.set(a, []);
    if (!adjacent.has(b)) adjacent.set(b, []);
    adjacent.get(a)!.push(b);
    adjacent.get(b)!.push(a);
  }
  const topics = new Map<string, Topic[]>();
  for (const topic of atlas.topics) {
    const ids = new Set(topic.claims.map((c) => c.conceptId));
    for (const id of ids) {
      if (membership(topic, id) !== "yes") continue;
      if (!topics.has(id)) topics.set(id, []);
      topics.get(id)!.push(topic);
    }
  }
  const guides = new Map(
    view.guides?.map((row) => [row.id, new Map(row.picks.map((p) => [p.id, p.reason]))]),
  );
  return { nodes, adjacent, topics, guides };
}
export type Graph = ReturnType<typeof graph>;

// A documented subject/member link or shared topic is one reason to prioritize a link.
// A shared inherited map position says nothing about relatedness.
export function contextFor(g: Graph, a: string, b: string): Topic | undefined {
  const left = g.topics.get(a) ?? [],
    right = g.topics.get(b) ?? [];
  return (
    left.find((t) => t.subjectId === b) ??
    right.find((t) => t.subjectId === a) ??
    left.find((t) => right.includes(t))
  );
}

export function related(g: Graph, id: string) {
  const notes = g.guides.get(id);
  const picks = Array.from(notes?.keys() ?? [], (key) => g.nodes.get(key)!);
  const people: MapNode[] = [],
    sourced: MapNode[] = [],
    shared: MapNode[] = [],
    other: MapNode[] = [];
  for (const b of g.adjacent.get(id) ?? []) {
    if (notes?.has(b)) continue;
    const node = g.nodes.get(b)!;
    const topic = contextFor(g, id, b);
    if (personal(node)) people.push(node);
    else if (topic?.subjectId === b || topic?.subjectId === id) sourced.push(node);
    else if (topic) shared.push(node);
    else other.push(node);
  }
  return { people, picks, sourced, shared, other };
}

// One traversal works for a selected start or for all personal records in one
// domain. Hidden public nodes remain available as intermediate steps.
function walk(g: Graph, starts: string[], end?: string) {
  const previous = new Map<string, string | null>(starts.map((id) => [id, null]));
  const queue = [...starts];
  for (const id of queue) {
    if (id === end) break;
    for (const next of g.adjacent.get(id) ?? []) {
      if (previous.has(next)) continue;
      previous.set(next, id);
      queue.push(next);
    }
  }
  return previous;
}

function trace(g: Graph, previous: Map<string, string | null>, id: string) {
  const path: MapNode[] = [];
  for (let item: string | null = id; item !== null; item = previous.get(item)!)
    path.push(g.nodes.get(item)!);
  return path.reverse();
}

export function pathBetween(g: Graph, start: string, end: string) {
  if (!g.nodes.has(start) || !g.nodes.has(end)) return [];
  const previous = walk(g, [start], end);
  return previous.has(end) ? trace(g, previous, end) : [];
}

// Unlike a recommendation, each row is an existing path between two recorded
// endpoints. At most one traversal per domain, never all pairs of concepts.
export function recordPaths(g: Graph, tree: Atlas["tree"], mentions: boolean) {
  const domains = new Map(tree.domains.map((d) => [d.id, d]));
  const fields = new Map(tree.fields.map((f) => [f.id, domains.get(f.domainId)]));
  const regions = new Map(tree.subfields.map((s) => [s.id, fields.get(s.fieldId)]));
  const eligible = [...g.nodes.values()]
    .filter((n) => n.state === "lit" || (mentions && n.state === "mentioned"))
    .sort((a, b) => Number(b.state === "lit") - Number(a.state === "lit") || a.id.localeCompare(b.id));
  const ids = new Set(eligible.map((n) => n.id));
  const direct: [MapNode, MapNode][] = [];
  const roots = new Map<string, string[]>();
  for (const node of eligible) {
    const domain = regions.get(node.subfieldId);
    if (domain) {
      if (!roots.has(domain.id)) roots.set(domain.id, []);
      roots.get(domain.id)!.push(node.id);
    }
    for (const peer of g.adjacent.get(node.id) ?? []) {
      if (ids.has(peer) && node.id < peer) direct.push([node, g.nodes.get(peer)!]);
    }
  }
  direct.sort(
    (a, b) =>
      a.filter((n) => n.state === "mentioned").length - b.filter((n) => n.state === "mentioned").length,
  );
  const across = [];
  const pairs = [...roots.keys()];
  for (const [i, id] of pairs.entries()) {
    const targets = new Set(pairs.slice(i + 1));
    if (!targets.size) break;
    const previous = walk(g, roots.get(id)!);
    for (const end of previous.keys()) {
      if (!ids.has(end)) continue;
      const domain = regions.get(g.nodes.get(end)!.subfieldId);
      if (!domain || !targets.delete(domain.id)) continue;
      const path = trace(g, previous, end);
      across.push({
        from: domains.get(id)!,
        to: domain,
        start: path[0],
        end: path.at(-1)!,
        steps: path.length - 1,
      });
      if (!targets.size) break;
    }
  }
  return { direct, across: across.sort((a, b) => a.steps - b.steps) };
}
