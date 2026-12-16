// Explicit synthetic observations for browser and density tests only. No
// product entry point imports this fixture or stores these grades.
import { publicRelations, relationMap } from "../../src/taxonomy/index.ts";
import library from "../../data/relations/library.json" with { type: "json" };

export function observed(rows = library.terms) {
  const graph = publicRelations();
  const original = new Set(graph.terms.map((t) => t.id));
  const personal = {};
  for (const [id, title, label, [home]] of rows) {
    personal[id] = { state: "mentioned", level: "mentioned" };
    graph.domains[home] ??= { name: home, color: "#507897", focus: [0, 0] };
    if (!original.has(id)) graph.terms.push({ id, title, label, home, revision: 0, categories: [] });
  }
  const ctx = relationMap({ graph, personal, history: {}, pending: [], unplaced: 0 });
  for (const [id, , , subs, sets] of rows) ctx.hints[id] = { subs, sets };
  return ctx;
}
