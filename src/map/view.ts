import {
  isLocal,
  isVisible,
  label,
  qualifies,
  UNCLASSIFIED,
  type Concept,
  type CellState,
  type ConceptAssessment,
  type MapNode,
  type MapView,
  type Unlock,
} from "../types.ts";
import { displayConcept } from "../taxonomy/index.ts";
import type { Store } from "../store/index.ts";
import type { Layout } from "./layout/index.ts";

export interface MapRecords {
  concepts: Concept[];
  records: Unlock[];
}

export async function view(
  store: Store,
  layout: Layout,
  states: Map<string, ConceptAssessment>,
  references?: Map<string, Concept>,
  loaded?: MapRecords,
): Promise<MapView> {
  const [concepts, edges, records] = await Promise.all([
    loaded?.concepts ?? store.concepts(),
    store.edges(),
    loaded?.records ?? store.activeUnlocks(),
  ]);
  const sessions = new Map<string, Set<string>>();
  for (const u of records) {
    if (!qualifies(u)) continue;
    if (!sessions.has(u.conceptId)) sessions.set(u.conceptId, new Set());
    sessions.get(u.conceptId)!.add(JSON.stringify([u.sourceId, u.sessionId]));
  }
  const lit = new Map(concepts.filter((c) => isVisible(c) && sessions.has(c.id)).map((c) => [c.id, c]));
  // Derived from the complete adjacency list, never the first neighbor to arrive.
  const fringe = new Map<string, string>();
  for (const [a, b] of edges) {
    for (const [from, to] of [
      [a, b],
      [b, a],
    ]) {
      if (!lit.has(from) || lit.has(to)) continue;
      const old = fringe.get(to);
      if (!old || from < old) fringe.set(to, from);
    }
  }
  const cells = new Map<string, CellState>();
  const nodes: MapNode[] = [];
  const unplaced: MapView["unplaced"] = [];
  for (const stored of concepts) {
    const inherited = lit.get(fringe.get(stored.id) ?? "")?.subfieldId;
    const c = displayConcept(stored, references?.get(stored.id), inherited);
    const state = states.get(c.id);
    const focus = state?.focus;
    const region = c.subfieldId;
    const reason = isLocal(c.id)
      ? "unresolved"
      : !isVisible(c)
        ? "type"
        : focus && focus.confidence === "low"
          ? "uncertain"
          : !lit.has(c.id) && (!region || c.regionSource === "inherited")
            ? "position"
            : null;
    if (state && reason) unplaced.push({ id: c.id, label: label(c), reason });
    const personal = !!state && !reason;
    if (!isVisible(c) || (!personal && !fringe.has(c.id))) continue;
    const nodeState = lit.has(c.id) ? "lit" : personal ? "mentioned" : "fringe";
    const subfieldId = region ?? UNCLASSIFIED;
    if (nodeState === "lit") cells.set(subfieldId, "lit");
    else if (fringe.has(c.id) && !cells.has(subfieldId)) cells.set(subfieldId, "fringe");
    nodes.push({
      id: c.id,
      label: label(c),
      enLabel: c.enTitle || c.enLabel,
      type: c.type!,
      state: nodeState,
      subfieldId,
      lngLat: layout.place({ ...c, subfieldId: region ?? null }),
      unlockCount: sessions.get(c.id)?.size ?? 0,
      ...(personal && focus
        ? {
            level: focus.speaker === "user" ? (focus.learning?.level ?? null) : null,
            legacy: !focus.learning,
            scope: focus.learning?.scope ?? null,
            scopes: state.summaries.length,
            asOf: focus.observedAt,
            due: state.due,
          }
        : {}),
    });
  }
  const shown = new Set(nodes.map((n) => n.id));
  return {
    cells: Array.from(cells, ([subfieldId, state]) => ({ subfieldId, state })),
    nodes,
    unplaced,
    edges: edges.filter(([a, b]) => shown.has(a) && shown.has(b)),
    dueCount: [...states.values()].filter((s) => s.due).length,
  };
}
