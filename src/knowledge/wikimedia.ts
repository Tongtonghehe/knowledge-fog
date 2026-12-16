import { z } from "zod";
import { readJson } from "../config.ts";
import type { HttpClient } from "../external/index.ts";
import type { ConceptType } from "../types.ts";
import type { KnowledgeBase, Labels, Resolution } from "./index.ts";

interface Page {
  title: string;
  pageprops?: { wikibase_item?: string; disambiguation?: string };
  links?: { title: string }[];
}
interface ResponseData {
  query?: { pages?: Page[]; search?: { title: string }[] };
  continue?: Record<string, string>;
  error?: { code: string };
}
const rootList = z.array(
  z.object({
    qid: z.string().regex(/^Q\d+$/),
    type: z.enum(["concept", "discipline", "person", "work", "organization", "place"]),
  }),
);
const wikipedia = "https://en.wikipedia.org/w/api.php?";
const wikidata = "https://www.wikidata.org/w/api.php?";
const common = { action: "query", format: "json", formatversion: "2", redirects: "1" };
const ppprop = "wikibase_item|disambiguation";
function batches(ids: string[], size: number) {
  const keys = [...new Set(ids)];
  if (keys.some((id) => !/^Q\d+$/.test(id))) throw new Error("无效的 Wikidata 编号");
  const result = [];
  for (let i = 0; i < keys.length; i += size) result.push(keys.slice(i, i + size));
  return result;
}

export function createWikimedia(http: HttpClient): KnowledgeBase {
  const roots = rootList.parse(readJson("config/type-roots.json"));
  async function query(params: Record<string, string>) {
    const data = await http.getJson<ResponseData>(wikipedia + new URLSearchParams({ ...common, ...params }));
    if (data.error) throw new Error("Wikipedia: " + data.error.code);
    return data;
  }

  async function lookup(title: string): Promise<Resolution> {
    const result = await query({ titles: title, prop: "pageprops", ppprop });
    const page = result.query?.pages?.[0];
    const props = page?.pageprops;
    if (props?.disambiguation !== undefined) return { status: "disambiguation" };
    return props?.wikibase_item && page
      ? { status: "ok", title: page.title, id: props.wikibase_item }
      : { status: "missing" };
  }

  return {
    async resolve({ termEn, titleGuess }) {
      const result = await lookup(titleGuess);
      if (result.status !== "missing") return result;
      // Search rank is not evidence of identity. Accept only an explicit title
      // or its redirect, including when a narrower name is tried second.
      return termEn !== titleGuess ? lookup(termEn) : result;
    },
    async labels(ids) {
      type Entity = { labels?: Record<string, { value: string }> };
      const labels = new Map<string, Labels>();
      for (const batch of batches(ids, 50)) {
        const url =
          wikidata +
          new URLSearchParams({
            action: "wbgetentities",
            format: "json",
            ids: batch.join("|"),
            props: "labels",
            languages: "zh-cn|zh-hans|zh|en",
            languagefallback: "1",
          });
        const { entities } = await http.getJson<{ entities: Record<string, Entity> }>(url);
        if (!entities) throw new Error("Wikidata 未返回标签");
        for (const id of batch) {
          const l = entities[id]?.labels;
          const zh = [l?.["zh-cn"], l?.["zh-hans"], l?.zh].find(
            (item) => item && /\p{Script=Han}/u.test(item.value),
          );
          labels.set(id, { zh: zh?.value ?? null, en: l?.en?.value ?? null });
        }
      }
      return labels;
    },
    async neighbors(concept) {
      const title = concept.enTitle;
      if (!title) return [];
      const pages = new Map<string, Page>();
      let next: ResponseData["continue"];
      do {
        const result = await query({
          generator: "links",
          titles: title,
          gplnamespace: "0",
          gpllimit: "max",
          prop: "pageprops|links",
          ppprop,
          pltitles: title,
          pllimit: "max",
          ...next,
        });
        for (const p of result.query?.pages ?? []) {
          const before = pages.get(p.title);
          pages.set(p.title, {
            title: p.title,
            pageprops: { ...before?.pageprops, ...p.pageprops },
            links: p.links?.length ? p.links : before?.links,
          });
        }
        next = result.continue;
      } while (next);
      const found = new Map<string, string>();
      for (const page of pages.values()) {
        const id = page.pageprops?.wikibase_item;
        if (id && id !== concept.id && page.links?.length && page.pageprops?.disambiguation === undefined)
          found.set(id, page.title);
      }
      return Array.from(found, ([id, title]) => ({ id, title }));
    },
    async types(ids) {
      type Row = { item: { value: string }; root: { value: string } };
      const types = new Map<string, ConceptType>();
      for (const batch of batches(ids, 200)) {
        const values = (ids: string[]) => ids.map((id) => "wd:" + id).join(" ");
        const query = `SELECT ?item ?root WHERE { VALUES ?item { ${values(batch)} } VALUES ?root { ${values(roots.map((r) => r.qid))} } ?item wdt:P31/wdt:P279* ?root . }`;
        const url = "https://query.wikidata.org/sparql?query=" + encodeURIComponent(query);
        const result = await http.getJson<{ results: { bindings: Row[] } }>(url, {
          accept: "application/sparql-results+json",
        });
        const hits = new Set(
          result.results.bindings.map(
            (r) => r.item.value.split("/").pop() + ":" + r.root.value.split("/").pop(),
          ),
        );
        for (const id of batch)
          types.set(id, roots.find((r) => hits.has(id + ":" + r.qid))?.type ?? "concept");
      }
      return types;
    },
    url: (c) =>
      c.enTitle
        ? "https://en.wikipedia.org/wiki/" + encodeURIComponent(c.enTitle.replaceAll(" ", "_"))
        : null,
  };
}
