import { createHash } from "node:crypto";
import {
  isLocal,
  type Candidate,
  type Conversation,
  type IngestReport,
  type Resolved,
  type SessionRef,
} from "../types.ts";
import { matchPrecedent, precedent, type KnowledgeBase } from "../knowledge/index.ts";
import type { SessionState } from "../store/index.ts";
import type { IngestOptions, RecordDependencies, SourceAdapter } from "./index.ts";
import { observedAt } from "./learning.ts";
import { chunks, drop, inspect, unique, validate } from "./validation.ts";
import { codexUserText } from "./sources/index.ts";

export function transcriptRef(sources: SourceAdapter[], path: string) {
  for (const adapter of sources) {
    const ref = adapter.refFromPath(path);
    if (ref) return { adapter, ref };
  }
  throw new Error("文件不属于已启用的会话目录，或文件名、路径不匹配");
}

interface Job {
  ref: SessionRef;
  read(): Promise<Conversation>;
  stamp?: string;
}
async function listJobs({ sources, config, kb }: RecordDependencies, opts: IngestOptions): Promise<Job[]> {
  const fingerprint = () =>
    createHash("sha256")
      .update(JSON.stringify([kb.offline ?? false, opts.agent, kb.catalogVersion]))
      .digest("hex");
  if (opts.transcript) {
    if (opts.agent?.conversation) throw new Error("指定原始文件时只需提交 candidates");
    const { adapter, ref } = transcriptRef(sources, opts.transcript);
    // A second pass can supply a missed idea even when the original file has not changed.
    const stamp = opts.agent ? ref.mtime.toISOString() + "#" + fingerprint() : undefined;
    return [{ ref, read: () => adapter.readSession(ref), stamp }];
  }
  if (opts.agent) {
    const conv = opts.agent.conversation;
    if (!conv) throw new Error("缺少 conversation，请附上会话或指定 --transcript");
    // No file mtime for a host payload. A content stamp lets an extended thread run again.
    const stamp = "host:" + fingerprint();
    return [
      {
        ref: { sourceId: conv.sourceId, sessionId: conv.sessionId, path: "", mtime: new Date(0) },
        read: async () => ({
          ...conv,
          turns: conv.turns.map((t) =>
            t.role === "user" ? { ...t, text: codexUserText(t.text) } : t
          ).filter((t) => t.text.trim()),
        }),
        stamp,
      },
    ];
  }
  const batches = await Promise.all(
    sources.map(async (adapter) => {
      const refs = await adapter.listSessions({ since: opts.since, minIdleMinutes: config.minIdleMinutes });
      return refs.map((ref) => ({ ref, read: () => adapter.readSession(ref) }));
    }),
  );
  return batches
    .flat()
    .sort((a, b) => b.ref.mtime.getTime() - a.ref.mtime.getTime())
    .slice(0, opts.limit);
}

// Preserve meaningful punctuation (C, C# and C++ are distinct). The same term key
// lets the store recognize a previously unresolved excerpt after an alignment retry.
function termKey(name: string) {
  return (
    "local:" +
    encodeURIComponent(
      name
        .normalize("NFKC")
        .toLowerCase()
        .trim()
        .replace(/[_\s]+/gu, "-"),
    )
  );
}

async function align(candidates: Candidate[], kb: KnowledgeBase) {
  const all: Resolved[] = [];
  const cache = new Map<string, Awaited<ReturnType<KnowledgeBase["resolve"]>>>();
  for (const c of candidates) {
    const prior = matchPrecedent(c.termEn, c.wikiTitleGuess);
    if (prior) {
      all.push({
        ...c, id: prior.id, enLabel: prior.title, zhLabel: prior.label, enTitle: null,
        linkStatus: "ok", subfieldId: prior.subfieldId,
      });
      continue;
    }
    const key = JSON.stringify([c.wikiTitleGuess, c.termEn]);
    const r = cache.get(key) ?? (await kb.resolve({ termEn: c.termEn, titleGuess: c.wikiTitleGuess }));
    cache.set(key, r);
    all.push({
      ...c,
      id: r.status === "ok" ? r.id : termKey(c.termEn),
      linkStatus: r.status,
      enTitle: r.status === "ok" ? r.title : null,
      enLabel: c.termEn,
      zhLabel: c.termZh,
    });
  }
  const ids = [...new Set(all.filter((c) => !isLocal(c.id) && !precedent(c.id)).map((c) => c.id))];
  const names = ids.length ? await kb.labels(ids) : new Map();
  return all.map((c) => ({
    ...c,
    enLabel: names.get(c.id)?.en || c.enLabel,
    zhLabel: names.get(c.id)?.zh || c.zhLabel,
  }));
}

