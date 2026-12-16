import type { SubfieldOption, TaxonomyFile, Region, TaxonomyNode } from "../types.ts";
import type { Store } from "../store/index.ts";
import type { KnowledgeBase } from "../knowledge/index.ts";
import type { RegionClassifier } from "./region/index.ts";
import { classifyTypes } from "./types.ts";

export { indexTopics } from "./topics.ts";
export { displayConcept, regionRules, type RegionClassifier } from "./region/index.ts";
export { createOpenAlex, type TaxonomyImporter } from "./importers/index.ts";

export interface Taxonomy {
  listSubfields(): SubfieldOption[];
  resolveSubfield(id: string | null): string | null;
  region(subfieldId: string): Region;
  fieldOf(subfieldId: string): string;
  domainOf(subfieldId: string): string;
  classifyRegion: RegionClassifier["classify"];
  classifyTypes(ids: string[]): Promise<void>;
}

function byId<T extends TaxonomyNode>(list: T[]) {
  const items = new Map(list.map((n) => [n.id, n]));
  if (!items.size || items.size !== list.length || list.some((n) => !n.id || !n.nameEn))
    throw new Error("学科树含空项或重复编号");
  return items;
}
export function indexTaxonomy(data: TaxonomyFile) {
  const domains = byId(data.domains);
  const fields = byId(data.fields);
  const subfields = byId(data.subfields);
  const regions = new Map<string, Region>();
  for (const field of fields.values()) {
    if (!domains.has(field.domainId)) throw new Error("缺少大领域 " + field.domainId);
  }
  for (const subfield of subfields.values()) {
    const field = fields.get(subfield.fieldId);
    if (!field) throw new Error("缺少领域 " + subfield.fieldId);
    regions.set(subfield.id, { domain: domains.get(field.domainId)!, field, subfield });
  }
  return regions;
}

export function createTaxonomy({
  data,
  store,
  kb,
  classifier,
}: {
  data: TaxonomyFile;
  store: Store;
  kb: KnowledgeBase;
  classifier: RegionClassifier;
}): Taxonomy {
  const regions = indexTaxonomy(data);
  const region = (id: string) => {
    const match = regions.get(id);
    if (!match) throw new Error("未知子领域 " + id);
    return match;
  };
  const fields = [...regions.values()].map(({ subfield, field }) => ({
    id: subfield.id,
    nameEn: subfield.nameEn,
    fieldNameEn: field.nameEn,
  }));
  return {
    listSubfields: () => fields,
    resolveSubfield: (id) => (id && regions.has(id) ? id : null),
    region,
    fieldOf: (id) => region(id).field.id,
    domainOf: (id) => region(id).domain.id,
    classifyRegion: (input) => classifier.classify(input),
    classifyTypes: (ids) => classifyTypes(ids, store, kb),
  };
}
export {
  checkRelations,
  isPainted,
  topicList,
  wikiProfile,
  publicRelations,
  type Relation,
  type RelationGraph,
  type Profile,
} from "./relations.ts";
export { assign, explore, relationMap } from "./expansion.ts";
