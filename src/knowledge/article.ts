import type { HttpClient } from "../external/index.ts";

interface Result {
  title: string;
  missing?: boolean;
  lastrevid: number;
  extract?: string;
  categories?: { title: string }[];
  pageprops?: { wikibase_item?: string; disambiguation?: string };
}

export interface Article {
  id: string;
  title: string;
  revision: number;
  categories: string[];
  intro: string;
}

// Fetch only the explicitly requested public articles. A category is a lead,
// never an instruction to recursively import everything in its parent tree.
export async function articleEvidence(http: HttpClient, titles: string[]) {
  const records: Article[] = [];
  for (let at = 0; at < titles.length; at += 8) {
    const batch = titles.slice(at, at + 8);
    if (
      batch.some(
        (t) => !t.trim() || t.includes("|") || [...t].some((c) => c.charCodeAt(0) < 32) || t.length > 180,
      )
    )
      throw new Error("需要明确的英文百科词条名");
    const params = new URLSearchParams({
      action: "query",
      format: "json",
      formatversion: "2",
      redirects: "1",
      prop: "pageprops|categories|info|extracts",
      exintro: "1",
      explaintext: "1",
      exlimit: "max",
      ppprop: "wikibase_item|disambiguation",
      clshow: "!hidden",
      cllimit: "max",
      titles: batch.join("|"),
    });
    const pages = new Map<string, Result>();
    const aliases = new Map<string, string>();
    const seen = new Set<string>();
    let more: Record<string, string> = {};
    for (;;) {
      const url =
        "https://en.wikipedia.org/w/api.php?" +
        new URLSearchParams({ ...Object.fromEntries(params), ...more });
      if (seen.has(url) || seen.size > 15) throw new Error("百科分页异常");
      seen.add(url);
      const { query, error, ...rest } = await http.getJson<{
        query?: {
          pages: Result[];
          redirects?: { from: string; to: string }[];
          normalized?: { from: string; to: string }[];
        };
        error?: { code: string };
        continue?: Record<string, string>;
      }>(url);
      if (!query) throw new Error(error?.code ?? "百科没有返回词条");
      for (const item of [...(query.normalized ?? []), ...(query.redirects ?? [])])
        aliases.set(item.from, item.to);
      for (const p of query.pages) {
        const prev = pages.get(p.title);
        pages.set(p.title, {
          ...prev,
          ...p,
          categories: [...(prev?.categories ?? []), ...(p.categories ?? [])],
        });
      }
      if (!rest.continue) break;
      more = rest.continue;
    }
    for (const title of batch) {
      let name = title;
      for (let i = 0; i < 5 && aliases.has(name); i++) name = aliases.get(name)!;
      const p = pages.get(name);
      if (!p?.pageprops?.wikibase_item || p.pageprops.disambiguation !== undefined || !p.lastrevid)
        throw new Error("词条缺失或消歧 " + title);
      records.push({
        id: p.pageprops.wikibase_item,
        title: p.title,
        revision: p.lastrevid,
        categories: [...new Set((p.categories ?? []).map((c) => c.title.replace(/^Category:/, "")))].sort(),
        intro: (p.extract ?? "").replace(/\s+/g, " ").trim(),
      });
    }
  }
  return records;
}

// One step up is useful for orientation. Avoid unrestricted category recursion
// and never interpret these editorial navigation links as strict subtyping.
export async function categoryParents(http: HttpClient, categories: string[]) {
  const names = [...new Set(categories)].sort();
  const result: Record<string, string[]> = {};
  for (let i = 0; i < names.length; i += 24) {
    const params = new URLSearchParams({
      action: "query",
      format: "json",
      formatversion: "2",
      prop: "categories",
      clshow: "!hidden",
      cllimit: "max",
      titles: names
        .slice(i, i + 24)
        .map((name) => "Category:" + name)
        .join("|"),
    });
    const { query, ...rest } = await http.getJson<{ query?: { pages: Result[] }; continue?: unknown }>(
      "https://en.wikipedia.org/w/api.php?" + params,
    );
    if (!query || rest.continue) throw new Error("上级分类请求不完整，请减少每批数量");
    for (const page of query.pages)
      result[page.title.slice(9)] = (page.categories ?? []).map((p) => p.title.slice(9)).sort();
  }
  return result;
}