async function commit(
  { store, taxonomy }: RecordDependencies,
  conv: Conversation,
  resolved: Resolved[],
  state: SessionState,
  report: IngestReport,
) {
  await store.transaction(async () => {
    for (const c of resolved) {
      const old = await store.concept(c.id);
      if (!old) {
        await store.upsertConcept({
          id: c.id,
          enTitle: c.enTitle,
          enLabel: c.enLabel,
          zhLabel: c.zhLabel,
          type: precedent(c.id) ? "concept" : null,
          neighborsFetchedAt: null,
          subfieldId: null,
          regionSource: null,
        });
      }
      const inserted = await store.insertUnlock(
        {
          learning: c.learning,
          observedAt: observedAt(c, conv),
          speaker: c.speaker,
          quote: c.quote,
          conceptId: c.id,
          sourceId: conv.sourceId,
          sessionId: conv.sessionId,
          project: conv.project,
          turnUuid: c.turnUuid,
          why: c.why,
          difference: c.difference,
          confidence: c.confidence,
        },
        undefined,
        termKey(c.termEn),
      );
      if (!inserted) {
        drop(report, "duplicate");
        continue;
      }
      if (!isLocal(c.id) && c.confidence !== "low") {
        const decision = taxonomy.classifyRegion({ concept: old, hint: c.subfieldId, inheritedFrom: null });
        await store.upsertConcept({
          id: c.id,
          enTitle: c.enTitle,
          enLabel: c.enLabel,
          zhLabel: c.zhLabel,
          type: old?.type ?? null,
          neighborsFetchedAt: old?.neighborsFetchedAt ?? null,
          subfieldId: decision.subfieldId,
          regionSource: decision.source,
        });
      }
    }
    await store.saveSession(state);
  });
}

export async function ingest(deps: RecordDependencies, opts: IngestOptions) {
  const { store, config, taxonomy, recognizer, kb, warn } = deps;
  const jobs = await listJobs(deps, opts);
  const affected = new Set<string>();
  const report: IngestReport = {
    sessions: { scanned: jobs.length, processed: 0, skipped: 0, failed: 0 },
    candidates: 0,
    dropped: [],
    linked: { ok: 0, disambiguation: 0, missing: 0 },
    newlyLit: [],
    usage: { inputTokens: 0, outputTokens: 0, estimatedUsd: 0 },
  };
  for (const [index, job] of jobs.entries()) {
    const { sourceId, sessionId } = job.ref;
    const mtime = job.stamp ?? job.ref.mtime.toISOString();
    const prev = await store.session(sourceId, sessionId);
    const unchanged = prev?.mtime === mtime || (!opts.agent && prev?.mtime.startsWith(mtime + "#"));
    if (prev?.status === "ok" && unchanged && !(opts.dryRun && opts.agent)) {
      report.sessions.skipped++;
      // A retry can finish a failed public lookup for these very excerpts only.
      if (!opts.dryRun && !kb.offline && opts.agent?.candidates.length) {
        for (const u of await store.activeUnlocks()) {
          if (u.sourceId !== sourceId || u.sessionId !== sessionId) continue;
          if (
            opts.agent.candidates.some(
              (c) =>
                c.turnUuid === u.turnUuid &&
                c.speaker === u.speaker &&
                c.quote === u.quote &&
                c.learning.scope === u.learning?.scope,
            )
          )
            affected.add(u.conceptId);
        }
      }
      continue;
    }
    const state: SessionState = {
      sourceId,
      sessionId,
      mtime,
      status: "ok",
      candidates: 0,
      inputTokens: 0,
      outputTokens: 0,
      error: null,
    };
    try {
      const conv = await job.read();
      if (opts.dryRun && opts.agent) {
        const valid = validate(opts.agent.candidates, conv, taxonomy, report);
        report.inspection = inspect(valid, conv);
        report.candidates = valid.length;
        continue;
      }
      if (opts.dryRun) {
        opts.preview?.({
          sourceId,
          sessionId,
          project: conv.project,
          chars: conv.turns.reduce((a, t) => a + t.text.length, 0),
        });
        continue;
      }
      opts.progress?.(
        `[${index + 1}/${jobs.length}] ${sourceId} · ${opts.agent ? "检查宿主提供的原话和候选" : "识别用户的发现"}`,
      );
      const raw = [...(opts.agent?.candidates ?? [])];
      if (!opts.agent) {
        for (const part of chunks(conv, config.recognizer.maxCharsPerChunk)) {
          if (!part.turns.some((t) => t.role === "user")) continue;
          const result = await recognizer.recognize(part, taxonomy.listSubfields());
          raw.push(...result.candidates);
          state.inputTokens += result.usage.inputTokens;
          state.outputTokens += result.usage.outputTokens;
        }
      }
      const valid = validate(raw, conv, taxonomy, report);
      if (valid.length) opts.progress?.(`正在核对 ${valid.length} 个候选的词条与名称…`);
      const aligned = (await align(valid, kb)).filter((c) => {
        // Only a named subject may await alignment. An inferred name must have
        // independent backing before this observation can create a record.
        if (c.linkStatus === "ok" || (c.basis === "subject" && c.learning.nameSource !== "inferred" &&
          c.learning.ideaOrigin !== "user_first")) return true;
        drop(report, "unverified");
        return false;
      });
      const resolved = unique(aligned, report, (c) => c.id);
      state.candidates = resolved.length;
      await commit(deps, conv, resolved, state, report);
      report.sessions.processed++;
      report.candidates += resolved.length;
      for (const c of resolved) {
        report.linked[c.linkStatus]++;
        affected.add(c.id);
      }
    } catch (error) {
      report.sessions.failed++;
      const message = error instanceof Error ? error.message.slice(0, 300) : "未知错误";
      warn(`${sourceId}/${sessionId} 处理失败，${message}`);
      if (!opts.dryRun) await store.saveSession({ ...state, status: "error", error: message });
    } finally {
      report.usage.inputTokens += state.inputTokens;
      report.usage.outputTokens += state.outputTokens;
    }
  }
  const { usage } = report;
  const price = config.recognizer.priceUsdPerMTok;
  usage.estimatedUsd = (price.input * usage.inputTokens + price.output * usage.outputTokens) / 1e6;
  return { report, affected };
}
