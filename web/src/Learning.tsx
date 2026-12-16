import { useEffect, useState } from "react";
import { Check, LocateFixed, Pencil, RotateCcw } from "lucide-react";
import type { ConceptDetail, ScopeSummary, Unlock, Level } from "../../src/types.ts";
import { date, demo, detail, reject, saveReview, sourceName } from "./api.ts";
import { activityLabel, grade, levelLabel, levelMeaning, levelName, levels, oldLevel } from "./levels.ts";
import { Dialog } from "./Overlays.tsx";

export type Selection = { id: string; label?: string; quoteId?: number; reason?: string };

function Review({
  data,
  summary,
  close,
  refresh,
}: {
  data: ConceptDetail;
  summary: ScopeSummary;
  close: () => void;
  refresh: () => void;
}) {
  const { review, scope } = summary;
  const evidence = data.unlocks.find((u) => u.id === summary.evidenceId && u.speaker === "user");
  const [choice, setChoice] = useState<Level | null>(review?.level ?? null);
  const [note, setNote] = useState(review?.note ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(value: { level: Level; note: string } | null) {
    setBusy(true);
    try {
      await saveReview(data.concept.id, scope, value);
      refresh();
      close();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Dialog
      id="review"
      title="复核这个范围"
      caption={data.label + " · " + scope}
      close={close}
      busy={busy}
      footer={
        <>
          {review && (
            <button className="quiet" disabled={busy} onClick={() => save(null)}>
              <RotateCcw />
              撤回自评
            </button>
          )}
          <button className="action push" onClick={close} disabled={busy}>
            取消
          </button>
          <button
            className="action primary"
            disabled={!choice || busy}
            onClick={() => choice && save({ level: choice, note })}
          >
            保存自评
          </button>
        </>
      }
    >
      <div className="sheet-content">
        {evidence ? (
          <details className="review-excerpt">
            <summary>对照本人原话</summary>
            <blockquote>{evidence.quote}</blockquote>
            {evidence.learning?.support && <blockquote>{evidence.learning.support.userQuote}</blockquote>}
          </details>
        ) : (
          <p>这个范围只有助手提及过，暂无本人表现记录。</p>
        )}
        <fieldset className="level-picker" disabled={busy}>
          <legend>你目前能做到哪一步？</legend>
          {levels.map((l) => (
            <label key={l} className={choice === l ? "selected" : ""}>
              <input
                type="radio"
                name="level"
                value={l}
                checked={l === choice}
                onChange={() => setChoice(l)}
              />
              <span>{grade(l)}</span>
              <strong>{levelName(l)}</strong>
              <small>{levelMeaning[l]}</small>
              {choice === l && <Check />}
            </label>
          ))}
        </fieldset>
        <label className="note">
          补充说明（选填）
          <textarea
            name="note"
            placeholder="在哪个场景用过？"
            rows={2}
            disabled={busy}
            maxLength={2000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <p>自评单独保存，不改变对话证据或点亮进度。</p>
        {error && <p role="alert">{error}</p>}
      </div>
    </Dialog>
  );
}

function Quote({ row: u, primary, flag }: { row: Unlock; primary: boolean; flag: () => void }) {
  const l = u.learning;
  const judgment =
    u.speaker === "assistant"
      ? "本人表现未知"
      : l
        ? levelLabel(l.level)
        : u.legacy
          ? "旧版 · " + oldLevel(u.legacy.level)
          : "未定级";
  return (
    <article className="r-quote">
      <div className="r-byline">
        <strong>{u.speaker === "assistant" ? "助手" : "本人"}</strong>
        <span>
          {sourceName(u.sourceId)} · {u.observedAt ? date(u.observedAt) : "时间未知"}
        </span>
        {primary && <b>地图依据</b>}
      </div>
      <blockquote>{u.quote}</blockquote>
      {l?.support && (
        <>
          <small>补充原话</small>
          <blockquote>{l.support.userQuote}</blockquote>
        </>
      )}
      <div className="r-judgment">
        {judgment}
        {l?.activity && " · " + activityLabel(l.activity)}
        {l?.ideaOrigin && (l.ideaOrigin === "user_first" ? " · 本人先提出" : " · 助手先提出")}
        {l?.nameSource &&
          " · " + { user: "本人说出名称", assistant: "助手给出名称", inferred: "事后匹配名称" }[l.nameSource]}
      </div>
      {u.why && (
        <p>
          <b>对应理由</b>
          {u.why}
        </p>
      )}
      {(l?.reason || u.legacy?.reason) && (
        <p>
          <b>{l ? "判断依据" : "原判断"}</b>
          {l?.reason ?? u.legacy?.reason}
        </p>
      )}
      {u.difference && (
        <p>
          <b>适用边界</b>
          {u.difference}
        </p>
      )}
      {u.confidence === "low" && <p className="caution">术语对应待核对，这条证据未用于点亮。</p>}
      <div className="quote-actions">
        <details>
          <summary>查看出处</summary>
          {u.project && <span>{u.project}</span>}
          <code>
            会话 {u.sessionId}
            <br />
            消息 {u.turnUuid}
            {l?.support && (
              <>
                <br />
                补充 {l.support.turnUuid}
              </>
            )}
          </code>
        </details>
        <button onClick={flag}>对应错了</button>
      </div>
    </article>
  );
}

function Correction({
  data,
  row,
  close,
  changed,
}: {
  data: ConceptDetail;
  row: Unlock;
  close: () => void;
  changed: (last: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const scope = row.learning?.scope;
  const lastInScope = data.unlocks.filter((u) => u.learning?.scope === scope).length === 1;
  const reviewed = data.summaries.some((s) => s.scope === scope && s.review);
  const last = data.unlocks.length === 1;
  async function confirm() {
    setBusy(true);
    try {
      await reject(row.id);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
      return;
    }
    close();
    changed(last);
  }
  return (
    <Dialog
      id="correction"
      title="移除这条对应？"
      busy={busy}
      close={close}
      footer={
        <>
          <button className="action push" disabled={busy} onClick={close}>
            取消
          </button>
          <button className="action danger" disabled={busy} onClick={confirm}>
            确认移除
          </button>
        </>
      }
    >
      <div className="sheet-content">
        <p>移除这段原话与「{data.label}」的关联。再次导入相同引文时会跳过这条对应。</p>
        <blockquote>{row.quote}</blockquote>
        <p>
          {last ? "这是最后一条证据。此概念将从个人记录中移除。" : "其余证据保留，地图会重新计算。"}
          {reviewed && lastInScope && "此范围的最后一条证据移除后，该范围的自评也将移除。"}
        </p>
        {error && <p role="alert">{error}</p>}
      </div>
    </Dialog>
  );
}

export function Evidence({
  selected,
  placed,
  close,
  locate,
  changed,
  fromList,
}: {
  selected: Selection;
  placed: boolean;
  close: () => void;
  locate: () => void;
  changed: (mapChanged: boolean, last: boolean) => void;
  fromList: boolean;
}) {
  const [data, setData] = useState<ConceptDetail>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [edit, setEdit] = useState<ScopeSummary>();
  const [flag, setFlag] = useState<Unlock>();
  useEffect(() => {
    const ctrl = new AbortController();
    setError("");
    detail(selected.id, ctrl.signal)
      .then((result) => {
        if (result?.concept?.id !== selected.id) throw Error("证据与知识点不符");
        if (!ctrl.signal.aborted) setData(result);
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setError(e.message);
      });
    return () => ctrl.abort();
  }, [selected.id, attempt]);
  function update(mapChanged = false, last = false) {
    if (!last) setAttempt((v) => v + 1);
    changed(mapChanged, last);
  }
  const rows = data?.unlocks ?? [];
  const first = rows.find((u) => u.id === selected.quoteId) ?? rows.find((u) => u.id === data?.focusId);
  const groups = new Map<string | undefined, Unlock[]>();
  for (const u of first ? [first, ...rows.filter((v) => v !== first)] : rows) {
    const key = u.learning?.scope;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(u);
  }
  return (
    <Dialog
      id="evidence"
      title={data?.label ?? selected.label ?? "对话证据"}
      caption={
        (demo ? "示例 · " : "") + (placed ? "对话证据" : "未定位 · " + (selected.reason || "仅保留对话记录"))
      }
      close={close}
      footer={
        data &&
        rows.length > 0 && (
          <>
            <span>
              {rows.length} 条证据{groups.size > 1 && " · " + groups.size + " 个范围"}
            </span>
            {fromList && placed ? (
              <button className="quiet" onClick={locate}>
                <LocateFixed />
                在知识球查看
              </button>
            ) : (
              <button className="quiet" onClick={close}>
                {fromList ? "返回记录" : "返回地图"}
              </button>
            )}
          </>
        )
      }
    >
      <div id="evidence-body" tabIndex={0}>
        {error ? (
          <div role="alert">
            {error}{" "}
            <button className="quiet" onClick={() => setAttempt(attempt + 1)}>
              重试
            </button>
          </div>
        ) : !data ? (
          <p role="status">正在读取对话证据…</p>
        ) : !rows.length ? (
          <p role="status">这条记录已没有可回看的证据。</p>
        ) : (
          <>
            {[...groups].map(([scope, observations]) => {
              const s = data.summaries.find((v) => v.scope === scope);
              return (
                <section key={scope ?? "legacy"}>
                  <h3>{scope ?? "旧版记录"}</h3>
                  {!scope && <p>保留旧版四档判断，未换算成六档。</p>}
                  {s && (
                    <div className="scope-line">
                      <span>
                        历史表现 <b>{s.observedLevel ? levelLabel(s.observedLevel) : "未定级"}</b>
                        {s.asOf && s.asOf !== s.lastActivityAt && " · " + date(s.asOf)}
                      </span>
                      {s.lastActivity && (
                        <span>
                          最近一次 · <b>{activityLabel(s.lastActivity)}</b>
                          {s.lastActivityAt && " · " + date(s.lastActivityAt)}
                        </span>
                      )}
                      {s.due && <span title="按上次表现或自评的时间提醒">可回顾</span>}
                      <button className="quiet" onClick={() => setEdit(s)}>
                        <Pencil />
                        {s.review ? "修改自评" : "自评"}
                      </button>
                    </div>
                  )}
                  {s?.review && (
                    <p className="my-review">
                      我的自评 · {levelLabel(s.review.level)} · {date(s.review.reviewedAt)}　{s.review.note}
                    </p>
                  )}
                  {(s?.lastActivity === "conflict" || s?.lastActivity === "forgotten") && (
                    <p>过往表现已保留，当前表现待核对。</p>
                  )}
                  {observations.map((u) => (
                    <Quote
                      key={u.id}
                      row={u}
                      primary={placed && data.focusId === u.id}
                      flag={() => setFlag(u)}
                    />
                  ))}
                </section>
              );
            })}
            {data.legacyReview && (
              <p>
                旧版自评 · {oldLevel(data.legacyReview.level)}　{data.legacyReview.note}
              </p>
            )}
          </>
        )}
      </div>
      {data && edit && (
        <Review data={data} summary={edit} close={() => setEdit(undefined)} refresh={() => update()} />
      )}
      {data && flag && (
        <Correction
          data={data}
          row={flag}
          close={() => setFlag(undefined)}
          changed={(last) => update(true, last)}
        />
      )}
    </Dialog>
  );
}
