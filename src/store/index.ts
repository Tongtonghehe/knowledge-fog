import type { Guide, Concept, ConceptId, ConceptType, Unlock, Review, LegacyReview } from "../types.ts";

export interface SessionState {
  sourceId: string;
  sessionId: string;
  mtime: string;
  status: "ok" | "error";
  candidates: number;
  inputTokens: number;
  outputTokens: number;
  error: string | null;
}
export type NewUnlock = Omit<Unlock, "id" | "status" | "createdAt">;
export interface Store {
  transaction<T>(fn: () => Promise<T>): Promise<T>;
  concept(id: ConceptId): Promise<Concept | null>;
  concepts(): Promise<Concept[]>;
  upsertConcept(concept: Concept): Promise<void>;
  unknownTypes(): Promise<ConceptId[]>;
  setType(id: ConceptId, type: ConceptType): Promise<void>;
  litConcepts(): Promise<Concept[]>;
  fringeConcepts(): Promise<Concept[]>;
  edges(): Promise<[ConceptId, ConceptId][]>;
  neighborsOf(id: ConceptId): Promise<ConceptId[]>;
  insertEdge(a: ConceptId, b: ConceptId): Promise<void>;
  clearEdges(id: ConceptId): Promise<void>;
  insertUnlock(unlock: NewUnlock, at?: string, termKey?: string): Promise<boolean>;
  activeUnlocks(options?: { conceptId?: ConceptId; limit?: number; offset?: number }): Promise<Unlock[]>;
  legacyReview(id: ConceptId): Promise<LegacyReview | null>;
  reviews(): Promise<Review[]>;
  saveReview(review: Review): Promise<void>;
  clearReview(id: ConceptId, scope: string): Promise<void>;
  guides(): Promise<Guide[]>;
  saveGuide(guide: Guide): Promise<void>;
  activeCount(): Promise<number>;
  reject(id: number): Promise<boolean>;
  session(sourceId: string, sessionId: string): Promise<SessionState | null>;
  saveSession(session: SessionState): Promise<void>;
  close(): Promise<void>;
}
export { openStore, openWorkspace } from "./sqlite.ts";
export { relationFiles } from "./relations.ts";
