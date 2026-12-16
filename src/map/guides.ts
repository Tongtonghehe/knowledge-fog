import { z } from "zod";
import type { Guide, MapView } from "../types.ts";

const qid = z.string().regex(/^Q[1-9]\d*$/);
const guide = z.object({
  id: qid,
  picks: z
    .array(
      z.object({
        id: qid,
        reason: z
          .string()
          .trim()
          .min(1)
          .max(120)
          .regex(/^[^\n\r]+$/),
      }),
    )
    .max(6),
});

export function pool(view: MapView, id: string) {
  const source = view.nodes.find((n) => n.id === id && n.state === "lit");
  if (!source || !qid.safeParse(id).success) throw new RangeError("需要已点亮的公开词条编号");
  const ids = new Set(view.edges.flatMap(([a, b]) => (a === id ? [b] : b === id ? [a] : [])));
  const candidates = view.nodes
    .filter((n) => ids.has(n.id) && n.enLabel && qid.safeParse(n.id).success)
    .map((n) => [n.id, n.enLabel!] as const);
  return { id, title: source.enLabel, candidates };
}

export function checkGuide(input: unknown, batch: ReturnType<typeof pool>): Guide {
  const parsed = guide.safeParse(input);
  if (!parsed.success || parsed.data.id !== batch.id) throw new RangeError("起点或精选关联格式无效");
  const allowed = new Set(batch.candidates.map(([id]) => id));
  for (const item of parsed.data.picks)
    if (!allowed.delete(item.id)) throw new RangeError("精选关联重复，或不在当前互链列表内");
  return parsed.data;
}

// An old recommendation cannot restore a deleted edge. A local empty selection
// explicitly clears a public default, without modifying the graph.
export function visibleGuides(view: MapView, all: Guide[]) {
  const lit = new Set(view.nodes.filter((n) => n.state === "lit").map((n) => n.id));
  const keys = new Set(view.edges.map(([a, b]) => [a, b].sort().join("/")));
  const groups = new Map(all.map((g) => [g.id, g.picks]));
  const guides: Guide[] = [];
  for (const [id, items] of groups) {
    if (!lit.has(id)) continue;
    const picks = items
      .filter((p) => keys.has([id, p.id].sort().join("/")))
      .map(({ id, reason }) => ({ id, reason }));
    if (picks.length) guides.push({ id, picks });
  }
  return guides;
}
