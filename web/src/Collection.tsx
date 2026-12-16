import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, LocateFixed, Search, X } from "lucide-react";
import type { CollectionItem, CollectionPage } from "../../src/types.ts";
import {
  collection,
  date,
  demo,
  name,
  num,
  pageSize,
  progress,
  sourceName,
  unplaced,
  type RecordFilter,
} from "./api.ts";
import { levelLabel, levels, reasons } from "./levels.ts";
import { Dialog } from "./Overlays.tsx";
import type { Selection } from "./Learning.tsx";

export interface MapIndex {
  places: Map<string, { fields: string[]; color: string }>;
  fields: { id: string; name: string }[];
  pending: number;
  lit: number;
  visible?: Set<string>;
}
const filters = {
  independent: "本人先提出",
  explore: "追问过",
  demonstrate: "有本人表现",
  assistant: "仅助手提及",
  uncertain: "对应待核",
  due: "可回顾",
  pending: "未定位",
  legacy: "旧版待核",
} as const;

export function initialRecords(params: URLSearchParams, visible: boolean) {
  const tag = params.get("level") || params.get("filter") || "";
  const filter: RecordFilter =
    params.get("panel") === "pending"
      ? "pending"
      : params.get("due") === "1"
        ? "due"
        : Object.hasOwn(filters, tag)
          ? (tag as keyof typeof filters)
          : (levels.find((l) => l === tag) ?? (visible ? "visible" : ""));
  const offset = Number(params.get("offset"));
  return { filter, offset: Number.isSafeInteger(offset) && offset > 0 ? offset : 0 };
}

// Match the excerpt shown in the list to the scope that actually satisfied the search.
function excerpt(row: CollectionItem, query: string) {
  const phrase = query.trim().toLowerCase();
  if (!phrase) return row.quote;
  for (const value of [row.quote, row.learning?.support?.userQuote]) {
    if (!value) continue;
    const at = value.toLowerCase().indexOf(phrase);
    if (at < 0) continue;
    const end = at + phrase.length;
    return (
      <>
        {at > 8 && "…"}
        {value.slice(Math.max(0, at - 8), at)}
        <mark>{value.slice(at, end)}</mark>
        {value.slice(end)}
      </>
    );
  }
  return row.quote;
}

function RecordRow({
  row,
  choose,
  locate,
  place,
  reason,
  query,
}: {
  row: CollectionItem;
  choose: (selection: Selection) => void;
  locate: () => void;
  place?: { color: string };
  reason?: string;
  query: string;
}) {
  const scope = row.learning?.scope;
  const historical = row.summaries.find((s) => s.scope === scope)?.observedLevel;
  const source = (row.speaker === "assistant" ? "助手" : "本人") + " · " + sourceName(row.sourceId);
  const status = !row.learning ? "旧版待核" : historical ? levelLabel(historical) : "仅助手提及";
  return (
    <div className="record-row" data-record={row.conceptId}>
      <button
        className="record-read"
        onClick={() =>
          choose({
            id: row.conceptId,
            label: row.label,
            quoteId: row.id,
            reason,
          })
        }
        aria-haspopup="dialog"
      >
        <span className="record-name">
          <i className={row.lit ? "lit" : ""} style={{ color: place?.color }} />
          <b>{row.label}</b>
          <small>{!place ? reason || "未定位" : row.region ? name(row.region.subfield) : "已定位"}</small>
        </span>
        <span className="record-excerpt">
          <b>
            {scope ?? "旧版记录"}
            {row.summaries.length > 1 && <em> +{row.summaries.length - 1}</em>}
          </b>
          <span>{excerpt(row, query)}</span>
          <small>
            {source}
            {row.project && " · " + row.project} · {row.evidenceCount} 条证据
          </small>
        </span>
        <span className="record-state">
          <span className={row.lit && historical && historical !== "mentioned" ? "observed" : ""}>
            {status}
          </span>
          <small>{row.lastSeenAt ? date(row.lastSeenAt) : "时间未知"}</small>
        </span>
      </button>
      {place ? (
        <button
          className="icon locate"
          title="在知识球查看"
          aria-label={"在知识球查看" + row.label}
          onClick={locate}
        >
          <LocateFixed />
        </button>
      ) : (
        <span className="unplaced">未定位</span>
      )}
    </div>
  );
}

