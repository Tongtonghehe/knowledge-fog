import type { Concept, ConceptAssessment, MapView, TaxonomyFile } from "../types.ts";
import type { KnowledgeBase } from "../knowledge/index.ts";
import type { Store } from "../store/index.ts";
import type { Taxonomy } from "../taxonomy/index.ts";
import type { Layout } from "./layout/index.ts";
import { ensureNeighbors } from "./neighbors.ts";
import { view, type MapRecords } from "./view.ts";

export { checkGuide, pool, visibleGuides } from "./guides.ts";
export { createSpiralLayout, type Layout } from "./layout/index.ts";
export interface MapDependencies {
  store: Store;
  kb: KnowledgeBase;
  taxonomy: Taxonomy;
  layout: Layout;
  data: TaxonomyFile;
  references?: Map<string, Concept>;
  cacheDays: number;
  warn: (message: string) => void;
}
export interface MapService {
  ensureNeighbors(ids: string[], progress?: (message: string) => void): Promise<void>;
  buildLayout(): GeoJSON.FeatureCollection;
  view(states: Map<string, ConceptAssessment>, loaded?: MapRecords): Promise<MapView>;
}
export function createMapService(deps: MapDependencies): MapService {
  const geojson = deps.layout.build(deps.data);
  return {
    ensureNeighbors: (ids, progress) => ensureNeighbors(ids, deps, progress),
    buildLayout: () => geojson,
    view: (states, loaded) => view(deps.store, deps.layout, states, deps.references, loaded),
  };
}
