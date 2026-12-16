import type { Concept, ConceptId, ConceptType } from "../types.ts";

export type Resolution =
  { status: "ok"; id: ConceptId; title: string } | { status: "disambiguation" | "missing" };
export interface Labels {
  zh: string | null;
  en: string | null;
}
export interface KnowledgeBase {
  /** Offline snapshots may add known edges but must never expire or replace a complete list. */
  readonly offline?: boolean;
  /** Version of bundled identities only, independent of personal evidence. */
  readonly catalogVersion?: string;
  resolve(q: { termEn: string; titleGuess: string }): Promise<Resolution>;
  labels(ids: ConceptId[]): Promise<Map<ConceptId, Labels>>;
  neighbors(concept: Concept): Promise<{ id: ConceptId; title: string }[]>;
  types(ids: ConceptId[]): Promise<Map<ConceptId, ConceptType>>;
  url(concept: Concept): string | null;
}
export { createOffline } from "./offline.ts";
export { precedents, precedent, matchPrecedent } from "./precedents.ts";
export { createWikimedia } from "./wikimedia.ts";
export { articleEvidence, categoryParents, type Article } from "./article.ts";
