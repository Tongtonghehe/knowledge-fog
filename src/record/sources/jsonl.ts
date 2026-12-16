import { createReadStream, realpathSync, statSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { basename, isAbsolute, join, relative, sep } from "node:path";
import type { SessionRef, Turn } from "../../types.ts";
import type { SourceAdapter } from "./index.ts";

export type Row = Record<string, unknown>;
export interface Decoded {
  cwd?: string;
  turn?: Turn;
}
export function textBlocks(content: unknown, type: string) {
  if (!Array.isArray(content)) return [];
  return content.filter((b) => b?.type === type && typeof b.text === "string").map((b) => String(b.text));
}

// Readline also splits on U+2028/U+2029. These are valid inside a JSON string.
// Split only at LF (JSON.parse accepts the CR in CRLF). Keep large tool output in chunks.
async function* jsonLines(path: string) {
  const parts: string[] = [];
  for await (const chunk of createReadStream(path, "utf8")) {
    const rows = chunk.split("\n");
    for (let i = 0; i < rows.length - 1; i++) {
      parts.push(rows[i]);
      yield parts.join("");
      parts.length = 0;
    }
    parts.push(rows.at(-1)!);
  }
  if (parts.length) yield parts.join("");
}

export function jsonlSource(config: {
  id: string;
  root: string;
  depth: number;
  match(parts: string[]): string | null;
  decode(row: Row, fallback: string, sessionId: string): Decoded;
}): SourceAdapter {
  const { id, root } = config;
  function refFromPath(path: string): SessionRef | null {
    try {
      const actual = realpathSync(path);
      const rel = relative(realpathSync(root), actual);
      if (isAbsolute(rel) || rel.startsWith(".." + sep)) return null;
      const parts = rel.split(sep);
      if (parts.length !== config.depth + 1) return null;
      const sessionId = config.match(parts);
      if (!sessionId) return null;
      const stat = statSync(actual);
      return stat.isFile() ? { sourceId: id, sessionId, path: actual, mtime: stat.mtime } : null;
    } catch {
      return null;
    }
  }
  return {
    id,
    refFromPath,
    async listSessions({ since, minIdleMinutes }) {
      const cutoff = Date.now() - minIdleMinutes * 60_000;
      const refs: SessionRef[] = [];
      async function visit(dir: string, depth: number) {
        const entries = await readdir(dir, { withFileTypes: true }).catch(
          (error: NodeJS.ErrnoException) => {
            if (error.code !== "ENOENT") console.warn("无法枚举会话目录", dir, error.code);
            return [];
          },
        );
        for (const e of entries) {
          const path = join(dir, e.name);
          if (depth && e.isDirectory()) await visit(path, depth - 1);
          if (depth || !e.isFile() || !e.name.endsWith(".jsonl")) continue;
          const ref = refFromPath(path);
          if (ref && ref.mtime.getTime() <= cutoff && (!since || ref.mtime >= since)) refs.push(ref);
        }
      }
      await visit(root, config.depth);
      return refs;
    },
    async readSession(ref) {
      const turns: Turn[] = [];
      let project = null;
      let lineNumber = 0,
        valid = 0,
        malformed = 0;
      for await (const line of jsonLines(ref.path)) {
        lineNumber++;
        if (!line.trim()) continue;
        let row: Row;
        try {
          row = JSON.parse(line);
          if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error();
          valid++;
        } catch {
          malformed++;
          continue;
        }
        const fallback = ref.sessionId + ":" + (row.ordinal ?? lineNumber);
        const { cwd, turn } = config.decode(row, fallback, ref.sessionId);
        if (cwd && typeof cwd === "string") project ??= basename(cwd.replaceAll("\\", "/")) || null;
        if (turn?.text.trim()) turns.push(turn);
      }
      if (malformed && !valid) throw new Error("没有可解析的 JSON 记录");
      if (malformed) console.warn(`${id}/${ref.sessionId} 跳过 ${malformed} 行无效 JSON`);
      return { sourceId: id, sessionId: ref.sessionId, project, turns };
    },
  };
}
