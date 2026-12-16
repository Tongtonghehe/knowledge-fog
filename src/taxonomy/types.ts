import { isLocal } from "../types.ts";
import type { Store } from "../store/index.ts";
import type { KnowledgeBase } from "../knowledge/index.ts";

export async function classifyTypes(ids: string[], store: Store, kb: KnowledgeBase) {
  for (const id of ids.filter(isLocal)) await store.setType(id, "concept");
  const external = ids.filter((id) => !isLocal(id));
  if (external.length === 0) return;
  const types = await kb.types(external);
  await store.transaction(async () => {
    for (const [id, type] of types) await store.setType(id, type);
  });
}
