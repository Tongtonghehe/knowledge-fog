import { mkdir, readFile, readdir, link, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { isAtlasId } from "../types.ts";

// Append-only local snapshots. An atomic link publishes a complete version,
// and refuses a second writer who started from the same revision.
export function relationFiles(directory?: string) {
  const root = directory ? join(directory, "relations") : null;
  const memory: Record<string, unknown[]> = {};
  const name = (id: string) => {
    if (!isAtlasId(id)) throw new Error("无效的概念编号");
    return join(root ?? "", id);
  };
  async function read(id: string): Promise<unknown[]> {
    const folder = name(id);
    if (!root) return memory[id] ?? [];
    const files = await readdir(folder).catch((e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return [];
      throw e;
    });
    const list = files.filter((f) => /^\d+\.json$/.test(f)).sort((a, b) => parseInt(a) - parseInt(b));
    return Promise.all(list.map(async (f) => JSON.parse(await readFile(join(folder, f), "utf8"))));
  }
  async function append(id: string, version: number, entry: unknown) {
    const folder = name(id);
    if (!root) {
      const rows = (memory[id] ??= []);
      if (rows.length !== version) throw Error("关系版本已变化，请重新读取");
      rows.push(entry);
      return;
    }
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const tmp = join(folder, "." + randomUUID());
    await writeFile(tmp, JSON.stringify(entry) + "\n", { mode: 0o600, flag: "wx" });
    try {
      await link(tmp, join(folder, version + 1 + ".json"));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EEXIST") throw Error("关系版本已变化，请重新读取");
      throw e;
    } finally {
      await unlink(tmp);
    }
  }
  // A fresh directory listing per snapshot avoids probing every unclassified article.
  async function recordedIds(): Promise<Set<string>> {
    if (!root) return new Set(Object.keys(memory));
    try {
      return new Set((await readdir(root)).filter(isAtlasId));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return new Set();
      throw error;
    }
  }
  return { read, append, recordedIds };
}
