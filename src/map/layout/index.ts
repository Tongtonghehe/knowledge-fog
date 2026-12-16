import type { Concept, LngLat, TaxonomyFile } from "../../types.ts";

export interface Layout {
  build(taxonomy: TaxonomyFile): GeoJSON.FeatureCollection;
  place(concept: Concept): LngLat;
}
export { createSpiralLayout } from "./spiral-voronoi.ts";
