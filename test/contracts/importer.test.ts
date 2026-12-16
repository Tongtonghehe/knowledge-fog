import { it, expect } from "vitest";
import { createHttpClient } from "../../src/external/index.ts";
import { createWikimedia } from "../../src/knowledge/index.ts";
import { createOpenAlex, indexTaxonomy, type TaxonomyImporter } from "../../src/taxonomy/index.ts";
import { taxonomy } from "../helpers.ts";

export function importerContract(importer: TaxonomyImporter) {
  it("学科树各层编号唯一、父子关系完整，公开快照可重建", async () => {
    const result = await importer.fetch();
    expect(indexTaxonomy(result).size).toBe(252);
    for (const level of ["domains", "fields", "subfields"] as const) {
      const identity = (item: { id: string; nameEn: string }) => [item.id, item.nameEn];
      expect(result[level].map(identity)).toEqual(taxonomy[level].map(identity));
      expect(result[level].every((n) => n.wikidata)).toBe(true);
    }
    expect(indexTaxonomy(result).get("1702")?.field.nameEn).toBe("Computer Science");
  });
}
const http = createHttpClient({ contact: "", mode: "replay" });
importerContract(createOpenAlex(http, createWikimedia(http)));
