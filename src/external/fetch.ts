import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { root, readJson } from "../config.ts";
import type { HttpClient } from "./index.ts";

interface Options {
  mode?: string;
  fixtures?: string;
  contact: string;
  request?: typeof fetch;
}

function retryDelay(value: string | null, attempt: number) {
  if (value && /^\d+$/.test(value)) return Number(value) * 1000;
  if (value && Number.isFinite(Date.parse(value))) return Math.max(0, Date.parse(value) - Date.now());
  return 1000 * 2 ** attempt;
}

export function createHttpClient({
  mode = process.env.FOG_HTTP ?? "live",
  fixtures = join(root, "test/fixtures/http"),
  contact,
  request = fetch,
}: Options): HttpClient {
  if (!["live", "record", "replay"].includes(mode)) throw new Error("FOG_HTTP 只接受 live、record 或 replay");
  const version = (readJson("package.json") as { version: string }).version;
  const queues = new Map<string, Promise<unknown>>();

  async function read(url: string, accept = "application/json") {
    const file = join(fixtures, createHash("sha1").update(url).digest("hex") + ".json");
    if (mode === "replay") return JSON.parse(await readFile(file, "utf8"));
    const headers = { Accept: accept, "User-Agent": `knowledge-fog/${version} (${contact})` };
    for (let attempt = 0; ; attempt++) {
      let response: Response;
      let body: string;
      try {
        response = await request(url, { headers, signal: AbortSignal.timeout(15_000) });
        body = await response.text();
      } catch (err) {
        if (attempt === 3) throw err;
        await wait(retryDelay(null, attempt));
        continue;
      }
      if (response.ok) {
        const value = JSON.parse(body);
        if (mode === "record") {
          await mkdir(fixtures, { recursive: true });
          await writeFile(file, JSON.stringify(value) + "\n");
        }
        return value;
      }
      if (attempt === 3 || (response.status !== 429 && response.status < 500)) {
        throw new Error(`${new URL(url).hostname} 返回 HTTP ${response.status}`);
      }
      await wait(retryDelay(response.headers.get("retry-after"), attempt));
    }
  }

  return {
    async getJson<T>(url: string, options?: { accept?: string }): Promise<T> {
      const key = new URL(url).hostname;
      const prev = queues.get(key) ?? Promise.resolve();
      const pending = prev.catch(() => undefined).then(() => read(url, options?.accept));
      queues.set(key, pending);
      try {
        return await pending;
      } finally {
        if (queues.get(key) === pending) queues.delete(key);
      }
    },
  };
}
