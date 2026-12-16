import { jsonlSource, textBlocks, type Row } from "./jsonl.ts";

export const claudeCode = (root: string) =>
  jsonlSource({
    id: "claude-code",
    root,
    depth: 1,
    match: (parts) => (parts[1].replace(/\.jsonl$/, "") !== parts[1] ? parts[1].slice(0, -6) : null),
    decode(row, fallback) {
      const cwd = typeof row.cwd === "string" ? row.cwd : undefined;
      if (
        row.isMeta === true ||
        row.isSidechain === true ||
        (row.type !== "user" && row.type !== "assistant")
      )
        return { cwd };
      const content = (row.message as Row | undefined)?.content;
      const blocks =
        typeof content === "string" && row.type === "user" ? [content] : textBlocks(content, "text");
      const text = blocks.filter((s) => !s.trimStart().startsWith("<system-reminder>")).join("\n");
      return {
        cwd,
        turn: { uuid: String(row.uuid ?? fallback), role: row.type, text, at: String(row.timestamp ?? "") },
      };
    },
  });
