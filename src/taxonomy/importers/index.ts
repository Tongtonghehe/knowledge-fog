import type { TaxonomyFile } from "../../types.ts";
export interface TaxonomyImporter {
  fetch(): Promise<TaxonomyFile>;
}
export { createOpenAlex } from "./openalex.ts";