export function Collection({
  index,
  initial,
  revision,
  choose,
  locate,
  close,
  settings,
}: {
  index: MapIndex;
  initial: ReturnType<typeof initialRecords>;
  revision: number;
  choose: (v: Selection) => void;
  locate: (id: string) => void;
  close: () => void;
  settings: () => void;
}) {
  const [page, setPage] = useState<CollectionPage>();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<RecordFilter>(initial.filter);
  const [field, setField] = useState("");
  const [offset, setOffset] = useState(initial.offset);
  const [pending, setPending] = useState<Map<string, string> | null>();
  const [coverage, setCoverage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [retry, setRetry] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const placed = index.places.size;
  const total = placed + index.pending;
  const current = filter === "visible" && !index.visible ? "" : filter;
  const fields = useMemo(
    () => index.fields.filter((f) => [...index.places.values()].some((p) => p.fields.includes(f.id))),
    [index],
  );
  const selectedField = fields.some((f) => f.id === field) ? field : "";
  const active = Boolean(query || current || selectedField);
  const pendingOnly = current === "pending" && index.pending > 0;
  const pool = pendingOnly ? pending : undefined;

  useEffect(() => {
    setPending(undefined);
    setCoverage("");
    const ctrl = new AbortController();
    // Count primary assignments only. Cross-disciplinary areas on the globe
    // can share a concept and would overstate the number of subjects visited.
    if (index.lit)
      progress(ctrl.signal)
        .then(({ fields }) => {
          if (ctrl.signal.aborted) return;
          const visited = fields.filter((f) => f.litSubfields > 0).length;
          const subfields = fields.reduce((n, f) => n + f.litSubfields, 0);
          const total = fields.reduce((n, f) => n + f.totalSubfields, 0);
          if (visited)
            setCoverage(`已点亮记录涉及 ${visited}/${fields.length} 门学科 · ${subfields}/${total} 个子学科`);
        })
        .catch(() => {
          /* A failed optional summary must not block evidence. */
        });
    if (index.pending)
      unplaced(ctrl.signal)
        .then((rows) => {
          if (!ctrl.signal.aborted) setPending(new Map(rows.map((u) => [u.id, reasons[u.reason]])));
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setPending(null);
        });
    return () => ctrl.abort();
  }, [index, retry]);

  useEffect(() => {
    const ctrl = new AbortController();
    setBusy(true);
    setError("");
    if (pendingOnly && pool === undefined) return;
    const timer = window.setTimeout(
      async () => {
        try {
          let ids: string[] | undefined;
          if (pool === null) throw Error("未能读取未定位原因，请重试。");
          if (current === "pending") ids = pool ? [...pool.keys()] : [];
          else if (current === "visible" || selectedField) {
            ids = [...index.places]
              .filter(
                ([id, p]) =>
                  (!selectedField || p.fields.includes(selectedField)) &&
                  (current !== "visible" || index.visible?.has(id)),
              )
              .map(([id]) => id);
          }
          const result = await collection(offset, current, query, ids, ctrl.signal);
          if (ctrl.signal.aborted) return;
          if (!result.items.length && offset) {
            setOffset(Math.max(0, Math.floor((result.total - 1) / pageSize) * pageSize));
            return;
          }
          setPage(result);
        } catch (err) {
          if (!ctrl.signal.aborted) setError((err as Error).message);
        } finally {
          if (!ctrl.signal.aborted) setBusy(false);
        }
      },
      query ? 130 : 0,
    );
    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
  }, [current, selectedField, index, query, offset, retry, revision, pendingOnly, pool]);

  useEffect(() => {
    list.current?.scrollTo(0, 0);
  }, [query, selectedField, current, offset]);
  const reset = () => {
    setQuery("");
    setFilter("");
    setField("");
    setOffset(0);
  };
  const change = (next: RecordFilter) => {
    setFilter(next);
    if (next === "pending") setField("");
    setOffset(0);
  };
  const found = page?.total ?? 0;
  const counts = {
    independent: page?.independentCount,
    uncertain: page?.uncertainCount,
    pending: index.pending,
    legacy: page?.legacyCount,
    due: page?.dueCount,
    assistant: page?.assistantCount,
  };
  return (
    <Dialog
      id="records"
      title={demo ? "示例记录" : "我的记录"}
      close={close}
      caption={
        <>
          {num(total)} 个概念 · 已定位 {num(placed)} · 已点亮 {num(index.lit)}
          {index.pending > 0 && (
            <>
              {" "}
              ·{" "}
              <button
                className="quiet"
                aria-pressed={current === "pending"}
                onClick={() => change(current === "pending" ? "" : "pending")}
              >
                未定位 {num(index.pending)}
              </button>
            </>
          )}
        </>
      }
      action={
        <button className="quiet capture" onClick={settings}>
          {demo ? "切换来源" : "收录对话"}
        </button>
      }
      footer={
        <>
          <span role="status">
            {busy
              ? "查找中…"
              : !found
                ? "0 项"
                : (found > pageSize ? offset + 1 + "–" + (offset + (page?.items.length ?? 0)) + " / " : "") +
                  num(found) +
                  " 项"}
          </span>
          {!active && coverage && (
            <span className="coverage" title="按主要归属统计。仅说明在这些学科中留下过理解及以上的证据。">
              {coverage}
            </span>
          )}
          {active && (
            <button className="quiet" onClick={reset}>
              清空条件
            </button>
          )}
          {found > pageSize && (
            <div className="pager">
              <button
                className="icon"
                aria-label="上一页"
                disabled={busy || !offset}
                onClick={() => setOffset(Math.max(0, offset - pageSize))}
              >
                <ChevronLeft />
              </button>
              <button
                className="icon"
                aria-label="下一页"
                disabled={busy || offset + pageSize >= found}
                onClick={() => setOffset(offset + pageSize)}
              >
                <ChevronRight />
              </button>
            </div>
          )}
        </>
      }
    >
      <div className="record-tools">
        <label>
          <Search />
          <input
            data-initial
            type="search"
            aria-label="搜索我的记录"
            placeholder="搜索概念、范围或原话"
            autoComplete="off"
            value={query}
            maxLength={200}
            onChange={(e) => {
              setQuery(e.target.value);
              setOffset(0);
            }}
          />
          {query && (
            <button
              className="icon"
              aria-label="清空搜索"
              onClick={() => {
                setQuery("");
                setOffset(0);
              }}
            >
              <X />
            </button>
          )}
        </label>
        <select
          value={current}
          aria-label="筛选我的记录"
          onChange={(e) => change(e.target.value as RecordFilter)}
        >
          <option value="">全部记录</option>
          {index.visible && <option value="visible">当前地图筛选 · {index.visible.size}</option>}
          <optgroup label="记录类型">
            {Object.entries(filters).map(([id, text]) => {
              const n = counts[id as keyof typeof counts];
              if (id === "legacy" && !n && id !== current) return null;
              return (
                <option key={id} value={id}>
                  {text}
                  {n != null ? " · " + n : ""}
                </option>
              );
            })}
          </optgroup>
          <optgroup label="历史表现 · 按范围">
            {levels.map((l) => (
              <option key={l} value={l}>
                {l === "mentioned" ? "L1 本人提及" : levelLabel(l)}
                {page ? " · " + page.levelCounts[l] : ""}
              </option>
            ))}
          </optgroup>
        </select>
        <select
          value={selectedField}
          aria-label="按所属学科查找个人记录"
          disabled={current === "pending" || !fields.length}
          onChange={(e) => {
            setField(e.target.value);
            setOffset(0);
          }}
        >
          <option value="">全部学科</option>
          {fields.map((f) => (
            <option value={f.id} key={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </div>
      <div className="record-key">
        <span>知识点</span>
        <span>范围与原话</span>
        <span>表现 · 最近出现</span>
      </div>
      {levels.some((l) => l === current) && (
        <p className="filter-note">按所有表现范围匹配。球上每个概念只显示一个代表范围。</p>
      )}
      {current === "due" && <p className="filter-note">根据上次表现或自评的时间提醒，按需回顾即可。</p>}
      <div className="record-items" ref={list} aria-busy={busy}>
        {error ? (
          <p role="alert">
            {error}{" "}
            <button className="quiet" onClick={() => setRetry(retry + 1)}>
              重试
            </button>
          </p>
        ) : !busy && !found ? (
          <div className="record-zero">
            <h3>{active ? "没有匹配的记录" : "还没有收录对话"}</h3>
            <p>
              {active
                ? "试试其他词或清空筛选条件。"
                : "从一段有趣的 Codex 对话开始，第一条记录会出现在这里。"}
            </p>
            <button className="action" onClick={active ? reset : settings}>
              {active ? "查看全部" : "查看收录方法"}
            </button>
          </div>
        ) : (
          page?.items.map((row) => (
            <RecordRow
              row={row}
              key={row.conceptId}
              choose={choose}
              locate={() => locate(row.conceptId)}
              place={index.places.get(row.conceptId)}
              reason={pending?.get(row.conceptId)}
              query={query}
            />
          ))
        )}
      </div>
    </Dialog>
  );
}
