import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, BookOpen, Check, Copy, RefreshCw, X } from "lucide-react";
import { demo, projectInfo } from "./api.ts";

export function Dialog({
  id,
  title,
  caption,
  close,
  children,
  footer,
  busy,
  action,
}: {
  id: string;
  title: string;
  caption?: ReactNode;
  close: () => void;
  children: ReactNode;
  footer?: ReactNode;
  busy?: boolean;
  action?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    el.querySelector<HTMLElement>("[data-initial]")?.focus({ preventScroll: true });
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="sheet"
      id={id}
      aria-labelledby={id + "-title"}
      onCancel={(e) => {
        // A review is nested inside its evidence dialog. Escape should only
        // dismiss the topmost dialog, even when React propagates cancel.
        e.stopPropagation();
        e.preventDefault();
        if (!busy) close();
      }}
      onClick={(e) => {
        if (e.target !== e.currentTarget || busy) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
      }}
    >
      <div className="sheet-heading">
        <div>
          <h2 id={id + "-title"}>{title}</h2>
          {caption && <div className="sheet-caption">{caption}</div>}
        </div>
        {action}
        <button
          className="icon"
          disabled={busy}
          aria-label={id === "evidence" ? "关闭证据" : "关闭" + title}
          onClick={close}
        >
          <X size={17} />
        </button>
      </div>
      {children}
      {footer && <footer>{footer}</footer>}
    </dialog>
  );
}

function Command({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button
      className="action"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
        } catch {
          window.prompt("请复制这段内容", value);
        }
      }}
    >
      {copied ? <Check /> : <Copy />}
      <span aria-live="polite">{copied ? "已复制" : label}</span>
    </button>
  );
}

export function Sources({
  close,
  guide,
  refresh,
}: {
  close: () => void;
  guide: () => void;
  refresh: () => Promise<void>;
}) {
  const [workspace, setWorkspace] = useState<Awaited<ReturnType<typeof projectInfo>>>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    projectInfo(ctrl.signal)
      .then((d) => {
        if (!d.dataDir || !d.project) throw Error();
        if (!ctrl.signal.aborted) setWorkspace(d);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setError("无法确认数据目录，请检查本机服务。");
      });
    return () => ctrl.abort();
  }, [attempt]);
  const dir = workspace?.dataDir ?? "";
  const prefix = "FOG_DATA_DIR='" + dir.replaceAll("'", "'\\''") + "' ";
  const prompt = `请在本机「${workspace?.project}」目录读取 dist/plugins/knowledge-fog/SKILL.md，使用 ./fog 和当前 Codex 离线识别。每次运行 ./fog 前都要将环境变量 FOG_DATA_DIR 设为 ${JSON.stringify(dir)}。仅收录本次指定对话里确实触及、能对应前人研究或专业文献的知识。背景、交付要求与缺乏对应的想法跳过，允许零条。分清发言人，核对原话和表现范围，不读取其他会话。为本次新收录且待分类的词条按技能补充关系，保留仍成立的学科归属，回查后报告变化。`;
  async function reload() {
    setBusy(true);
    setError("");
    try {
      await refresh();
      close();
    } catch {
      setError("未能刷新，已保留原来的地图。请重试。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      id="settings"
      title="设置与帮助"
      close={close}
      busy={busy}
      footer={
        <>
          <button className="quiet" disabled={busy} onClick={guide}>
            <BookOpen />
            如何读图
          </button>
          <button className="action primary" disabled={busy} onClick={reload}>
            <RefreshCw />
            {busy ? "读取中…" : "刷新数据"}
          </button>
        </>
      }
    >
      <div className="sheet-content">
        <h3>数据来源</h3>
        <div className="source-choice">
          <a href="/" aria-current={!demo ? "page" : undefined}>
            个人记录{!demo ? <Check /> : <ArrowRight />}
          </a>
          <a href="/?demo=1" aria-current={demo ? "page" : undefined}>
            示例记录{demo ? <Check /> : <ArrowRight />}
          </a>
        </div>
        <p>
          {demo
            ? "正在使用合成示例。修改只在本次服务中保留，不会写入个人库。"
            : "对话证据和自评保存在本机。切换到示例可以试用自评和纠错。"}
        </p>
        <div className="section-rule" />
        <h3>用 Codex 收录对话</h3>
        {demo ? (
          <p>先切换到个人记录，再复制收录请求。</p>
        ) : workspace ? (
          <>
            <p>把请求粘贴到想收录的 Codex 对话中。完成后刷新地图即可查看变化。</p>
            <Command value={prompt} label="复制收录请求" />
            <details>
              <summary>查看请求和本地路径</summary>
              <p translate="no">{prompt}</p>
              <Command value={prefix + "./fog recent --limit 10 --evidence"} label="复制查看命令" />
            </details>
          </>
        ) : (
          !error && <p role="status">正在确认本机目录…</p>
        )}
        {error && (
          <p role="alert">
            {error}{" "}
            {!workspace && (
              <button
                className="quiet"
                onClick={() => {
                  setError("");
                  setAttempt(attempt + 1);
                }}
              >
                重试
              </button>
            )}
          </p>
        )}
        {workspace && <small>知识迷雾 · v{workspace.version}</small>}
      </div>
    </Dialog>
  );
}
