import type { Taxonomy } from "../taxonomy/index.ts";
import {
  isVisible,
  qualifies,
  UNCLASSIFIED,
  type Concept,
  type Unlock,
  type RewardState,
} from "../types.ts";

export function compute({
  unlocks,
  concepts,
  taxonomy,
}: {
  unlocks: Unlock[];
  concepts: Concept[];
  taxonomy: Taxonomy;
}): RewardState {
  const first = new Map<string, string | null>();
  for (const u of unlocks) {
    const seen = first.get(u.conceptId);
    if (qualifies(u) && (!first.has(u.conceptId) || (u.observedAt && (!seen || u.observedAt < seen))))
      first.set(u.conceptId, u.observedAt);
  }
  const subfields = new Map<string, RewardState["subfields"][number]>();
  for (const c of concepts) {
    const at = first.get(c.id);
    if (at === undefined || !isVisible(c)) continue;
    const subfieldId = c.subfieldId ?? UNCLASSIFIED;
    const item = subfields.get(subfieldId) ?? { subfieldId, litConcepts: 0, firstLitAt: at };
    item.litConcepts++;
    if (at && (!item.firstLitAt || at < item.firstLitAt)) item.firstLitAt = at;
    subfields.set(subfieldId, item);
  }
  const fields = new Map<string, RewardState["fields"][number]>();
  for (const { id } of taxonomy.listSubfields()) {
    const fieldId = taxonomy.fieldOf(id);
    const item = fields.get(fieldId) ?? { fieldId, litSubfields: 0, totalSubfields: 0 };
    item.totalSubfields++;
    if (subfields.has(id)) item.litSubfields++;
    fields.set(fieldId, item);
  }
  return { fields: [...fields.values()], subfields: [...subfields.values()] };
}
