import type { AppConfig } from "../config.ts";
import type { Store } from "../store/index.ts";
import type { KnowledgeBase } from "../knowledge/index.ts";
import type { Taxonomy } from "../taxonomy/index.ts";
import type { Conversation, IngestReport } from "../types.ts";
import type { SourceAdapter } from "./sources/index.ts";
import type { AgentPacket, Recognizer } from "./recognize/index.ts";
import { ingest, transcriptRef } from "./ingest.ts";

export { assessments, newestFirst } from "./learning.ts";
export { claudeCode, codex, type SourceAdapter } from "./sources/index.ts";
export {
  createAiSdk,
  instructions,
  keyForModel,
  parsePacket,
  type Recognizer,
  type AgentPacket,
} from "./recognize/index.ts";
export interface IngestOptions {
  since?: Date;
  limit?: number;
  dryRun?: boolean;
  transcript?: string;
  agent?: AgentPacket;
  progress?: (message: string) => void;
  preview?: (summary: {
    sourceId: string;
    sessionId: string;
    project: string | null;
    chars: number;
  }) => void;
}
export interface RecordDependencies {
  config: AppConfig;
  store: Store;
  kb: KnowledgeBase;
  taxonomy: Taxonomy;
  sources: SourceAdapter[];
  recognizer: Recognizer;
  warn: (message: string) => void;
}
export interface Recorder {
  ingest(opts: IngestOptions): Promise<{ report: IngestReport; affected: Set<string> }>;
  reject(id: number): Promise<boolean>;
  readTranscript(path: string): Promise<Conversation>;
}
export function createRecorder(deps: RecordDependencies): Recorder {
  return {
    ingest: (opts) => ingest(deps, opts),
    reject: (id) =>
      deps.store.transaction(async () => {
        const u = (await deps.store.activeUnlocks()).find((item) => item.id === id);
        if (!u || !(await deps.store.reject(id))) return false;
        const scope = u.learning?.scope;
        if (
          scope &&
          !(await deps.store.activeUnlocks({ conceptId: u.conceptId })).some(
            (v) => v.learning?.scope === scope,
          )
        )
          await deps.store.clearReview(u.conceptId, scope);
        return true;
      }),
    readTranscript(path) {
      const { adapter, ref } = transcriptRef(deps.sources, path);
      return adapter.readSession(ref);
    },
  };
}
