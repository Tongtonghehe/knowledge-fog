import { isVisible, label, type Concept } from "../types.ts";
import type { MapDependencies } from "./index.ts";

export async function ensureNeighbors(
  ids: string[],
  { store, kb, taxonomy, cacheDays, warn }: MapDependencies,
  progress?: (message: string) => void,
) {
  const selected = new Set(ids);
  const pending = (await store.litConcepts()).filter(
    (c) =>
      selected.has(c.id) &&
      isVisible(c) &&
      c.enTitle &&
      (kb.offline ||
        !c.neighborsFetchedAt ||
        Date.now() - Date.parse(c.neighborsFetchedAt) >= cacheDays * 86_400_000),
  );
  for (const [index, c] of pending.entries()) {
    progress?.(`[${index + 1}/${pending.length}] 正在查找「${label(c)}」的双向关联…`);
    try {
      const neighbors = await kb.neighbors(c);
      const names = await kb.labels(neighbors.map((n) => n.id));
      await store.transaction(async () => {
        if (!kb.offline) await store.clearEdges(c.id);
        for (const { id, title } of neighbors) {
          const old = await store.concept(id);
          const decision = taxonomy.classifyRegion({ concept: old, hint: null, inheritedFrom: c });
          if (!old || decision.changed) {
            const neighbor: Concept = {
              id,
              enTitle: title,
              enLabel: names.get(id)?.en ?? null,
              zhLabel: names.get(id)?.zh ?? null,
              type: null,
              neighborsFetchedAt: null,
              ...old,
              subfieldId: decision.subfieldId,
              regionSource: decision.source,
            };
            await store.upsertConcept(neighbor);
          }
          await store.insertEdge(c.id, id);
        }
        if (kb.offline) return;
        const current = await store.concept(c.id);
        await store.upsertConcept({ ...current!, neighborsFetchedAt: new Date().toISOString() });
      });
    } catch (error) {
      warn(`未能更新 ${c.id} 的邻居，下次重试。${(error as Error).message}`);
    }
  }
}
