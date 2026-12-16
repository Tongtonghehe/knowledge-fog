import type { Conversation, SessionRef } from "../../types.ts";
export interface SourceAdapter {
  id: string;
  listSessions(opts: { since?: Date; minIdleMinutes: number }): Promise<SessionRef[]>;
  readSession(ref: SessionRef): Promise<Conversation>;
  refFromPath(path: string): SessionRef | null;
}
export { claudeCode } from "./claude-code.ts";
export { codex, codexUserText } from "./codex.ts";
