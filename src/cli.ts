#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { buildLayout, createApp, parsePacket, syncTaxonomy } from "./app.ts";
import { serve } from "./server.ts";
import { isAtlasId } from "./types.ts";

const print = (value: unknown) => console.log(JSON.stringify(value, null, 2));
function positive(value: string) {
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error("参数必须是正整数");
  return Number(value);
}
function since(value: string) {
  const parts = value.match(/^(\d+)([dhm])$/);
  if (!parts) throw new Error("--since 接受 7d、12h、30m 等时间间隔");
  return new Date(
    Date.now() - Number(parts[1]) * (parts[2] === "d" ? 86400000 : parts[2] === "h" ? 3600000 : 60000),
  );
}

async function main() {
  const { values: v, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      since: { type: "string" },
      limit: { type: "string" },
      port: { type: "string" },
      transcript: { type: "string" },
      "user-only": { type: "boolean" },
      session: { type: "string" },
      concept: { type: "string" },
      saved: { type: "boolean" },
      pending: { type: "boolean" },
      evidence: { type: "boolean" },
      "dry-run": { type: "boolean" },
      online: { type: "boolean" },
      agent: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [command] = positionals;
  if (v.help || !command) {
    console.log(`fog serve [--port 4173]
fog prepare [--transcript <会话文件> [--user-only]]
fog ingest [--since 7d] [--limit N] [--dry-run]
fog ingest --transcript <会话文件> [--agent <结果文件或 ->] [--dry-run]
fog ingest --agent <包含 conversation 和 candidates 的文件或 -> [--dry-run]
--agent 默认使用离线词表与本机缓存。确认允许向 Wikimedia 查询公开术语时才加 --online。
fog recent [--limit 10] [--session <会话编号>] [--evidence]
fog neighbors --concept <Q编号> [--saved]
fog neighbors --concept <Q编号> [--agent <精选关联或 -> [--dry-run]]
fog relations --concept <Q编号或文献K编号> [--online 仅Q编号] [--agent <关系包或 -> [--dry-run]]
fog relations --concept <Q编号或文献K编号> --saved
fog relations --pending
fog taxonomy:sync
fog layout`);
    return;
  }
  if (positionals.length !== 1) throw new Error("命令格式有误，运行 fog --help");
  if (v.transcript?.trim() === "" || v.agent?.trim() === "") throw new Error("单次导入的路径不能为空");
  if (v.pending) {
    if (command !== "relations" || Object.keys(v).length !== 1)
      throw Error("请单独使用 fog relations --pending");
    const app = createApp({ dryRun: true, offline: true });
    try {
      const { graph, pending } = await app.relationView();
      const ids = new Set(pending);
      return print(
        graph.terms.filter((t) => ids.has(t.id)).map(({ id, label, title }) => ({ id, label, title })),
      );
    } finally {
      await app.close();
    }
  }
  if (command === "relations") {
    if (
      !v.concept ||
      !isAtlasId(v.concept) ||
      v.transcript ||
      v.port ||
      v.limit ||
      v.since ||
      v.evidence ||
      v.session ||
      v["user-only"] ||
      (v["dry-run"] && !v.agent) ||
      (v.saved && (v.agent || v.online))
    )
      throw new Error("请用 fog relations --concept Q编号或K编号，参见 fog --help");
    // Only the versioned sidecar can be changed here. Do not migrate or write the personal database.
    const app = createApp({ dryRun: true, offline: true });
    try {
      if (v.saved) {
        const { graph, history } = await app.relationView();
        if (!graph.terms.some((t) => t.id === v.concept)) throw new Error("未知词条");
        return print({
          id: v.concept,
          baseline: graph.profiles.hybrid[v.concept] ?? [],
          versions: history[v.concept] ?? [],
        });
      }
      const packet = v.agent ? JSON.parse(readFileSync(v.agent === "-" ? 0 : v.agent, "utf8")) : undefined;
      return print(await app.assignRelations(v.concept, packet, v["dry-run"], v.online));
    } finally {
      await app.close();
    }
  }
  if (v.online && (command !== "ingest" || !v.agent)) throw new Error("--online 只用于 ingest --agent");
  if (v["user-only"] && (command !== "prepare" || !v.transcript))
    throw new Error("--user-only 需要配合 prepare --transcript 使用");
  if (v["dry-run"] && command !== "ingest" && command !== "neighbors")
    throw new Error("--dry-run 只用于 ingest 或 neighbors");
  if (
    (v.transcript !== undefined && command !== "prepare" && command !== "ingest") ||
    (v.since !== undefined && command !== "ingest") ||
    (v.limit !== undefined && command !== "recent" && command !== "ingest")
  )
    throw new Error("参数不适用于该命令，运行 fog --help");
  if (command !== "serve" && v.port !== undefined) throw new Error("--port 仅用于 fog serve");
  if ((v.session !== undefined || v.evidence) && command !== "recent")
    throw new Error("--session 和 --evidence 仅用于 fog recent");
  if (
    command === "neighbors" &&
    (!v.concept || !/^Q[1-9]\d*$/.test(v.concept) || v.limit || v.since || v.transcript)
  )
    throw new Error("请使用 fog neighbors --concept Q编号，只处理一个起点");
  if (command !== "neighbors" && v.concept !== undefined) throw new Error("--concept 仅用于 fog neighbors");
  if (v.saved && (command !== "neighbors" || v.agent || v["dry-run"]))
    throw new Error("--saved 只用于回读精选，不能同时提交或预检");
  if (v.agent && command !== "ingest" && command !== "neighbors") throw new Error("该命令不接受 --agent");
  if (command === "serve") {
    const port = positive(v.port ?? "4173");
    if (port > 65535) throw new Error("无效端口");
    serve(port);
    return;
  }
  if (command === "taxonomy:sync") return print(await syncTaxonomy());
  if (command === "layout") return print(await buildLayout());
  if (!["recent", "ingest", "prepare", "neighbors"].includes(command))
    throw new Error("未知命令，运行 fog --help");
  const dryRun = v["dry-run"] ?? false;
  const readOnly = dryRun || (command !== "ingest" && !(command === "neighbors" && v.agent));
  const app = createApp({ dryRun: readOnly, offline: command !== "ingest" || (!!v.agent && !v.online) });
  try {
    if (v.saved) return print(await app.savedGuide(v.concept!));
    const packet = v.agent ? JSON.parse(readFileSync(v.agent === "-" ? 0 : v.agent, "utf8")) : undefined;
    if (command === "neighbors") return print(await app.neighbors(v.concept!, packet, dryRun));
    if (command === "prepare") return print(await app.prepare(v.transcript, v["user-only"]));
    if (command === "recent") {
      const { items } = await app.collection({
        limit: positive(v.limit ?? "10"),
        sessionId: v.session,
        includeEvidence: v.evidence,
      });
      return print(
        items.map((row) => ({
          conceptId: row.conceptId,
          label: row.label,
          sessionId: row.sessionId,
          speaker: row.speaker,
          confidence: row.confidence,
          scope: row.learning?.scope ?? null,
          observedLevel: row.speaker === "user" ? (row.learning?.level ?? null) : null,
          legacy: !row.learning,
          lit: row.lit,
          independent: row.independent,
          evidenceCount: row.evidenceCount,
          observedAt: row.observedAt,
          lastSeenAt: row.lastSeenAt,
          region: row.region?.subfield.nameZh || row.region?.subfield.nameEn || null,
          sourceId: row.sourceId,
          project: row.project,
          quote: v.evidence ? row.quote : [...row.quote].slice(0, 60).join(""),
          ...(v.evidence
            ? {
                turnUuid: row.turnUuid,
                why: row.why,
                difference: row.difference,
                learning: row.learning,
                summaries: row.summaries,
                previous: row.legacy,
                evidence: row.evidence,
              }
            : {}),
          createdAt: row.createdAt,
        })),
      );
    }
    if ((v.agent || v.transcript) && (v.limit || v.since)) throw new Error("单次导入无需 --limit 或 --since");
    const agent = v.agent ? parsePacket(packet) : undefined;
    const report = await app.runIngest({
      dryRun,
      agent,
      transcript: v.transcript,
      since: v.since ? since(v.since) : undefined,
      limit: v.limit ? positive(v.limit) : undefined,
      preview: print,
      progress: console.error,
    });
    print(report);
    if (report.sessions.failed) process.exitCode = 1;
  } finally {
    await app.close();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
