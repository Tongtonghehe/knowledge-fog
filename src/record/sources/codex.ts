import { jsonlSource, textBlocks, type Row } from "./jsonl.ts";

const uuid = "[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}";
// Some resumed threads have a second id after an underscore. The first is the session id.
const rollout = new RegExp("^rollout-.+?-(" + uuid + ")(?:_" + uuid + ")?\\.jsonl$", "i");

function replies(text: string) {
  const inner = text.match(
    /^<send_user_message_question_reply>\s*([\s\S]*?)\s*<\/send_user_message_question_reply>\s*$/,
  )?.[1];
  if (!inner) return "";
  try {
    const entries = JSON.parse(inner);
    if (!Array.isArray(entries)) return "";
    return entries.flatMap((item) => (typeof item?.answer === "string" ? [item.answer] : [])).join("\n");
  } catch {
    return "";
  }
}

// Desktop can encode a quoted conversation, a file list and a short request
// as a single user message. Only the request is attributable to the speaker.
const background = /^(?:# Files mentioned by the user|## Referenced ChatGPT conversation):/i;
const continuation = /^(?:Continuing from\s+)?\[[^\]\n]*\]\(chatgpt-conversation:\/\/[^\s)]+\)\s*/i;
const injected = /^(?:# AGENTS\.md instructions\b|<(?:(?:external_codex_apps|heartbeat)[\w-]*|recommended_plugins|environment_context|permissions|instructions|system-reminder|turn_aborted|subagent_notification|collaboration_mode|skill|app-context|in-app-browser-context|developer_instructions)\b)/i;

export function codexUserText(block: string): string {
  let text = block.trimStart();
  if (background.test(text)) {
    // Headers in serialized prior messages have escaped newlines. An absent
    // or ambiguous boundary must not make the whole attachment eligible.
    const markers = [...text.matchAll(/(?:^|\n)## My request(?: for Codex)?:[ \t]*/gi)];
    if (markers.length !== 1) return "";
    const mark = markers[0];
    block = text.slice(mark.index + mark[0].length).replace(/^\r?\n/, "");
    text = block.trimStart();
    if (background.test(text)) return "";
  }
  if (continuation.test(text)) {
    block = text = text.replace(continuation, "");
    if (background.test(text)) return "";
  }
  if (text.startsWith("<send_user_message_question_reply")) return replies(text);
  return injected.test(text) ? "" : block;
}

function userText(payload: Row) {
  const blocks = textBlocks(payload.content, "input_text");
  // Conservative fallback for bundled metadata and replayed context.
  if (payload.metadata != null || blocks.length > 16) return "";
  return blocks.map(codexUserText).filter(Boolean).join("\n");
}

export const codex = (root: string) =>
  jsonlSource({
    id: "codex",
    root,
    depth: 3,
    match(parts) {
      if (!/^\d{4}\/\d{2}\/\d{2}$/.test(parts.slice(0, 3).join("/"))) return null;
      return parts[3].match(rollout)?.[1] ?? null;
    },
    decode(row, fallback, sessionId) {
      const p = row.payload as Row | undefined;
      if (!p) return {};
      if (row.type === "session_meta") {
        const source = p.source;
        if (
          [source, p.thread_source].some((value) =>
            value === "subagent" || (value && typeof value === "object" && "subagent" in value)
          )
        )
          throw new Error("子任务中的指令不能当作本人发言，请选择主会话");
        const id = p.id ?? p.session_id;
        if (id != null && (typeof id !== "string" || id.toLowerCase() !== sessionId.toLowerCase()))
          throw new Error("会话头与文件编号不一致");
        return typeof p.cwd === "string" ? { cwd: p.cwd } : {};
      }
      if (
        row.type !== "response_item" ||
        p.type !== "message" ||
        (p.role !== "user" && p.role !== "assistant")
      )
        return {};
      // Current desktop records put metadata on both real input and injected context.
      // Explicit input ordering distinguishes genuine turns from most environment blocks.
      const meta = row.metadata as Row | undefined;
      if (p.role === "user" && meta != null && !Number.isInteger(meta.user_input_order)) return {};
      const text = p.role === "user" ? userText(p) : textBlocks(p.content, "output_text").join("\n");
      if (/^\s*<heartbeat\b/i.test(text)) return {};
      return {
        turn: { uuid: String(p.id ?? fallback), role: p.role, text, at: String(row.timestamp ?? "") },
      };
    },
  });
