import type {
  CollectionFilter,
  CollectionPage,
  ConceptDetail,
  Level,
  MapView,
  RewardState,
  TaxonomyNode,
} from "../../src/types.ts";

import { levels } from "./levels.ts";

const params = new URLSearchParams(location.search);
const localPage = ["/", "/index.html"].includes(location.pathname);
const source = params.get("source") ?? (localPage ? (params.get("demo") === "1" ? "demo" : "personal") : "");
export const origin =
  (source === "demo" || source === "personal") && /^https?:$/.test(location.protocol) ? source : null;
export const demo = origin === "demo";
const api = demo ? "/api/demo" : "/api";

async function request<T>(path: string, signal?: AbortSignal, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(path, {
    signal,
    method,
    cache: "no-store",
    ...(body === undefined
      ? {}
      : {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
  });
  if (!response.ok)
    throw new Error(
      response.status === 404 ? "这条记录已失效，请刷新数据。" : "操作未完成，请确认本机服务正在运行。",
    );
  return response.status === 204 ? (undefined as T) : response.json();
}

export const progress = (signal: AbortSignal) => request<RewardState>(api + "/rewards", signal);
export const projectInfo = (signal: AbortSignal) =>
  request<{ project: string; dataDir: string; version: string }>("/api/agent", signal);
export const detail = (id: string, signal: AbortSignal) =>
  request<ConceptDetail>(api + "/concepts/" + encodeURIComponent(id), signal);
export const unplaced = (signal: AbortSignal) => request<MapView["unplaced"]>(api + "/map/unplaced", signal);
export const reject = (id: number) => request<void>(api + "/unlocks/" + id + "/reject", undefined, "POST");
export const saveReview = (id: string, scope: string, value: { level: Level; note: string } | null) =>
  request<void>(
    api + "/concepts/" + encodeURIComponent(id) + "/review",
    undefined,
    value ? "PUT" : "DELETE",
    { scope, ...value },
  );

export type RecordFilter = "" | "due" | "pending" | "visible" | Level | CollectionFilter;
export const pageSize = 36;
export function collection(
  offset: number,
  filter: RecordFilter,
  q: string,
  ids: string[] | undefined,
  signal: AbortSignal,
) {
  const params = new URLSearchParams({ limit: String(pageSize), offset: String(offset) });
  if (filter === "due") params.set("due", "1");
  else if (levels.includes(filter as Level)) params.set("level", filter);
  else if (filter && filter !== "pending" && filter !== "visible") params.set("filter", filter);
  return request<CollectionPage>(api + "/unlocks/search?" + params, signal, "POST", { q: q.trim(), ids });
}
export const name = (entry: TaxonomyNode) => entry.nameZh || entry.nameEn;
const day = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" });
export const date = (value: string) => day.format(new Date(value));
const sources: Record<string, string> = { codex: "Codex", host: "宿主", sample: "示例" };
export const sourceName = (id: string) => (Object.hasOwn(sources, id) ? sources[id] : id);
export const num = (value: number) => new Intl.NumberFormat("zh-CN").format(value);
