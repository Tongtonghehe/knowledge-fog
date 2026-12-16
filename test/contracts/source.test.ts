import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, vi } from "vitest";
import { codex, type SourceAdapter } from "../../src/record/index.ts";
import { fixture } from "../helpers.ts";

export function sourceContract(source: SourceAdapter) {
  describe(source.id, () => {
    it("认领目录内的文件，只保留对话正文，兼容换行和损坏的行", async () => {
      const refs = await source.listSessions({ minIdleMinutes: 0 });
      expect(refs).toHaveLength(1);
      expect(source.refFromPath(refs[0].path)).toEqual(refs[0]);
      expect(source.refFromPath(import.meta.filename)).toBeNull();
      expect(await source.listSessions({ minIdleMinutes: 0, since: new Date("2100-01-01") })).toEqual([]);
      expect(await source.listSessions({ minIdleMinutes: 1e8 })).toEqual([]);
      const log = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        const conv = await source.readSession(refs[0]);
        expect(conv.project).toBe("Studio");
        expect(conv.turns.map((t) => [t.role, t.text])).toEqual([
          ["user", "我想排出最短工期。"],
          ["assistant", "先看工序。"],
          ["user", "两条链都要四天。"],
        ]);
        expect(new Set(conv.turns.map((t) => t.uuid)).size).toBe(3);
        expect(conv.turns[2].uuid).toBe(conv.sessionId + ":9");
        expect(log).not.toHaveBeenCalled();
      } finally {
        log.mockRestore();
      }
    });
  });
}

sourceContract(codex(fixture("codex")));

it("Codex 桌面端保留带顺序的真实输入和问答中的回答，排除自动消息和页面注入", async () => {
  const root = await mkdtemp(join(tmpdir(), "fog-source-"));
  try {
    const dir = join(root, "2026/09/05");
    const id = "00000000-1111-2222-3333-000000000001";
    const path = join(
      dir,
      "rollout-2026-09-05T12-00-00-" + id + "_11111111-1111-2222-3333-000000000002.jsonl",
    );
    const message = (text: string, metadata: unknown = { user_input_order: 0 }) =>
      JSON.stringify({
        type: "response_item",
        metadata,
        payload: { type: "message", role: "user", content: [{ type: "input_text", text }] },
      });
    const body = "示例第一行\u2028下一行\u2029另起一段";
    const reply = JSON.stringify([{ question: "想看哪种颜色？", answer: "松石绿" }]);
    await mkdir(dir, { recursive: true });
    await writeFile(
      path,
      [
        message("<heartbeat>定期检查</heartbeat>"),
        message("<external_codex_apps_open_page>工具注入</external_codex_apps_open_page>", null),
        message("未标记的上下文", { history_sequence: 1 }),
        message(body, { user_input_order: 0, retained_source: { complete: false } }),
        message("<send_user_message_question_reply>\n" + reply + "\n</send_user_message_question_reply>"),
        message("<send_user_message_question_reply>bad"),
        JSON.stringify({
          type: "response_item",
          payload: {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: "<heartbeat>提醒</heartbeat>" }],
          },
        }),
      ].join("\r\n"),
    );
    const source = codex(root);
    const ref = source.refFromPath(path)!;
    expect(ref.sessionId).toBe(id);
    const conv = await source.readSession(ref);
    expect(conv.turns.map((t) => [t.uuid, t.text])).toEqual([
      [id + ":4", body],
      [id + ":5", "松石绿"],
    ]);
    const prior = "## Referenced ChatGPT conversation:\n" +
      JSON.stringify({ text: "旧对话中的话\n## My request:\n这仍是引用" });
    const header = (payload: unknown) => JSON.stringify({ type: "session_meta", payload });
    await writeFile(path, [
      header({ id, source: "vscode", thread_source: "user" }),
      message("# AGENTS.md instructions\n项目说明"),
      message("<recommended_plugins>工具清单</recommended_plugins>"),
      message(prior + "\r\n## My request for Codex:\r\n研究两条不同路径。"),
      message(prior + "\n## My request:\nContinuing from [旧会话](chatgpt-conversation://abc)"),
      message("# Files mentioned by the user:\n文件说明\n## My request: 这是本人写的"),
      message(prior),
      message(prior + "\n## My request:\n混入另一个标记\n## My request:\n边界不明"),
      message("正文提到 ## My request: 这个短语"),
      message("[早先的讨论](chatgpt-conversation://abc) 只保留这句。"),
    ].join("\n"));
    expect((await source.readSession(ref)).turns.map(t => [t.uuid, t.text])).toEqual([
      [id + ":4", "研究两条不同路径。"],
      [id + ":6", "这是本人写的"],
      [id + ":9", "正文提到 ## My request: 这个短语"],
      [id + ":10", "只保留这句。"],
    ]);
    for (const payload of [{ source: { subagent: { thread_spawn: {} } } }, { thread_source: "subagent" }]) {
      await writeFile(path, header(payload) + "\n" + message("任务指令"));
      await expect(source.readSession(ref)).rejects.toThrow("子任务");
    }
    await writeFile(path, header({ id: "another-session" }) + "\n" + message("文本"));
    await expect(source.readSession(ref)).rejects.toThrow("会话头");
    await writeFile(path, "");
    expect((await source.readSession(ref)).turns).toEqual([]);
    await writeFile(path, "{truncated\nnot-json\n");
    await expect(source.readSession(ref)).rejects.toThrow("没有可解析");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
