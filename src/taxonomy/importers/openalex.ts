import type { HttpClient } from "../../external/index.ts";
import type { KnowledgeBase } from "../../knowledge/index.ts";
import type { TaxonomyImporter } from "./index.ts";

type Ref = { id: string };
type Item = Ref & {
  display_name: string;
  ids?: { wikidata?: string };
  domain: Ref;
  field: Ref;
};
const id = (o: Ref) => o.id.split("/").pop()!;
const convert = (o: Item) => ({
  id: id(o),
  nameEn: o.display_name,
  nameZh: null as string | null,
  wikidata: o.ids?.wikidata?.split("/").pop() || null,
});

export function createOpenAlex(http: HttpClient, kb: Pick<KnowledgeBase, "labels">): TaxonomyImporter {
  async function list(resource: string, size?: number) {
    const items: Item[] = [];
    for (let page = 1; ; page++) {
      const url =
        "https://api.openalex.org/" +
        resource +
        (size ? "?per-page=" + size : "") +
        (page > 1 ? "&page=" + page : "");
      const { results, meta } = await http.getJson<{ results: Item[]; meta: { count: number } }>(url);
      if (!results.length) throw new Error("OpenAlex 学科数据不完整");
      items.push(...results);
      if (items.length >= meta.count) break;
      if (!size) throw new Error("OpenAlex 大领域需要分页");
    }
    return items.sort((a, b) => Number(id(a)) - Number(id(b)));
  }
  return {
    async fetch() {
      const domains = (await list("domains")).map(convert);
      const fields = (await list("fields", 50)).map((o) => ({ ...convert(o), domainId: id(o.domain) }));
      const subfields = (await list("subfields", 200)).map((o) => ({ ...convert(o), fieldId: id(o.field) }));
      const nodes = [...domains, ...fields, ...subfields];
      const labels = await kb.labels(nodes.flatMap((n) => (n.wikidata ? [n.wikidata] : [])));
      for (const n of nodes) if (n.wikidata) n.nameZh = labels.get(n.wikidata)?.zh ?? null;
      return { fetchedAt: new Date().toISOString(), domains, fields, subfields };
    },
  };
}
